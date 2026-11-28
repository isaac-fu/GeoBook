import { z } from 'zod';

export const amenityPatterns = {
  wifi: /\b(?:wi[ -]?fi|wireless internet|internet access)\b/i, parking: /\bparking\b/i, pool: /\bpool\b/i,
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
export { interpretSearch } from './natural-language.js';
