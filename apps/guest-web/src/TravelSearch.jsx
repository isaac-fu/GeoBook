import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import HotelPrice from './HotelPrice.jsx';
import HotelRating from './HotelRating.jsx';
import AnchorSearch from './AnchorSearch.jsx';
import { api, money, today, hotelLink } from './client.jsx';
import { readStay, saveStay } from './stay-selection.js';
import { travelRings, hasPriceBudget } from './travel-intent.js';
function startingStay() {
  const saved = readStay(), tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const checkIn = /^\d{4}-\d{2}-\d{2}$/.test(saved.checkIn) && saved.checkIn >= today() ? saved.checkIn : tomorrow;
  const checkOut = /^\d{4}-\d{2}-\d{2}$/.test(saved.checkOut) && saved.checkOut > checkIn ? saved.checkOut : new Date(Date.parse(checkIn) + 2 * 86400000).toISOString().slice(0, 10);
  return { checkIn, checkOut, guests: Number(saved.guests) || 2 };
}
import './travel-map.css';
const modes = ['walking', 'cycling', 'driving', 'transit'];
const colors = { walking: '#007c74', cycling: '#8b54bb', driving: '#dc7931', transit:'#2053aa' };
const hotelIcon = L.divIcon({
  className: 'travel-hotel-marker', iconSize: [36, 50], iconAnchor: [18, 50], tooltipAnchor: [0, -46],
  html: '<span class="travel-hotel-badge"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V3h14v18M3 21h18M10 21v-5h4v5M9 7h1m4 0h1M9 11h1m4 0h1"/></svg></span><span class="travel-hotel-stem"></span>',
});
const anchorIcon = L.divIcon({
  className: 'travel-anchor-marker', iconSize: [26, 26], iconAnchor: [13, 13], tooltipAnchor: [0, 16],
  html: '<svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="9"/><path d="M13 1v7m0 10v7M1 13h7m10 0h7"/><circle class="anchor-center" cx="13" cy="13" r="2"/></svg>',
});
function TravelMap({ hotel, anchor, onAnchor, result, visible, selected, onSelect }) {
  const element = useRef(null), map = useRef(null), layers = useRef(null);
  const click = useRef(onAnchor); click.current = onAnchor;
  useEffect(() => {
    const instance = L.map(element.current).setView([anchor[1], anchor[0]], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19,
    }).addTo(instance);
    instance.on('click', e => click.current([e.latlng.lng, e.latlng.lat]));
    map.current = instance; layers.current = L.layerGroup().addTo(instance);
    return () => { instance.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    if (!map.current || !hotel) return;
    const [lng, lat] = hotel.location.coordinates;
    const label = document.createElement('span'); label.textContent = `${hotel.name} · Fixed hotel location`;
    const marker = L.marker([lat, lng], { icon: hotelIcon, draggable: false, bubblingMouseEvents: false,
      title: `${hotel.name} — fixed hotel location`, alt: `${hotel.name} hotel`, zIndexOffset: 1000 })
      .bindTooltip(label).addTo(map.current);
    return () => { marker.remove(); };
  }, [hotel]);
  useEffect(() => {
    if (!map.current) return;
    layers.current.clearLayers();
    for (const mode of visible) {
      const geo = result?.contours[mode];
      if (!geo) continue;
      const features = [...geo.features].sort((a, b) => b.properties.contour - a.properties.contour);
      L.geoJSON({ ...geo, features }, {
        style: () => ({ color: colors[mode], weight: 2, fillColor: colors[mode], fillOpacity: 0.10 }),
        onEachFeature: (feature, layer) => layer.bindTooltip(`${mode} · ${feature.properties.contour} min from anchor`),
      }).addTo(layers.current);
    }
    L.marker([anchor[1], anchor[0]], { icon: anchorIcon, draggable: false, bubblingMouseEvents: false,
      title: 'Travel anchor — click the map to move', alt: 'Travel search anchor', zIndexOffset: 1100 })
      .bindTooltip('Travel anchor — click the map to move').addTo(layers.current);
    for (const [index, row] of (result?.data ?? []).entries()) {
      if (row.hotel._id === hotel?._id) continue;
      const [lng, lat] = row.hotel.location.coordinates;
      const label = document.createElement('span'); label.textContent = `${index + 1}. ${row.hotel.name ?? 'Hotel'}`;
      L.circleMarker([lat, lng], { radius: selected === row.hotel._id ? 11 : 7, color: '#fff', weight: 2, fillColor: selected === row.hotel._id ? '#dc7931' : '#007c74', fillOpacity: 1 })
        .bindTooltip(label).on('click', e => { L.DomEvent.stopPropagation(e); onSelect(row.hotel._id); }).addTo(layers.current);
    }
  }, [hotel, anchor, result, visible, selected]);
  useEffect(() => { map.current?.panTo([anchor[1], anchor[0]]); }, [anchor]);
  useEffect(() => {
    if (!result || !map.current) return;
    const bounds = L.latLngBounds([[anchor[1], anchor[0]]]);
    if(hotel) bounds.extend([hotel.location.coordinates[1], hotel.location.coordinates[0]]);
    for (const row of result.data) bounds.extend([row.hotel.location.coordinates[1], row.hotel.location.coordinates[0]]);
    for (const geo of Object.values(result.contours)) {
      const region = L.geoJSON(geo).getBounds(); if (region.isValid()) bounds.extend(region);
    }
    map.current.fitBounds(bounds, { padding: [35, 35], maxZoom: 14 });
  }, [result, hotel]);
  return <div ref={element} className="map" aria-label="Hotel search map. Click to choose an anchor." />;
}

