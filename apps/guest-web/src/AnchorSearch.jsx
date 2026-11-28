import React, { useEffect, useRef, useState } from 'react';
import { api } from './client.jsx';

export default function AnchorSearch({ anchor, onSelect, initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery), [results, setResults] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pending = useRef(null);
  useEffect(() => { pending.current?.abort(); setBusy(false); setResults(null); }, [anchor?.[0], anchor?.[1]]);
  useEffect(() => () => pending.current?.abort(), []);
  async function search(e) {
    e.preventDefault(); pending.current?.abort(); const c = new AbortController(); pending.current = c;
    setBusy(true); setError(''); setResults(null);
    try { const response = await api('/locations/search', { method: 'POST', body: { q: query, proximity: anchor }, signal: c.signal }); if (!c.signal.aborted) setResults(response); }
    catch(e) { if (!c.signal.aborted) setError(e.message); }
    finally { if (!c.signal.aborted) setBusy(false); }
  }
  return <section className="anchor-search"><form onSubmit={search}><label htmlFor="anchor-location">Address, attraction, or venue</label><input id="anchor-location" type="search" minLength="2" maxLength="256" required value={query} placeholder="e.g. Central Park, New York" onChange={e => { pending.current?.abort(); setBusy(false); setResults(null); setError(''); setQuery(e.target.value); }}/><button className="explore-button" disabled={busy || query.trim().length < 2}>{busy ? 'Searching places…' : 'Search places'}</button></form>
    <div aria-live="polite">{error && <p className="error" role="alert">{error}</p>}{results?.data.length === 0 && <p>No places found. Add a city or street address, or choose a spot on the map.</p>}</div>
    {results && <><ul className="anchor-results" aria-label="Location matches">{results.data.map(place => <li key={place.id}><button type="button" onClick={() => { onSelect({ ...place, attribution: results.attribution }); setResults(null); }}><strong>{place.name}</strong><span>{place.address}</span></button></li>)}</ul><small>{results.attribution}</small></>}
  </section>;
}
