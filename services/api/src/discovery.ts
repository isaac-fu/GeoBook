import { z } from 'zod';

export const amenityPatterns = {
  wifi: /\bwi[ -]?fi\b/i, parking: /\bparking\b/i, pool: /\bpool\b/i,
  breakfast: /\bbreakfast\b/i, gym: /\b(gym|fitness)\b/i, accessible: /\b(wheelchair|accessible)\b/i,
};
export const amenitySchema = z.enum(['wifi','parking','pool','breakfast','gym','accessible']);
export function discoveryConditions(amenities: string[], minRating: number) {
  const filters: any[] = amenities.map(key => ({ amenities: { $regex: amenityPatterns[key as keyof typeof amenityPatterns] } }));
  if (minRating > 0) filters.push({ 'rating.reviewCount': { $gt: 0 }, 'rating.scale': { $gt: 0 }, $expr: {
    $gte: [{ $divide: [{ $multiply: [{ $ifNull: ['$rating.score',0] },10] }, { $cond: [{ $gt: ['$rating.scale',0] },'$rating.scale',1] }] },minRating],
  } });
  return filters;
}
export function matchingFacets(hotels: any[]) {
  return { scope: 'current-matches', total: hotels.length,
    amenities: Object.entries(amenityPatterns).map(([value, pattern]) => ({ value, count: hotels.filter(h => h.amenities?.some((a: string) => pattern.test(a))).length })),
    ratings: [7,8,9].map(value => ({ value, count: hotels.filter(h => h.rating?.reviewCount > 0 && h.rating.scale > 0 && h.rating.score / h.rating.scale * 10 >= value).length })),
  };
}
// Deliberately deterministic: interpretation is reviewed before it changes the search.
export function interpretSearch(text: string) {
  let q = text.trim(); const filters: any = { amenities: [] }; const warnings: string[] = [];
  if (/\b(no|without|not|except)\b/i.test(q)) return { q, filters, recognized:true, warnings: ['Negation is not supported. Set filters manually; the original query was preserved.'] };
  if (/[€£₩]|\b(?:EUR|GBP|KRW|won|euros|pounds)\b/i.test(q)) return {q,filters,recognized:true,warnings:['Only nightly USD budgets are supported. Set the budget manually; the original query was preserved.']};
  q=q.replace(/\b(?:between|from(?=\s*\$))\s*\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:and|to|-)\s*\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:usd|dollars)?\b(?!-)/ig,(_,low,high)=>{filters.minPrice=Number(low);filters.maxPrice=Number(high);return '';});
  q=q.replace(/\b(?:over|above|at least|min(?:imum)?)\s*\$\s*(\d+(?:\.\d{1,2})?)/ig,(_,price)=>{filters.minPrice=Number(price);return '';});
  q=q.replace(/\b(?:sort(?:ed)? by\s+)?(cheapest(?: first)?|lowest price|most expensive(?: first)?|highest price|best rated|highest rated|lowest rated|name a[–-]z|name z[–-]a)\b/ig,(_,phrase)=>{
    const value=phrase.toLowerCase();filters.sort=/rated/.test(value)?'rating':value.startsWith('name')?'name':'price';filters.sortOrder=/cheapest|lowest price|lowest rated|name a/.test(value)?'asc':'desc';return '';
  });
  q = q.replace(/\b(?:under|below|max(?:imum)?)\s*\$?\s*(\d+(?:\.\d{1,2})?)\s*(?:usd|dollars)?\b/ig, (_, price) => { filters.maxPrice=Number(price); return ''; });
  q = q.replace(/\b(?:for\s+)?(\d+)\s*(?:guests?|people|adults?)\b/ig, (_, guests) => { filters.guests=Number(guests); return ''; });
  q = q.replace(/\b(?:for\s+)?(one|two|three|four|five|six)\s*(?:guests?|people|adults?)\b/ig, (_, guests) => { filters.guests=['one','two','three','four','five','six'].indexOf(guests.toLowerCase())+1; return ''; });
  q = q.replace(/\b(?:rated|rating)\s*(\d+(?:\.\d+)?)\s*(?:\+|or above|and above)?/ig, (_, score) => { filters.minRating=Number(score); return ''; });
  q = q.replace(/\b(?:from\s+)?(\d{4}-\d{2}-\d{2})\s+(?:to|through)\s+(\d{4}-\d{2}-\d{2})\b/g, (_, start, end) => { filters.checkIn=start; filters.checkOut=end; return ''; });
  for (const [key, pattern] of Object.entries(amenityPatterns)) if (pattern.test(q)) { filters.amenities.push(key); q=q.replace(pattern,''); }
  q=q.replace(/\b(?:per night|a night|nightly|hotels?|stays?|rooms?|find|show|me|in|with|and|a|the|please)\b/ig,' ').replace(/\s+/g,' ').trim();
  if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice>filters.maxPrice) {delete filters.minPrice;delete filters.maxPrice;warnings.push('The price range is reversed. Set the budget manually.');}
  if (filters.checkIn) {
    const valid=(value:string)=>{const date=new Date(value+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;};
    if(!valid(filters.checkIn)||!valid(filters.checkOut)||filters.checkOut<=filters.checkIn){delete filters.checkIn;delete filters.checkOut;warnings.push('The dates are invalid or reversed. Select check-in and check-out manually.');}
  }
  if (filters.guests !== undefined && (filters.guests < 1 || filters.guests > 30)) { delete filters.guests; warnings.push('Guest count must be between 1 and 30.'); }
  if (filters.minRating > 10) { delete filters.minRating; warnings.push('Ratings use a 0–10 scale.'); }
  const recognized=filters.amenities.length>0 || Object.keys(filters).length>1 || warnings.length>0;
  warnings.push('Review the destination and filters. Relative dates, proximity requests, and other unsupported phrases are not interpreted. Prices are nightly USD.');
  return { q, filters, warnings, recognized };
}
