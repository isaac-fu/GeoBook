export function readStay() {
  try {
    const stay = JSON.parse(sessionStorage.getItem('geobook_stay') || '{}');
    if (!stay || typeof stay !== 'object') return {};
    const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : '';
    return { checkIn: date(stay.checkIn), checkOut: date(stay.checkOut), guests: Number.isInteger(Number(stay.guests)) && Number(stay.guests) >= 1 && Number(stay.guests) <= 30 ? Number(stay.guests) : 2,
      maxPrice: stay.maxPrice !== '' && stay.maxPrice != null && Number.isFinite(Number(stay.maxPrice)) && Number(stay.maxPrice) >= 0 ? Number(stay.maxPrice) : '', fromTravel: stay.fromTravel === true };
  } catch { return {}; }
}
export function saveStay(stay) {
  // Store stay preferences only; temporary Mapbox place data stays in component memory.
  try { sessionStorage.setItem('geobook_stay', JSON.stringify(stay)); } catch { /* Navigation remains usable when storage is disabled. */ }
}
