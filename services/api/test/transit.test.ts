import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TransitRouting } from '../src/transit.ts';
import { RoutingCache } from '../src/routing-cache.ts';
import { spatialFilter, rankHotels } from '../src/travel.ts';

test('routing cache shares concurrent work, expires, bounds entries, and retries failures',async()=>{
  let now=0,calls=0;const cache=new RoutingCache(60,2,()=>now);const load=async()=>++calls;
  assert.deepEqual(await Promise.all([cache.get('a',load),cache.get('a',load)]),[1,1]);
  now=61;assert.equal(await cache.get('a',load),2);await cache.get('b',load);await cache.get('c',load);assert.equal(await cache.get('a',load),5);
  await assert.rejects(cache.get('bad',async()=>{throw Error('offline');}));assert.equal(await cache.get('bad',load),6);
});
test('transit includes initial wait and combined legs, preserves direction, localizes departure, and caches',async()=>{
  const departure='2027-01-02T00:00:00Z', start=Date.parse(departure);let calls=0;
  const otp=new TransitRouting('http://localhost:8081/otp/gtfs/v1','Asia/Seoul',async(_url,init)=>{
    calls++;const body=JSON.parse(String(init?.body));assert.equal(body.variables.date,'2027-01-02');assert.equal(body.variables.time,'09:00:00');
    assert.deepEqual(body.variables.from,{lat:37.56,lon:126.98});assert.deepEqual(body.variables.to,{lat:37.57,lon:127});
    return Response.json({data:{plan:{itineraries:[{startTime:start+120000,endTime:start+1200000,duration:1080,legs:[{mode:'WALK',distance:200,transitLeg:false},{mode:'SUBWAY',distance:3000,transitLeg:true},{mode:'WALK',distance:100,transitLeg:false}]}]}}});
  });
  const hotel:any={_id:'h',location:{coordinates:[126.98,37.56]}};
  const first=await otp.matrix([127,37.57],[hotel],'to-anchor',departure);assert.equal(first[0]?.durationSeconds,1200);assert.equal(first[0]?.distanceMeters,3300);assert.equal(first[0]?.legs?.length,3);
  await otp.matrix([127,37.57],[hotel],'to-anchor',departure);assert.equal(calls,1);
});
test('transit outages fail explicitly; no itineraries and walk-only routes are not fabricated transit',async()=>{
  for(const body of [{errors:[{message:'secret'}]},{}]) {
    const otp=new TransitRouting('http://localhost/otp','UTC',async()=>Response.json(body));
    await assert.rejects(otp.route([0,0],[1,1],'2027-01-02T00:00:00Z'),/Transit provider unavailable/);
  }
  const otp=new TransitRouting('http://localhost/otp','UTC',async()=>Response.json({data:{plan:{itineraries:[]}}}));
  assert.equal(await otp.route([0,0],[1,1],'2027-01-02T00:00:00Z'),null);
  const walking=new TransitRouting('http://localhost/otp','UTC',async()=>Response.json({data:{plan:{itineraries:[{startTime:Date.parse('2027-01-02T00:00:00Z'),endTime:Date.parse('2027-01-02T00:10:00Z'),legs:[{mode:'WALK',distance:100,transitLeg:false}]}]}}}));
  assert.equal(await walking.route([0,0],[1,1],'2027-01-02T00:00:00Z'),null);
  assert.throws(()=>new TransitRouting('http://user:pass@localhost/otp','UTC'));
});
test('transit candidates are never excluded by road contours and rank by complete journey',()=>{
  const query:any={anchor:[0,0],modes:['walking','transit'],direction:'from-anchor',maxMinutes:30,match:'any',sortBy:'duration'};
  assert.deepEqual(spatialFilter({},query),{});
  const hotel:any={_id:'h',location:{coordinates:[0,0]}};
  const rows=rankHotels([hotel],{walking:[{durationSeconds:2000,distanceMeters:2000}],transit:[{durationSeconds:1200,distanceMeters:3000}]},query);
  assert.equal(rows[0].bestMode,'transit');assert.equal(rows[0].score,1200);
});
