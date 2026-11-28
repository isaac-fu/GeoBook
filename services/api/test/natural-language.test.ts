import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretSearch } from '../src/natural-language.ts';
import { matchingFacets } from '../src/discovery.ts';
const reference='2026-11-24';

test('conversational requests retain the destination while extracting synonyms and stay details',()=>{
  const result=interpretSearch('Find hotels in Seoul tomorrow for three nights, up to $150 with wireless internet for two adults',reference);
  assert.equal(result.q,'Seoul');assert.equal(result.filters.checkIn,'2026-11-25');assert.equal(result.filters.checkOut,'2026-11-28');
  assert.equal(result.filters.maxPrice,150);assert.equal(result.filters.guests,2);assert.deepEqual(result.filters.amenities,['wifi']);
});
test('common budget phrasings, thousands separators, ratings and sorting are recognized',()=>{
  for(const phrase of ['up to $150','at most 150 dollars','no more than $150','$150 or less','budget of 150 USD']) {
    const result=interpretSearch('Seoul '+phrase,reference);assert.equal(result.filters.maxPrice,150,phrase);assert.equal(result.q,'Seoul',phrase);
  }
  const range=interpretSearch('Seoul between $1,000 and $2,000 per night highest rated',reference);
  assert.equal(range.filters.minPrice,1000);assert.equal(range.filters.maxPrice,2000);assert.equal(range.filters.sort,'rating');
  assert.equal(interpretSearch('Seoul rated 4.5/5 or higher',reference).filters.minRating,9);
});
test('names and quoted property names are not stripped of meaningful words',()=>{
  assert.equal(interpretSearch('hotels in The Hague with wifi',reference).q,'The Hague');
  const quoted=interpretSearch('Find "The Pool Hotel" under $200',reference);
  assert.equal(quoted.q,'The Pool Hotel');assert.deepEqual(quoted.filters.amenities,[]);assert.equal(quoted.filters.maxPrice,200);
  assert.equal(interpretSearch('The Hotel California',reference).q,'The Hotel California');
});
test('relative dates are deterministic across month/year boundaries and assumptions are visible',()=>{
  const year=interpretSearch('Seoul tomorrow for two nights','2026-12-31');
  assert.equal(year.filters.checkIn,'2027-01-01');assert.equal(year.filters.checkOut,'2027-01-03');
  const leap=interpretSearch('Seoul from 2028-02-28 for two nights',reference);assert.equal(leap.filters.checkOut,'2028-03-01');
  assert.match(interpretSearch('Seoul tonight',reference).warnings.join(' '),/one-night/);
  assert.equal(interpretSearch('Seoul tomorrow for 0 nights',reference).filters.checkOut,undefined);
  assert.equal(interpretSearch('Seoul tomorrow for 91 nights',reference).filters.checkOut,undefined);
});
test('ambiguous/unsupported requests remain explicit instead of applying misleading filters',()=>{
  for(const query of ['Seoul wifi or pool','Seoul near the station','Seoul next weekend','Seoul 4-star hotels','Seoul for 2 adults and 1 child','Seoul total budget $500','Seoul for -2 guests','Seoul for 2.5 guests']) {
    const result=interpretSearch(query,reference);assert.equal(result.q,query);assert.equal(result.recognized,true);assert.deepEqual(result.filters,{amenities:[]});assert.ok(result.warnings.length);
  }
  const free=interpretSearch('hotels in Seoul with free parking',reference);assert.equal(free.q,'Seoul');assert.deepEqual(free.filters.amenities,['parking']);assert.match(free.warnings.join(' '),/whether it is free/);
  const conflict=interpretSearch('Seoul for 2 guests for 4 guests',reference);assert.equal(conflict.filters.guests,undefined);assert.match(conflict.warnings.join(' '),/Conflicting/);
});
test('multiple amenities are deduplicated and punctuation does not pollute destination search',()=>{
  const result=interpretSearch('Show me a hotel in New York with swimming pool, gym and wi-fi',reference);
  assert.equal(result.q,'New York');assert.deepEqual([...result.filters.amenities].sort(),['gym','pool','wifi']);
  assert.deepEqual(interpretSearch('Seoul with wifi and wireless internet',reference).filters.amenities,['wifi']);
  assert.equal(matchingFacets([{amenities:['Wireless internet']}]).amenities.find(a=>a.value==='wifi')?.count,1);
  assert.equal(interpretSearch('hotels in Seoul with wifi and a pool',reference).q,'Seoul');
});
