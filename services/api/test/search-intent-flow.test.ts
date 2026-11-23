import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretSearch } from '../src/discovery.ts';
import { needsInterpretationReview, reviewedSearch, searchParams } from '../../../apps/guest-web/src/search-intent.js';

const original='hotels in Seoul under $150 with wifi for 2 guests';
const defaults={guests:4,amenities:[],minRating:0,minPrice:'',maxPrice:'',sort:'relevance',sortOrder:'desc'};
test('the screenshot query is reviewed and submitted as Seoul plus structured filters',()=>{
  const parsed=interpretSearch(original);
  assert.equal(needsInterpretationReview(parsed,original),true);
  const reviewed=reviewedSearch(parsed,defaults);
  const params=searchParams(reviewed.query,reviewed.criteria);
  assert.equal(params.get('q'),'Seoul');assert.equal(params.get('maxPrice'),'150');assert.equal(params.get('amenities'),'wifi');assert.equal(params.get('guests'),'2');
  assert.ok(!params.toString().includes('hotels+in'));assert.equal(params.get('page'),'1');
});
test('older interpretation responses cannot silently fall through to a literal sentence search',()=>{
  const {recognized,...legacy}=interpretSearch(original);
  assert.equal(needsInterpretationReview(legacy,original),true);
  assert.equal(needsInterpretationReview(interpretSearch('Seoul'),'Seoul'),false);
  assert.throws(()=>needsInterpretationReview({},original),/Update the API/);
});
test('reviewed queries remain stable for pagination and sorting and preserve zero budgets',()=>{
  const next=reviewedSearch(interpretSearch(original),defaults);
  const params=searchParams(next.query,{...next.criteria,sort:'price',sortOrder:'asc',minPrice:0},2);
  assert.equal(params.get('q'),'Seoul');assert.equal(params.get('page'),'2');assert.equal(params.get('minPrice'),'0');assert.equal(params.get('maxPrice'),'150');
});