export default function TravelSearch({ hotel, onBack, initialSearch }) {
  const [anchor, setAnchor] = useState(initialSearch?.anchor || hotel.location.coordinates);
  const [anchorLabel, setAnchorLabel] = useState(initialSearch?.anchorLabel || hotel?.name || 'Selected location'), [anchorAttribution, setAnchorAttribution] = useState(initialSearch?.anchorAttribution || '');
  const [stay, setStay] = useState(()=>({...startingStay(),...(initialSearch?.checkIn?{checkIn:initialSearch.checkIn}:{}),...(initialSearch?.checkOut?{checkOut:initialSearch.checkOut}:{}),guests:initialSearch?.guests || startingStay().guests})), [availableOnly, setAvailableOnly] = useState(initialSearch ? !!(initialSearch.checkIn && initialSearch.checkOut) : true);
  const [chosen, setChosen] = useState(initialSearch?.modes || ['walking', 'cycling']);
  const [visible, setVisible] = useState(modes);
  const [direction, setDirection] = useState(initialSearch?.direction || 'from-anchor');
  const [budget, setBudget] = useState(initialSearch?.maxMinutes || 30), [distance, setDistance] = useState('');
  const [includeUnpriced, setIncludeUnpriced] = useState(!hasPriceBudget(initialSearch));
  const [price, setPrice] = useState(() => { const value = initialSearch ? (initialSearch.maxPrice === '' ? 100000 : initialSearch.maxPrice ?? 100000) : readStay().maxPrice; return value === '' || value == null ? 300 : value; }), [match, setMatch] = useState(initialSearch?.match || 'any'), [sort, setSort] = useState(initialSearch && ['price','rating','name'].includes(initialSearch.sort) ? initialSearch.sort : 'duration');
  const [sortOrder,setSortOrder]=useState(initialSearch && ['price','rating','name'].includes(initialSearch.sort) ? initialSearch.sortOrder : 'asc'), [amenities,setAmenities]=useState(initialSearch?.amenities || []), [minRating,setMinRating]=useState(initialSearch?.minRating || 0);
  const [minPrice,setMinPrice]=useState(initialSearch?.minPrice || 0);
  const [result, setResult] = useState(null), [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [transitEnabled,setTransitEnabled]=useState(false), [radius,setRadius]=useState(50), [departure,setDeparture]=useState('');
  useEffect(()=>{const c=new AbortController();api('/travel/config',{signal:c.signal}).then(r=>setTransitEnabled(r.transit)).catch(()=>{});return()=>c.abort();},[]);
  const request = useRef(null);
  function invalidate() { request.current?.abort(); setLoading(false); setResult(null); setError(''); setSelected(null); }
  function moveAnchor(point, label = 'Selected map coordinates', attribution = '') { invalidate(); setAnchor(point); setAnchorLabel(label); setAnchorAttribution(attribution); }
  function rememberStay() { saveStay(availableOnly ? { ...stay, maxPrice: price, fromTravel: true } : { checkIn: '', checkOut: '', guests: stay.guests }); }
  useEffect(() => () => request.current?.abort(), []);
  async function search(e, sortSelection = sort, orderSelection = sortOrder) {
    e.preventDefault(); invalidate();
    if(chosen.includes('transit')&&!transitEnabled){setError('Public transit is not configured. Configure the transit provider or explicitly remove transit to search other modes.');return;}
    if (!chosen.length) { setError('Choose at least one travel mode.'); return; }
    const controller = new AbortController(); request.current = controller; setLoading(true);
    try {
      const ringsMinutes = travelRings(budget);
      const response = await fetch('/api/hotels/travel-search', { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json', 'X-GeoBook-Request': '1' }, body: JSON.stringify({
        anchor, modes: chosen, direction, ringsMinutes, maxMinutes: Number(budget),
        radiusKm:Number(radius), ...(chosen.includes('transit') ? {departureTime:new Date(departure).toISOString()} : {}),
        ...(distance ? { maxDistanceMeters: Number(distance) * 1000 } : {}),
        minPrice:Number(minPrice), maxPrice: Number(price), includeUnpriced: availableOnly ? false : includeUnpriced, match, sortBy: sortSelection, sortOrder: orderSelection, amenities, minRating:Number(minRating), limit: 100,
        ...(availableOnly ? { ...stay, guests: Number(stay.guests) } : {}),
      }) });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Check your search filters and try again.');
      if (!controller.signal.aborted) { setResult(body); rememberStay(); }
    } catch (err) { if (!controller.signal.aborted) setError(err instanceof SyntaxError ? 'The search API is unavailable. Start the API and try again.' : err.message); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }
  return <>
    <section className="travel-search"><button className="explore-button" onClick={() => { rememberStay(); onBack(); }}>← Back</button><section className="intro"><div><p className="eyebrow">STAY WITHIN REACH</p><h1>Explore your surroundings.</h1><p>{hotel ? `The hotel pin stays at ${hotel.name}. ` : ''}Click the map to move the travel anchor.</p></div></section>
    <div className="workspace"><aside><h2>Choose your travel anchor</h2><AnchorSearch anchor={anchor} onSelect={place => moveAnchor(place.coordinates, [place.name, place.address].filter(Boolean).join(', '), place.attribution)}/><p className="anchor-label"><strong>Anchor:</strong> {anchorLabel}</p>{anchorAttribution && <small>{anchorAttribution}</small>}<form onSubmit={search} onChange={invalidate}>
      <h2>Where do you want to be?</h2><p className="muted">Click the map or enter coordinates.</p>
      <div className="pair"><label>Longitude<input type="number" step="any" min="-180" max="180" required value={anchor[0]} onChange={e => moveAnchor([Number(e.target.value), anchor[1]])}/></label><label>Latitude<input type="number" step="any" min="-90" max="90" required value={anchor[1]} onChange={e => moveAnchor([anchor[0], Number(e.target.value)])}/></label></div>
      <fieldset><legend>Your stay</legend><label className="check"><input type="checkbox" checked={availableOnly} onChange={e => setAvailableOnly(e.target.checked)}/> Only hotels with available rooms</label><div className="pair"><label>Check-in<input type="date" required={availableOnly} disabled={!availableOnly} min={today()} value={stay.checkIn} onChange={e => setStay({ ...stay, checkIn: e.target.value })}/></label><label>Check-out<input type="date" required={availableOnly} disabled={!availableOnly} min={stay.checkIn || today()} value={stay.checkOut} onChange={e => setStay({ ...stay, checkOut: e.target.value })}/></label></div><label>Guests in one room<input type="number" min="1" max="30" required disabled={!availableOnly} value={stay.guests} onChange={e => setStay({ ...stay, guests: e.target.value })}/></label><p className="muted">{availableOnly ? 'Only connected inventory is included. Availability is checked again when you book.' : 'Discovery mode includes hotels without booking inventory. Dates and guest count are not applied.'}</p></fieldset>
      <label>Journey<select value={direction} onChange={e => setDirection(e.target.value)}><option value="from-anchor">From this spot to a hotel</option><option value="to-anchor">From a hotel to this spot</option></select></label>
      <fieldset><legend>How will you travel?</legend>{modes.map(mode => <label className="check" key={mode}><input type="checkbox" disabled={mode==='transit'&&!transitEnabled&&!chosen.includes(mode)} checked={chosen.includes(mode)} onChange={e => setChosen(e.target.checked ? [...chosen, mode] : chosen.filter(m => m !== mode))}/><span style={{ color: colors[mode] }}>●</span> {mode==='transit'?'Walking + public transit':mode}</label>)}</fieldset>
      {!transitEnabled && <p className="muted">Public transit is not available on this server yet.</p>}
      {chosen.includes('transit') && <label>Depart at (your device's local time)<input type="datetime-local" required value={departure} onChange={e=>setDeparture(e.target.value)}/></label>}
      <label>Discover hotels within (km)<input type="number" min="1" max="200" required value={radius} onChange={e=>setRadius(e.target.value)}/></label><p className="muted">Ranks all matching candidates inside this radius, up to 480 hotels (60 with transit). Narrow the radius if the search is too broad.</p>
      <label>Travel budget <strong>{budget} min</strong><input type="range" min="1" max="60" step="1" value={budget} onChange={e => setBudget(Number(e.target.value))}/></label>
      <div className="pair"><label>Max route km<input type="number" min="0.1" max="1000" step="0.1" placeholder="Any distance" value={distance} onChange={e => setDistance(e.target.value)}/></label><label>Max room price / night (USD)<input type="number" min="0" step="0.01" required value={price} onChange={e => setPrice(e.target.value)}/></label></div>
      <label className="check"><input type="checkbox" disabled={availableOnly} checked={!availableOnly && includeUnpriced} onChange={e => setIncludeUnpriced(e.target.checked)}/> Include hotels with unknown rates</label>
      <label>Min nightly USD<input type="number" min="0" max={price} value={minPrice} onChange={e=>setMinPrice(e.target.value)}/></label><label>Modes within budget<select value={match} onChange={e => setMatch(e.target.value)}><option value="any">At least one selected mode</option><option value="all">Every selected mode</option></select></label>
      <label>Rank stays by<select value={sort} onChange={e => setSort(e.target.value)}><option value="duration">Multi-modal travel time</option><option value="distance">Multi-modal route distance</option><option value="price">Nightly price (USD)</option><option value="rating">Published rating</option><option value="name">Hotel name</option></select></label>
      <label>Order<select value={sortOrder} onChange={e=>setSortOrder(e.target.value)}><option value="asc">Ascending</option><option value="desc">Descending</option></select></label><label>Minimum published rating<select value={minRating} onChange={e=>setMinRating(Number(e.target.value))}><option value="0">Any, including unrated</option>{[7,8,9].map(n=><option key={n} value={n}>{n}+</option>)}</select></label><fieldset><legend>Required amenities</legend>{['wifi','parking','pool','breakfast','gym','accessible'].map(a=><label className="check" key={a}><input type="checkbox" checked={amenities.includes(a)} onChange={e=>setAmenities(e.target.checked?[...amenities,a]:amenities.filter(v=>v!==a))}/>{a}</label>)}</fieldset>
      <button className="search" disabled={loading}>{loading ? 'Finding your stays…' : 'Find stays →'}</button>
    </form></aside><section className="explore"><div className="map-wrap"><TravelMap hotel={hotel} anchor={anchor} onAnchor={moveAnchor} result={result} visible={visible} selected={selected} onSelect={setSelected}/></div>
      <div className="map-marker-legend"><span>{hotel && <><i className="hotel-key" aria-hidden="true">▥</i> Hotel · fixed location</>}</span><span><i className="anchor-key" aria-hidden="true">⊕</i> Travel anchor · click map to move</span></div><div className="legend"><span>Show contours:</span>{modes.map(mode => <label key={mode}><input type="checkbox" checked={visible.includes(mode)} onChange={e => setVisible(e.target.checked ? [...visible, mode] : visible.filter(m => m !== mode))}/><span style={{ color: colors[mode] }}>{mode}</span></label>)}</div>
      {direction === 'to-anchor' && <p className="notice">Contours show travel from the selected spot. Hotel rankings use the reverse journey to your spot.</p>}
      {chosen.includes('transit') && <p className="notice">Transit estimates combine walking, transfers, and waiting from your departure time. Transit rings are not available. Results depend on the transit schedules loaded by this server.</p>}
      {result && <p className="muted">Checked {result.meta.candidateCount} hotels within {result.meta.radiusKm} km. Routing estimates may be reused for up to 60 seconds; room availability is rechecked.</p>}
      {result?.data.find(row=>row.hotel._id===selected)?.travel.transit?.legs && <section className="notice"><strong>Selected hotel's walking + transit journey</strong><p>{result.data.find(row=>row.hotel._id===selected).travel.transit.legs.map(leg=>`${leg.mode} (${(leg.distanceMeters/1000).toFixed(1)} km)`).join(' → ')}</p><p>Time includes waiting from your requested departure. Route choice is the provider's earliest-arrival itinerary, not a guarantee of the shortest-distance transit route.</p></section>}
      <div aria-live="polite">{error && <p className="error" role="alert">{error}</p>}{loading && <p className="notice">Calculating reachable areas and hotel journeys…</p>}
      <div className="results-title"><h2>{result ? `${result.meta.matchedCount} stays within reach` : 'Find a stay that fits your day'}</h2>{result && <span className="muted">{result.meta.availabilityApplied ? 'Available rooms · ' : 'Discovery only · '}Best eligible mode · {{duration:'travel time',distance:'route distance',price:'nightly price',rating:'published rating',name:'hotel name'}[sort]} · {sortOrder}</span>}</div>
      {result && <div className="filter-grid" aria-label="Sort travel results"><label>Sort results by<select disabled={loading} value={sort} onChange={e=>{setSort(e.target.value);search(e,e.target.value,sortOrder);}}><option value="duration">Multi-modal travel time</option><option value="distance">Multi-modal route distance</option><option value="price">Nightly price (USD)</option><option value="rating">Published rating</option><option value="name">Hotel name</option></select></label><label>Order<select disabled={loading} value={sortOrder} onChange={e=>{setSortOrder(e.target.value);search(e,sort,e.target.value);}}><option value="asc">Ascending (low to high / A–Z)</option><option value="desc">Descending (high to low / Z–A)</option></select></label><p className="muted">Travel sorting compares each hotel's best eligible mode. Descending reverses hotel order, not mode selection. Unknown prices and ratings appear last.</p></div>}
      {!result && !loading && <p className="muted">Your ranked hotels and travel-time contours will appear after a search.</p>}
      {result?.data.length === 0 && <p>No stays match these budgets. Try increasing the time or price limit.</p>}
      {result?.data.map((row, i) => <article className={`hotel ${selected === row.hotel._id ? 'selected' : ''}`} key={row.hotel._id}><span className="rank">{i + 1}</span><div><button type="button" className="text-button" onClick={() => setSelected(row.hotel._id)} aria-label={'Highlight ' + row.hotel.name + ' on map'}><h3>{row.hotel.name ?? 'Hotel'}</h3></button><p>{row.hotel.city} · <HotelPrice hotel={row.hotel}/></p><HotelRating hotel={row.hotel}/>{row.availability && <p>{row.availability.availableRooms} available room(s) · {money(row.availability.totalCents)} for {row.availability.nights} nights<br/>{row.availability.roomName} · {row.availability.rateName}</p>}<div className="estimates">{Object.entries(row.travel).map(([mode, value]) => <span key={mode} style={{ borderColor: colors[mode] }}>{mode}: {value ? `${Math.ceil(value.durationSeconds / 60)} min · ${(value.distanceMeters / 1000).toFixed(1)} km` : 'No route'}</span>)}</div><a className="explore-button travel-book-link" href={hotelLink(row.hotel._id)} onClick={rememberStay}>{row.availability ? 'View hotel & choose a room' : 'View hotel'}</a></div><span className="best">Best by<br/><strong>{row.bestMode}</strong></span></article>)}</div>
    </section></div></section></>;
}
