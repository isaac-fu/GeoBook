import { z } from 'zod';
import type { Express } from 'express';
import type { MongoClient } from 'mongodb';
import type { Pool } from 'pg';
import { staySchema, validStay } from './bookings.js';
import { HttpError } from './http.js';
import { travelAvailability } from './travel-availability.js';
import { MapboxRouting, RoutingError, rankHotels, spatialFilter, compareTravelRows } from './travel.js';
import type { Hotel, Mode, Contours, Estimate } from './travel.js';
import { CombinedRouting } from './transit.js';
import { amenitySchema, discoveryConditions } from './discovery.js';

export const travelSearchSchema = z.object({
  anchor: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  modes: z.array(z.enum(['walking', 'cycling', 'driving', 'transit'])).min(1).max(4).refine(a => new Set(a).size === a.length),
  departureTime: z.iso.datetime({ offset: true }).optional(),
  radiusKm: z.number().min(1).max(200).default(50),
  amenities: z.array(amenitySchema).max(6).default([]), minRating: z.number().min(0).max(10).default(0),
  direction: z.enum(['from-anchor', 'to-anchor']).default('to-anchor'),
  ringsMinutes: z.array(z.number().int().min(1).max(60)).min(1).max(4).default([15, 30, 45]),
  maxMinutes: z.number().int().min(1).max(60).default(45),
  maxDistanceMeters: z.number().positive().max(1000000).optional(),
  match: z.enum(['any', 'all']).default('any'),
  sortBy: z.enum(['duration', 'distance', 'price', 'rating', 'name']).default('duration'),
  sortOrder: z.enum(['asc','desc']).default('asc'),
  minPrice: z.number().nonnegative().default(0),
  maxPrice: z.number().nonnegative().default(100000),
  includeUnpriced: z.boolean().default(false),
  limit: z.number().int().min(1).max(100).default(20),
  checkIn: z.string().optional(), checkOut: z.string().optional(), guests: z.number().int().min(1).max(30).default(2),
}).refine(q => q.minPrice <= q.maxPrice && q.ringsMinutes.at(-1) === q.maxMinutes &&
  q.ringsMinutes.every((n, i, a) => i === 0 || n > a[i - 1]),
  { message: 'Prices must be ordered; rings must increase and end at maxMinutes' });

