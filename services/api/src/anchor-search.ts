import type { Express } from 'express';
import { z } from 'zod';
import { HttpError, route } from './http.js';
const point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const input = z.object({ q: z.string().trim().min(2).max(256), proximity: point.optional() });
export class MapboxPlaces {
  constructor(private token: string, private request: typeof fetch = fetch) {}
  async search(query: z.infer<typeof input>, signal?: AbortSignal) {
    if (!this.token) throw new HttpError(503, 'Location search needs MAPBOX_TOKEN. You can still choose an anchor on the map.');
    const url = new URL('https://api.mapbox.com/search/searchbox/v1/forward');
    url.search = new URLSearchParams({ q: query.q, ...(query.proximity ? {proximity:query.proximity.join(',')} : {}), limit: '5', language: 'en', access_token: this.token }).toString();
    let data;
    try {
      const response = await this.request(url, { redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(10000), ...(signal ? [signal] : [])]) });
      if (!response.ok) throw new Error('Provider rejected request');
      data = await response.json();
    } catch { throw new HttpError(502, 'Location search is unavailable. Try again or choose a spot on the map.'); }
    if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new HttpError(502, 'Invalid location-search response.');
    const places = data.features.slice(0, 5).flatMap((feature: any, i: number) => {
      const coordinates = point.safeParse(feature.geometry?.coordinates);
      const properties = feature.properties;
      if (feature.geometry?.type !== 'Point' || !coordinates.success || typeof properties?.name !== 'string') return [];
      return [{ id: typeof properties.mapbox_id === 'string' ? properties.mapbox_id : String(i), name: properties.name.slice(0, 300),
        address: String(properties.full_address || properties.place_formatted || '').slice(0, 500), coordinates: coordinates.data }];
    });
    return { data: places, attribution: typeof data.attribution === 'string' ? data.attribution.slice(0, 2000) : '© Mapbox and its suppliers' };
  }
}
export function registerAnchorSearch(app: Express, places = new MapboxPlaces(process.env.MAPBOX_TOKEN ?? '')) {
  const attempts = new Map<string, { count: number; until: number }>(); let active = 0;
  app.post('/api/locations/search', route(async (req, res) => {
    const query = input.parse(req.body);
    const now = Date.now(), key = req.ip || 'unknown';
    for (const [ip, entry] of attempts) if (entry.until <= now) attempts.delete(ip);
    const attempt = attempts.get(key) ?? { count: 0, until: now + 60000 };
    if (attempt.count >= 20 || active >= 4 || (!attempts.has(key) && attempts.size >= 10000)) {
      res.set('Retry-After', '60'); throw new HttpError(429, 'Too many location searches. Please retry in a minute.');
    }
    attempt.count++; attempts.set(key, attempt); active++;
    res.set('Cache-Control', 'no-store');
    const controller = new AbortController();
    const closed = () => { if (!res.writableEnded) controller.abort(); }; res.on('close', closed);
    try { res.json(await places.search(query, controller.signal)); }
    finally { active--; res.off('close', closed); }
  }));
}
