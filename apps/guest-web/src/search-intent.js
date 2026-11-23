export function needsInterpretationReview(value, original) {
  if (!value || typeof value.q !== 'string' || !value.filters || !Array.isArray(value.filters.amenities)) {
    throw new Error('Search interpretation is unavailable. Update the API and try again.');
  }
  // Older API builds returned parsed filters without the recognized flag.
  return value.recognized === true || value.filters.amenities.length > 0 ||
    Object.keys(value.filters).some(key => key !== 'amenities') ||
    (value.recognized === undefined && value.q !== original.trim());
}

export function reviewedSearch(value, filters) {
  needsInterpretationReview(value, value.q);
  return { query: value.q.trim(), criteria: { ...filters, ...value.filters } };
}

export function searchParams(query, criteria, page = 1) {
  const params = new URLSearchParams({ q: query, page: String(page), guests: String(criteria.guests), sort: criteria.sort, sortOrder: criteria.sortOrder });
  params.set('amenities', criteria.amenities.join(','));
  params.set('minRating', String(criteria.minRating)); params.set('facets','true');
  for (const key of ['checkIn','checkOut','minPrice','maxPrice']) {
    if (criteria[key] !== '' && criteria[key] !== undefined && criteria[key] !== null) params.set(key,String(criteria[key]));
  }
  return params;
}
