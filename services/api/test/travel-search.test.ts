import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { travelAvailability } from '../src/travel-availability.ts';
import { registerTravelSearch } from '../src/travel-search.ts';
const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0,10);
const stay = { checkIn: day(10), checkOut: day(12), guests: 3 };
const rooms = [{ id: 'r1', hotel_id: 'h1', name: 'Family', nightly_cents: 15000, currency: 'USD', rate_plans: [] }, { id: 'r2', hotel_id: 'h1', name: 'Suite', nightly_cents: 20000, currency: 'USD', rate_plans: [] }];
test('larger discovery ranks all bounded candidates and rejects overflow before matrix calls',async()=>{
  let count=200,matrices=0;
  const collection:any={createIndex:async()=>{},find:(filter:any)=>{
    assert.ok(JSON.stringify(filter).includes('$centerSphere'));assert.ok(JSON.stringify(filter).includes('active'));
    return { sort: () => ({ limit: (limit:number) => ({
      toArray: async () => Array.from({length:Math.min(count,limit)},(_,i)=>({_id:String(i),location:{type:'Point',coordinates:[0,0]}})),
    }) }) };
  }};
  const routing:any={contours:async()=>({type:'FeatureCollection',features:[]}),matrix:async(_a:any,hotels:any[])=>{matrices++;return hotels.map((_,i)=>({durationSeconds:i+1,distanceMeters:i+1}));}};
  const app=express();app.use(express.json());registerTravelSearch(app,{db:()=>({collection:()=>collection})} as any,{} as any,routing);
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
  const send=(overrides={})=>fetch(`http://127.0.0.1:${(server.address() as any).port}/api/hotels/travel-search`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({anchor:[0,0],modes:['walking'],direction:'to-anchor',radiusKm:25,limit:100,...overrides})});
  try{
    const response=await send();const body=await response.json();assert.equal(response.status,200);assert.equal(body.meta.candidateCount,200);assert.equal(body.meta.matchedCount,200);assert.equal(body.data.length,100);assert.equal(body.meta.radiusKm,25);
    count=481;assert.equal((await send()).status,422);assert.equal(matrices,1);
    assert.equal((await send({radiusKm:201})).status,400);
    assert.equal((await send({modes:['transit'],departureTime:new Date(Date.now()+3600000).toISOString()})).status,503);
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
test('travel quotes use available room prices, count rooms once, and honor rate minimum stays', async () => {
  const room = { ...rooms[0], rate_plans: [{ id: 'plan', name: 'Breakfast', additionalNightlyCents: 1000, minNights: 3, breakfastIncluded: true }] };
  const pool: any = { query: async (_sql: string, values: any[]) => { assert.equal(values[2], 3); return { rows: [room, rooms[1]] }; } };
  const quotes = await travelAvailability(pool, stay, 0, 300);
  assert.equal(quotes.get('h1')?.nightlyCents, 15000); assert.equal(quotes.get('h1')?.totalCents, 30000); assert.equal(quotes.get('h1')?.availableRooms, 2);
  assert.equal((await travelAvailability(pool, stay, 155, 170)).size, 0);
  assert.equal((await travelAvailability(pool, { ...stay, checkOut: day(13) }, 155, 170)).get('h1')?.ratePlanId, 'plan');
  assert.equal((await travelAvailability(pool, stay, 0, 149)).size, 0);
});
test('travel endpoint validates stays before routing and rechecks rooms after routing', async () => {
  let calls = 0, queryCalls = 0, soldOut = false;
  const pool: any = { query: async () => { queryCalls++; return { rows: soldOut ? [] : rooms }; } };
  const hotel = { _id: 'h1', name: 'Hotel', priceFrom: 1, location: { type: 'Point', coordinates: [0,0] } };
  const collection: any = { createIndex: async () => {}, find: (filter: any) => {
    assert.ok(JSON.stringify(filter).includes('active'));
    // Live price eligibility uses IDs rather than a potentially stale catalog price.
    assert.ok(!JSON.stringify(filter).includes('priceFrom'));
    return { sort: () => ({ limit: () => ({ toArray: async () => [hotel] }) }) };
  } };
  const routing: any = { contours: async () => { calls++; return { type: 'FeatureCollection', features: [] }; }, matrix: async () => { soldOut = true; return [{ durationSeconds: 60, distanceMeters: 100 }]; } };
  const app = express(); app.use(express.json()); registerTravelSearch(app, { db: () => ({ collection: () => collection }) } as any, pool, routing);
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as any).port}/api/hotels/travel-search`;
  const query = { anchor: [0,0], modes: ['walking'], direction: 'to-anchor', ...stay };
  const send = (body: any) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await send({ ...query, checkOut: undefined })).status, 400);
    assert.equal((await send({ ...query, checkIn: '2027-02-30' })).status, 400);
    assert.equal((await send({ ...query, checkIn: day(-1) })).status, 400); assert.equal(calls, 0);
    const response = await send(query); const body = await response.json();
    assert.equal(response.status, 200); assert.equal(body.meta.availabilityApplied, true); assert.deepEqual(body.data, []); assert.equal(queryCalls, 2);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