export function registerTravelSearch(app: Express, mongo: MongoClient, pool: Pool, routing = new CombinedRouting(process.env.MAPBOX_TOKEN ?? '')) {
  let active = 0;
  const attempts = new Map<string,{count:number;until:number}>();
  app.get('/api/travel/config', (_req,res) => res.json({ transit: !!routing.transit, candidateLimit:480,transitCandidateLimit:60,cacheSeconds:60 }));
  app.post('/api/hotels/travel-search', async (req, res) => {
    const parsed = travelSearchSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
    const now=Date.now(), ip=req.ip || 'unknown';
    for(const [key,entry] of attempts) if(entry.until<=now) attempts.delete(key);
    const attempt=attempts.get(ip) || {count:0,until:now+60000};
    if(attempt.count>=6 || (!attempts.has(ip)&&attempts.size>=10000)) {res.set('Retry-After','60').status(429).json({error:'Too many travel searches; retry in a minute'});return;}
    attempt.count++;attempts.set(ip,attempt);res.set('Cache-Control','no-store');
    if (active >= 2) { res.status(429).json({ error: 'Travel search busy; retry shortly' }); return; }
    active++;
    try {
      const query = parsed.data;
      if (query.modes.includes('transit') && !routing.transit) throw new HttpError(503,'Transit routing is not configured on this server.');
      if (query.modes.includes('transit') && (!query.departureTime || Date.parse(query.departureTime) < Date.now() || Date.parse(query.departureTime) > Date.now()+90*86400000)) throw new HttpError(400,'Transit needs a future departure time within 90 days.');
      let stay;
      if (query.checkIn !== undefined || query.checkOut !== undefined) {
        const checked = staySchema.safeParse(query);
        if (!checked.success) { res.status(400).json({ error: 'Provide valid check-in/check-out dates and a guest count. Check-out must follow check-in.' }); return; }
        stay = checked.data; validStay(stay);
      }
      const offers = stay ? await travelAvailability(pool, stay, query.minPrice, query.maxPrice) : null;
      const contours: Partial<Record<Mode, Contours>> = {};
      if (!offers || offers.size) for (const mode of query.modes) if (mode !== 'transit') contours[mode] = await routing.contours(query.anchor, mode, query.ringsMinutes);
      const collection = mongo.db('geobook').collection<Hotel & { _id: string }>('hotels');
      await collection.createIndex({ location: '2dsphere' });
      const priceFilter = { currency:'USD', priceFrom: { $gte: query.minPrice, $lte: query.maxPrice } };
      const filter = { $and: [offers?.size === 0 ? {} : spatialFilter(contours, query),
        { location: { $geoWithin: { $centerSphere: [query.anchor,query.radiusKm/6371.0088] } } },
        ...discoveryConditions(query.amenities,query.minRating),
        offers ? { _id: { $in: [...offers.keys()] } } : query.includeUnpriced ? { $or: [priceFilter, { priceFrom: null }] } : priceFilter, { 'location.type': 'Point', active: { $ne: false } }] };
      // Reject oversized searches rather than silently returning an incomplete ranking.
      const candidateLimit = query.modes.includes('transit') ? 60 : 480;
      const hotels = await collection.find(filter).sort({ _id: 1 }).limit(candidateLimit+1).toArray() as unknown as Hotel[];
      if (hotels.length > candidateLimit) {
        res.status(422).json({ error: 'Too many candidates. Reduce discovery radius or narrow the filters.', candidateLimit }); return;
      }
      const matrices: Partial<Record<Mode, Estimate[]>> = {};
      for (const mode of query.modes) matrices[mode] = await routing.matrix(query.anchor, hotels, mode, query.direction, query.departureTime);
      // Routing may take seconds. Recheck room availability before returning a quote; booking still checks atomically.
      const latest = stay ? await travelAvailability(pool, stay, query.minPrice, query.maxPrice, hotels.map(h => String(h._id))) : null;
      const ranked = rankHotels(hotels, matrices, query).filter(row => !latest || latest.has(String(row.hotel._id))).map(row => {
        const offer = latest?.get(String(row.hotel._id));
        return offer ? { ...row, hotel: { ...row.hotel, priceFrom: offer.nightlyCents / 100, currency: offer.currency }, availability: offer } : row;
      }).sort((a,b)=>compareTravelRows(a,b,query));
      res.json({ data: ranked.slice(0, query.limit), contours, meta: {
        candidateCount: hotels.length, matchedCount: ranked.length, direction: query.direction,
        contourDirection: 'from-anchor', contourPrefilterApplied: query.direction === 'from-anchor' && !query.modes.includes('transit'),
        sortBy: query.sortBy, sortOrder: query.sortOrder, match: query.match, provider: query.modes.includes('transit') ? 'mapbox+opentripplanner' : 'mapbox',
        radiusKm: query.radiusKm, candidateLimit, cacheSeconds:60, departureTime:query.departureTime,
        scoreUnit: query.sortBy === 'distance' ? 'meters' : 'seconds',
        ranking: 'Best eligible mode per hotel; all requires every selected mode within budget',
        availabilityApplied: !!stay, stay: stay ?? null, checkedAt: new Date().toISOString(),
      } });
    } catch (error) {
      res.status(error instanceof HttpError ? error.status : error instanceof RoutingError ? 502 : 500).json({ error: error instanceof HttpError || error instanceof RoutingError ? error.message : 'Travel search failed' });
    } finally { active--; }
  });
}
