export function travelRings(minutes) {
  return [...new Set([Math.max(1,Math.round(minutes/3)),Math.max(1,Math.round(minutes*2/3)),Number(minutes)])];
}
export function prepareTravelIntent(request, place) {
  if(!place || !Array.isArray(place.coordinates) || place.coordinates.length!==2 || !place.coordinates.every(Number.isFinite) || Math.abs(place.coordinates[0])>180 || Math.abs(place.coordinates[1])>90)throw new Error('Select a valid anchor location.');
  return {...request.filters,...request.travel,anchor:place.coordinates,anchorLabel:place.name,anchorAttribution:place.attribution || ''};
}
export function hasPriceBudget(criteria) {
  return !!criteria && ['minPrice','maxPrice'].some(key=>criteria[key]!=='' && criteria[key]!==undefined && criteria[key]!==null);
}
