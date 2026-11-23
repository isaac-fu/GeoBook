import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import HotelRating from '../../../apps/guest-web/src/HotelRating.jsx';
import { interpretSearch } from '../src/discovery.ts';
import { searchDocument } from '../src/elastic-search.ts';
import { hotelSearchFilter } from '../src/hotel-search.ts';

test('rating cards normalize scores, show review provenance, and never invent missing ratings',()=>{
  const render=(rating:any)=>renderToStaticMarkup(React.createElement(HotelRating,{hotel:{rating}}));
  const html=render({score:4.2,scale:5,reviewCount:12,provider:'Example reviews'});
  assert.match(html,/8.4\/10/);assert.match(html,/12 reviews/);assert.match(html,/Example reviews/);
  for(const value of [null,{score:9,scale:10,reviewCount:0},{score:11,scale:10,reviewCount:2}])assert.match(render(value),/Not yet rated/);
  assert.match(render({score:0,scale:10,reviewCount:1,provider:'<script>'}),/0.0\/10/);
  assert.ok(!render({score:5,scale:10,reviewCount:1,provider:'<script>'}).includes('<script>'));
});
test('natural-language range and sorting become structured filters with explicit review',()=>{
  const result=interpretSearch('hotels in Seoul between $100 and $200 with wifi for two guests cheapest first');
  assert.equal(result.q,'Seoul');assert.equal(result.recognized,true);
  assert.deepEqual(result.filters,{amenities:['wifi'],minPrice:100,maxPrice:200,sort:'price',sortOrder:'asc',guests:2});
  assert.equal(interpretSearch('Seoul highest rated').filters.sortOrder,'desc');
  assert.equal(interpretSearch('The Hotel California').recognized,false);
  assert.equal(interpretSearch('Seoul above $100').filters.minPrice,100);
});
test('unsupported currency and invalid ranges/dates do not silently become valid budgets',()=>{
  assert.equal(interpretSearch('Seoul under 100 EUR').filters.maxPrice,undefined);
  assert.equal(interpretSearch('Seoul between $200 and $100').filters.maxPrice,undefined);
  assert.equal(interpretSearch('Seoul 2027-02-30 to 2027-03-02').filters.checkIn,undefined);
  const dates=interpretSearch('Seoul from 2027-02-01 to 2027-02-03');assert.equal(dates.filters.minPrice,undefined);assert.equal(dates.filters.checkIn,'2027-02-01');
  assert.equal(interpretSearch('Seoul for 0 guests').filters.guests,undefined);
});
test('Seoul and common city aliases work in indexed documents and fallback filters',()=>{
  const doc=searchDocument({_id:'s',city:'Seoul',countryCode:'KR'});assert.match(doc.destination,/서울/);assert.match(doc.destination,/대한민국/);
  assert.match(JSON.stringify(hotelSearchFilter('서울')),/Seoul/);assert.match(JSON.stringify(hotelSearchFilter('NYC')),/New York/);
  assert.match(JSON.stringify(hotelSearchFilter('Republic of Korea')),/South/);
});
