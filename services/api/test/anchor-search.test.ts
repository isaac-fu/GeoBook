import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { MapboxPlaces, registerAnchorSearch } from '../src/anchor-search.ts';
import { errors } from '../src/http.ts';
test('place search uses fixed provider endpoint, normalizes POIs and excludes invalid coordinates', async () => {
  const provider = new MapboxPlaces('private-token', async (url: any) => {
    assert.equal(url.origin, 'https://api.mapbox.com'); assert.equal(url.pathname, '/search/searchbox/v1/forward');
    assert.equal(url.searchParams.get('q'), 'Central Park'); assert.equal(url.searchParams.get('proximity'), '-73,40');
    return Response.json({ type: 'FeatureCollection', attribution: 'Mapbox attribution', features: [
      { geometry: { type: 'Point', coordinates: [-73.97, 40.78] }, properties: { mapbox_id: 'park', name: 'Central Park', full_address: 'New York', privateField: 'secret' } },
      { geometry: { type: 'Point', coordinates: [999, 40] }, properties: { name: 'Invalid' } },
    ] });
  });
  assert.deepEqual(await provider.search({ q: 'Central Park', proximity: [-73,40] }), { data: [{ id: 'park', name: 'Central Park', address: 'New York', coordinates: [-73.97,40.78] }], attribution: 'Mapbox attribution' });
});
test('provider failures do not leak tokens and missing configuration is actionable', async () => {
  await assert.rejects(new MapboxPlaces('').search({ q: 'park', proximity: [0,0] }), /MAPBOX_TOKEN/);
  await assert.rejects(new MapboxPlaces('secret', async () => { throw Error('https://provider?access_token=secret'); }).search({ q: 'park', proximity: [0,0] }), error => !String(error).includes('secret') && String(error).includes('unavailable'));
});
test('location route validates input, disables caching and limits requests', async () => {
  const app = express(); app.use(express.json());
  registerAnchorSearch(app, { search: async () => ({ data: [], attribution: 'Mapbox' }) } as any); app.use(errors);
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as any).port}/api/locations/search`;
  const send = (body: any) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await send({ q: 'x', proximity: [0,0] })).status, 400);
    assert.equal((await send({ q: 'park', proximity: [200,0] })).status, 400);
    for (let i = 0; i < 20; i++) { const response = await send({ q: 'park', proximity: [0,0] }); assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store'); }
    assert.equal((await send({ q: 'park', proximity: [0,0] })).status, 429);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
