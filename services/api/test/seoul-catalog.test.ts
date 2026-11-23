import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateHotels } from '../src/hotel-model.ts';
test('Seoul OSM sample is validated, attributed, unpriced and geographically bounded',()=>{
  const hotels=validateHotels(JSON.parse(readFileSync('data/osm-seoul.json','utf8')));
  assert.equal(hotels.length,30);
  for(const h of hotels){assert.equal(h.countryCode,'KR');assert.equal(h.city,'Seoul');assert.equal(h.synthetic,false);assert.equal(h.priceFrom,null);assert.equal(h.rating,null);assert.equal(h.source.license,'ODbL-1.0');const [lng,lat]=h.location.coordinates;assert.ok(lng>=126.97&&lng<=127.01&&lat>=37.55&&lat<=37.58);}
});
