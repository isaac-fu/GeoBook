import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretSearch } from '../src/natural-language.ts';
import { travelSearchSchema } from '../src/travel-search.ts';
import { prepareTravelIntent, travelRings, hasPriceBudget } from '../../../apps/guest-web/src/travel-intent.js';
import { MapboxPlaces } from '../src/anchor-search.ts';

test('natural language hands 20-minute walking or transit criteria to routing after anchor selection',()=>{
  const parsed=interpretSearch('hotels within 20 minutes of Central Park, New York by walking or public transit under $150 for two guests');
  assert.equal(parsed.travel?.anchorQuery,'Central Park, New York');assert.deepEqual(parsed.travel?.modes,['walking','transit']);assert.equal(parsed.travel?.match,'any');assert.equal(parsed.travel?.direction,'to-anchor');assert.equal(parsed.filters.maxPrice,150);assert.equal(parsed.filters.guests,2);
  const initial=prepareTravelIntent(parsed,{name:'Central Park',coordinates:[-73.97,40.78]});
  const query=travelSearchSchema.parse({...initial,anchor:initial.anchor,ringsMinutes:travelRings(initial.maxMinutes),departureTime:new Date(Date.now()+3600000).toISOString()});
  assert.equal(query.maxMinutes,20);assert.equal(query.ringsMinutes.at(-1),20);assert.equal(query.maxPrice,150);assert.equal(hasPriceBudget(initial),true);
  assert.throws(()=>prepareTravelIntent(parsed,null));
});
test('travel interpretation preserves conjunction, direction, dates, and amenity constraints',()=>{
  const parsed=interpretSearch('hotels within 20 minutes from Seoul Station by walking and public transit with wifi tomorrow for three nights','2026-11-28');
  assert.equal(parsed.travel?.match,'all');assert.equal(parsed.travel?.direction,'from-anchor');assert.deepEqual(parsed.filters.amenities,['wifi']);assert.equal(parsed.filters.checkIn,'2026-11-29');assert.equal(parsed.filters.checkOut,'2026-12-02');
  assert.equal(hasPriceBudget(parsed.filters),false);
  assert.deepEqual(interpretSearch('hotels within 20 minutes of Seoul Station').travel?.modes,[]);
  assert.equal(interpretSearch('hotels in Seoul within 20 minutes of City Hall by walking.').travel?.anchorQuery,'City Hall, Seoul');
  assert.equal(interpretSearch('hotels within 20 minutes of City Hall or Airport by walking').travel,undefined);
});
test('unsupported travel budgets, modes and negation are not silently substituted',()=>{
  for(const text of ['hotels within 90 minutes of X Station by walking','hotels within 20 minutes of X Station by helicopter','hotels not within 20 minutes of X Station by walking','hotels within 20 minutes of X by walking and cycling or transit'])assert.equal(interpretSearch(text).travel,undefined,text);
  assert.equal(interpretSearch('"Within 20 minutes of Park"').travel,undefined);
});
test('standalone anchor lookup has no invented proximity bias',async()=>{
  const provider=new MapboxPlaces('test',async(url:any)=>{assert.equal(url.searchParams.has('proximity'),false);return Response.json({type:'FeatureCollection',features:[]});});
  await provider.search({q:'Central Park, New York'});
});
