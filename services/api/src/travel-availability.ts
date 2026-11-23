import type { Pool } from 'pg';
import { nights, validStay } from './bookings.js';
import { roomRates } from './room-rates.js';

export type TravelStay = { checkIn: string; checkOut: string; guests: number };
export type TravelOffer = { roomId: string; roomName: string; ratePlanId: string; rateName: string; nightlyCents: number; totalCents: number; currency: string; availableRooms: number; nights: number };
export async function travelAvailability(pool: Pool, stay: TravelStay, minPrice: number, maxPrice: number, hotelIds?: string[]) {
  validStay(stay);
  if (hotelIds && !hotelIds.length) return new Map<string, TravelOffer>();
  const result = await pool.query(`SELECT r.* FROM rooms r JOIN properties p ON p.hotel_id=r.hotel_id
    WHERE r.active AND p.published AND NOT p.suspended AND r.capacity >= $3
    AND ($4::text[] IS NULL OR r.hotel_id=ANY($4::text[]))
    AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.room_id=r.id::text AND b.status IN ('confirmed','pending_payment','cancel_pending') AND b.stay && daterange($1,$2,'[)'))
    AND NOT EXISTS(SELECT 1 FROM room_blocks k WHERE k.room_id=r.id AND k.stay && daterange($1,$2,'[)'))
    ORDER BY r.hotel_id,r.id`, [stay.checkIn, stay.checkOut, stay.guests, hotelIds ?? null]);
  const offers = new Map<string, TravelOffer>();
  for (const room of result.rows) {
    if (room.currency !== 'USD') continue;
    const rate = roomRates(room, nights(stay)).filter(r => r.nightlyCents >= Math.ceil(minPrice * 100 - 1e-7) && r.nightlyCents <= Math.floor(maxPrice * 100 + 1e-7))
      .sort((a, b) => a.nightlyCents - b.nightlyCents || a.id.localeCompare(b.id))[0];
    if (!rate) continue;
    const previous = offers.get(room.hotel_id), availableRooms = (previous?.availableRooms ?? 0) + 1;
    if (!previous || rate.nightlyCents < previous.nightlyCents) offers.set(room.hotel_id, {
      roomId: room.id, roomName: room.name, ratePlanId: rate.id, rateName: rate.name, nightlyCents: rate.nightlyCents,
      totalCents: rate.totalCents, currency: room.currency, nights: nights(stay), availableRooms,
    });
    else previous.availableRooms = availableRooms;
  }
  return offers;
}
