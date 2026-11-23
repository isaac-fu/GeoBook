export function hotelSearchFilter(query: string) {
  const normalized = query.replace(/\bRepublic of Korea\b/ig,'South Korea');
  const aliases: Record<string,string> = { '서울':'Seoul','서울특별시':'Seoul','대한민국':'Korea','한국':'Korea',nyc:'New York',sf:'San Francisco',la:'Los Angeles' };
  const terms = normalized.trim().split(/\s+/).filter(Boolean).map(term=>aliases[term.toLowerCase()] || term);
  return { $and: terms.map(term => ({ $or: ['name', 'city', 'province', 'state', 'country', 'countryCode', 'locationName']
    .map(field => ({ [field]: { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } })) })) };
}
