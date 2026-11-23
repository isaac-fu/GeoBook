import { MapboxRouting, RoutingError, type Point, type Hotel, type Mode, type TravelQuery, type Estimate } from './travel.js';
import { RoutingCache } from './routing-cache.js';

// OTP 2 GTFS GraphQL plan API. The server owns its endpoint and loaded GTFS/OSM coverage.
const query = `query GeoBook($from: InputCoordinates!, $to: InputCoordinates!, $date: String!, $time: String!) {
  plan(from: $from, to: $to, date: $date, time: $time, arriveBy: false,
    transportModes: [{mode: WALK}, {mode: TRANSIT}], numItineraries: 3) {
    itineraries { duration startTime endTime legs { mode distance transitLeg } }
  }
}`;
export class TransitRouting {
  private cache = new RoutingCache(60000,512);
  constructor(private endpoint: string, private zone: string, private request: typeof fetch = fetch) {
    const url = new URL(endpoint);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Invalid OTP_GRAPHQL_URL');
    new Intl.DateTimeFormat('en', { timeZone: zone }).format();
  }
  async route(from: Point, to: Point, departure: string): Promise<Estimate> {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: this.zone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23' }).formatToParts(new Date(departure)).map(p=>[p.type,p.value]));
    const variables = { from: { lat:from[1],lon:from[0] }, to: { lat:to[1],lon:to[0] }, date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}:${parts.second}` };
    return this.cache.get(JSON.stringify([from,to,departure]), async () => {
      try {
        const response = await this.request(this.endpoint, { method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables}) });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (data.errors?.length || !Array.isArray(data.data?.plan?.itineraries)) throw new Error();
        const options: Exclude<Estimate,null>[] = [];
        for (const itinerary of data.data.plan.itineraries) {
          if (!Array.isArray(itinerary.legs) || !Number.isFinite(itinerary.endTime) || !Number.isFinite(itinerary.startTime) || itinerary.endTime < itinerary.startTime) throw new Error();
          if (!itinerary.legs.some((l: any) => l.transitLeg === true)) continue;
          const legs = itinerary.legs.map((l: any) => {
            if (typeof l.mode !== 'string' || !Number.isFinite(l.distance) || l.distance < 0) throw new Error();
            return { mode: l.mode, distanceMeters: l.distance };
          });
          // Include the wait before the first leg, not only time onboard/in transit.
          const durationSeconds = (itinerary.endTime - Date.parse(departure))/1000;
          if (itinerary.startTime < Date.parse(departure) || durationSeconds < 0) continue;
          options.push({ durationSeconds, distanceMeters: legs.reduce((n: number,l: any)=>n+l.distanceMeters,0), legs });
        }
        return options.sort((a,b)=>a.durationSeconds-b.durationSeconds || a.distanceMeters-b.distanceMeters)[0] ?? null;
      } catch { throw new RoutingError('Transit provider unavailable or incompatible; check OTP coverage and configuration'); }
    });
  }
  async matrix(anchor: Point, hotels: Hotel[], direction: TravelQuery['direction'], departure: string) {
    const output: Estimate[] = [];
    for (let offset=0;offset<hotels.length;offset+=4) output.push(...await Promise.all(hotels.slice(offset,offset+4).map(h=>this.route(
      direction==='from-anchor'?anchor:h.location.coordinates, direction==='from-anchor'?h.location.coordinates:anchor, departure))));
    return output;
  }
}
export class CombinedRouting extends MapboxRouting {
  readonly transit = process.env.OTP_GRAPHQL_URL ? new TransitRouting(process.env.OTP_GRAPHQL_URL, process.env.OTP_TIMEZONE || 'Asia/Seoul') : undefined;
  async matrix(anchor: Point, hotels: Hotel[], mode: Mode, direction: TravelQuery['direction'], departure?: string) {
    if (mode !== 'transit') return super.matrix(anchor,hotels,mode,direction);
    if (!this.transit || !departure) throw new RoutingError('Transit routing requires OTP_GRAPHQL_URL and a departure time');
    return this.transit.matrix(anchor,hotels,direction,departure);
  }
}
