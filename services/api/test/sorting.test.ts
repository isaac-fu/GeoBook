import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankHotels, compareTravelRows } from '../src/travel.ts';
import { elasticQuery, searchDocument } from '../src/elastic-search.ts';
import { travelSearchSchema } from '../src/travel-search.ts';

test('descending multi-modal sorting reverses hotels, not best-mode selection',()=>{
  const hotels:any=[{_id:'a'},{_id:'b'}];
  const matrices={walking:[{durationSeconds:100,distanceMeters:200},{durationSeconds:300,distanceMeters:500}],driving:[{durationSeconds:50,distanceMeters:400},{durationSeconds:70,distanceMeters:600}]};
  const query:any={modes:['walking','driving'],maxMinutes:10,match:'all',sortBy:'duration',sortOrder:'desc'};
  const rows=rankHotels(hotels,matrices,query);assert.deepEqual(rows.map(r=>r.hotel._id),['b','a']);assert.ok(rows.every(r=>r.bestMode==='driving'));assert.deepEqual(rows.map(r=>r.score),[70,50]);
  const distance=rankHotels(hotels,matrices,{...query,sortBy:'distance'});assert.deepEqual(distance.map(r=>r.score),[500,200]);assert.ok(distance.every(r=>r.bestMode==='walking'));
});
test('price and normalized rating sorts keep missing values last in both directions with stable ties',()=>{
  const rows=[{hotel:{_id:'a',name:'Alpha',priceFrom:100,currency:'USD',rating:{score:4,scale:5,reviewCount:10}}},{hotel:{_id:'b',name:'Beta',priceFrom:200,currency:'USD',rating:{score:9,scale:10,reviewCount:1}}},{hotel:{_id:'c',name:'Unknown',priceFrom:null,rating:null}}];
  for(const sortBy of ['price','rating'] as const){assert.deepEqual([...rows].sort((a,b)=>compareTravelRows(a,b,{sortBy,sortOrder:'asc'})).map(r=>r.hotel._id),['a','b','c']);assert.deepEqual([...rows].sort((a,b)=>compareTravelRows(a,b,{sortBy,sortOrder:'desc'})).map(r=>r.hotel._id),['b','a','c']);}
  const fresh=rows.map(r=>({...r,hotel:{...r.hotel}}));fresh[0].hotel.priceFrom=300;
  assert.equal(fresh.sort((a,b)=>compareTravelRows(a,b,{sortBy:'price',sortOrder:'desc'}))[0].hotel._id,'a');
});
test('Elasticsearch ordering stays global, missing-last, and schema accepts only declared directions',()=>{
  const q=elasticQuery({q:'Seoul',page:2,sort:'price',sortOrder:'desc'},['a','b']);
  assert.equal(q.from,20);assert.deepEqual(q.sort[0],{priceFrom:{order:'desc',missing:'_last',unmapped_type:'double'}});
  assert.deepEqual(elasticQuery({q:'',page:1,sort:'rating',sortOrder:'desc'},['a']).sort[0],{ratingScore:{order:'desc',missing:'_last',unmapped_type:'double'}});
  assert.equal(searchDocument({rating:{score:4,scale:5,reviewCount:1}}).ratingScore,8);
  assert.equal(searchDocument({rating:{score:4,scale:5,reviewCount:0}}).ratingScore,null);
  assert.equal(travelSearchSchema.safeParse({anchor:[0,0],modes:['walking'],sortBy:'price',sortOrder:'desc'}).success,true);
  assert.equal(travelSearchSchema.safeParse({anchor:[0,0],modes:['walking'],sortOrder:'invalid'}).success,false);
});
