import React, { useEffect, useState } from 'react';
import { api, today } from './client.jsx';

export default function SandboxPayment({ booking, reload }) {
  const [enabled, setEnabled] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (booking.status !== 'pending_payment') return; const timer = setInterval(() => setNow(Date.now()),1000); return () => clearInterval(timer); }, [booking.status]);
  const remaining = booking.hold_expires_at ? Math.max(0, Math.ceil((new Date(booking.hold_expires_at).getTime()-now)/1000)) : null;
  useEffect(() => { api('/payments/config').then(r => setEnabled(r.enabled)).catch(() => {}); }, []);
  async function checkout() {
    setBusy(true); setError('');
    try {
      const result = await api(`/bookings/${booking.id}/checkout`, { method: 'POST' });
      if (result.url) location.assign(result.url); else reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  if (!enabled && !booking.payment_status) return null;
  return <section className="notice"><strong>Sandbox payment</strong><p>No real money is charged. {booking.payment_required ? 'Your reservation is confirmed only after successful test payment.' : 'This is an optional payment test for your existing demo reservation.'}</p>
    {booking.status === 'pending_payment' && <p role="status">{remaining > 0 ? `Room held: ${Math.floor(remaining/60)}m ${remaining%60}s remaining. Opening checkout starts a 35-minute payment window.` : 'The deadline has passed. Recovery is verifying that checkout is closed before releasing the room.'}</p>}
    {booking.status === 'cancel_pending' && <p role="status">Cancellation requested. We are closing checkout or completing your refund. Recovery runs automatically; your room remains reserved until payment is resolved.</p>}
    {booking.payment_needs_review && <p role="alert">Payment needs administrator review. The room remains reserved while the outcome is checked.</p>}
    <p>Status: {booking.payment_status || 'Not started'}</p>
    {enabled && booking.demo && ['confirmed','pending_payment'].includes(booking.status) && booking.check_in > today() && (!booking.payment_status || booking.payment_status === 'pending') && <button disabled={busy || booking.payment_needs_review || (booking.status === 'pending_payment' && remaining === 0)} onClick={checkout}>{busy ? 'Opening…' : 'Open Stripe test checkout'}</button>}
    {booking.payment_status === 'expired' && <p>{booking.status === 'expired' ? 'This room hold expired. Check availability and create a new reservation.' : 'This test checkout is closed.'}</p>}
    <button disabled={busy} onClick={reload}>Refresh payment status</button>
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
