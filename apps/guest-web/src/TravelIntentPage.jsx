import React, { useState } from 'react';
import AnchorSearch from './AnchorSearch.jsx';
import TravelSearch from './TravelSearch.jsx';
import { prepareTravelIntent } from './travel-intent.js';

export default function TravelIntentPage({ request }) {
  const [place,setPlace]=useState(null),[lng,setLng]=useState(''),[lat,setLat]=useState('');
  if(!request)return <section className="panel"><h1>Start a travel search</h1><p>This search is kept only in this tab's memory. <a href="#/">Return home and enter your travel request.</a></p></section>;
  if(place)return <TravelSearch key={place.id} initialSearch={prepareTravelIntent(request,place)} onBack={()=>setPlace(null)}/>;
  return <section className="panel"><a href="#/">← Back to search</a><h1>Choose your travel anchor</h1><p>Within {request.travel.maxMinutes} minutes of <strong>{request.travel.anchorQuery}</strong>. Select a location match to confirm the exact point; no place is chosen automatically.</p><p>Include the city in the location name. If place search does not cover the region, enter coordinates.</p>
    <AnchorSearch initialQuery={request.travel.anchorQuery} onSelect={setPlace}/>
    <details><summary>Use exact coordinates instead</summary><form onSubmit={e=>{e.preventDefault();setPlace({id:'manual',name:request.travel.anchorQuery,coordinates:[Number(lng),Number(lat)],attribution:''});}}><label>Longitude<input type="number" min="-180" max="180" step="any" required value={lng} onChange={e=>setLng(e.target.value)}/></label><label>Latitude<input type="number" min="-90" max="90" step="any" required value={lat} onChange={e=>setLat(e.target.value)}/></label><button>Use this point</button></form></details>
  </section>;
}
