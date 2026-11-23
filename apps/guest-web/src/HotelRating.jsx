import React from 'react';

export default function HotelRating({ hotel }) {
  const r=hotel.rating;
  if (!r || !Number.isFinite(r.score) || !Number.isFinite(r.scale) || r.scale<=0 || r.score<0 || r.score>r.scale || !Number.isInteger(r.reviewCount) || r.reviewCount<=0) return <p className="muted">Not yet rated</p>;
  const score=(r.score/r.scale*10).toFixed(1);
  return <div className="hotel-rating"><strong className="pill" aria-label={`Rated ${score} out of 10`}>{score}/10</strong><span>{r.reviewCount.toLocaleString()} {r.reviewCount===1?'review':'reviews'}{r.provider ? ` · ${r.provider}` : ''}</span></div>;
}
