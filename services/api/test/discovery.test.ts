import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretSearch, matchingFacets, discoveryConditions } from '../src/discovery.ts';
import { seedDemo } from '../src/demo.ts';
import { hotelSchema } from '../src/hotel-model.ts';
import { createApp } from '../src/app.ts';

test('HTTP discovery facets cover all matches and validate filter input with Elasticsearch and fallback',async()=>{
  const hotels=[{_id:'a',name:'A',amenities:['wifi'],rating:null},{_id:'b',name:'B',amenities:['wifi','pool'],rating:{score:4,scale:5,reviewCount:2}}];
  const seen:any[]=[];
  const collection:any={find:(filter:any)=>{seen.push(filter);return {limit:()=>({toArray:async()=>hotels}),toArray:async()=>hotels};},aggregate:()=>({toArray:async()=>hotels}),countDocuments:async()=>2};
  let offline=false;const search:any={search:async(_input:any,_ids:any,size:number)=>{if(offline)throw Error();return {ids:hotels.map(h=>h._id),total:2};}};
  const app=createApp({db:()=>({collection:()=>collection})} as any,{} as any,undefined,undefined,search);
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const base=`http://127.0.0.1:${(server.address() as any).port}`;
  try{
    for(const fallback of [false,true]){offline=fallback;const response=await fetch(base+'/api/hotels?q=Seoul&amenities=wifi&minRating=0&facets=true');const body=await response.json();assert.equal(response.status,200);assert.equal(body.facets.total,2);assert.equal(body.facets.amenities.find((a:any)=>a.value==='pool').count,1);assert.equal(body.meta.degraded,fallback);}
    assert.ok(seen.every(f=>JSON.stringify(f).includes('amenities')));
    assert.equal((await fetch(base+'/api/hotels?amenities=unknown')).status,400);assert.equal((await fetch(base+'/api/hotels?minRating=11')).status,400);
    const interpret=(body:any)=>fetch(base+'/api/hotels/interpret',{method:'POST',headers:{'Content-Type':'application/json','X-GeoBook-Request':'1'},body:JSON.stringify(body)});
    const interpreted=await interpret({text:'Seoul tomorrow for two nights',referenceDate:'2026-12-31'});
    assert.equal(interpreted.status,200);assert.equal(interpreted.headers.get('cache-control'),'no-store');
    assert.equal((await interpreted.json()).filters.checkOut,'2027-01-03');
    assert.equal((await interpret({text:'Seoul tomorrow',referenceDate:'2027-02-30'})).status,400);
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('natural language produces a reviewable destination and bounded explicit filters',()=>{
  const result=interpretSearch('hotels in Seoul under $150 with wifi for 2 guests rated 8+');
  assert.equal(result.q,'Seoul');assert.deepEqual(result.filters,{amenities:['wifi'],maxPrice:150,guests:2,minRating:8});
  assert.ok(result.warnings.length);
  assert.equal(interpretSearch('Seoul without parking').q,'Seoul without parking');
  assert.deepEqual(interpretSearch('Seoul without parking').filters.amenities,[]);
  assert.equal(interpretSearch('Seoul for 100 guests rated 90').filters.guests,undefined);
  assert.equal(interpretSearch('Seoul for 100 guests rated 90').filters.minRating,undefined);
  const dates=interpretSearch('Seoul 2027-03-02 to 2027-03-05');
  assert.equal(dates.filters.checkIn,'2027-03-02');assert.equal(dates.q,'Seoul');
});
test('facets count each matching hotel once and normalize rating scales without inventing ratings',()=>{
  const facets=matchingFacets([{amenities:['Wi-Fi (demo)','wifi','Pool'],rating:{score:4,scale:5,reviewCount:2}}, {amenities:['Parking'],rating:null}, {amenities:[],rating:{score:9,scale:10,reviewCount:0}}]);
  assert.equal(facets.total,3);assert.equal(facets.amenities.find(a=>a.value==='wifi')?.count,1);
  assert.equal(facets.ratings.find(r=>r.value===8)?.count,1);assert.equal(facets.ratings.find(r=>r.value===9)?.count,0);
  assert.equal(discoveryConditions(['wifi','pool'],8).length,3);
});
test('Seoul seed has six attributed fictional properties and stable room IDs across reruns',async()=>{
  const hotels=new Map(), rooms=new Map();
  const pool:any={query:async(sql:string,values:any[])=>{
    if(sql.includes('INSERT INTO rooms')) rooms.set(values[0],values);
    return {rows:[{id:'demo-owner'}]};
  }};
  const mongo:any={db:()=>({collection:()=>({updateOne:async(filter:any,update:any)=>{if(!hotels.has(filter._id))hotels.set(filter._id,update.$setOnInsert);}})})};
  await seedDemo(pool,mongo);await seedDemo(pool,mongo);
  const seoul=[...hotels.values()].filter(h=>h.city==='Seoul');assert.equal(seoul.length,6);
  for(const h of seoul){hotelSchema.parse(h);assert.equal(h.countryCode,'KR');assert.equal(h.synthetic,true);assert.equal(h.rating,null);assert.equal(h.currency,'USD');}
  assert.equal([...rooms.values()].filter(r=>r[1].startsWith('demo:seoul-')).length,18);assert.equal(rooms.size,24);
});
