import express, { type Express } from 'express';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import Stripe from 'stripe';
import { z } from 'zod';
import { HttpError, route, user } from './http.js';
import { emit } from './bookings.js';

export function sandboxStripe(key = process.env.STRIPE_SECRET_KEY): Stripe | undefined {
  if (!key) return undefined;
  if (!key.startsWith('sk_test_')) throw new Error('Only Stripe sandbox/test secret keys are supported.');
  if (!process.env.STRIPE_WEBHOOK_SECRET) throw new Error('STRIPE_WEBHOOK_SECRET is required for sandbox checkout.');
  return new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
}
export function validateSession(session: Stripe.Checkout.Session, booking: any) {
  if (session.livemode !== false || session.mode !== 'payment' || session.client_reference_id !== booking.id ||
      session.amount_total !== booking.total_cents || session.currency !== booking.currency.toLowerCase()) {
    throw new HttpError(409, 'Sandbox payment does not match this reservation.');
  }
}
export function refundBalance(refunds: Stripe.Refund[], intent: string, booking: any) {
  let refunded = 0;
  for (const refund of refunds) {
    const paymentIntent = typeof refund.payment_intent === 'string' ? refund.payment_intent : refund.payment_intent?.id;
    if (paymentIntent !== intent || refund.currency !== booking.currency.toLowerCase() ||
        !Number.isSafeInteger(refund.amount) || refund.amount <= 0) throw new HttpError(409, 'Refund details do not match this reservation.');
    if (refund.status === 'succeeded') refunded += refund.amount;
    else if (refund.status !== 'failed' && refund.status !== 'canceled') throw new HttpError(503, 'Sandbox refund is still pending. Retry cancellation later.');
  }
  if (refunded > booking.total_cents) throw new HttpError(409, 'Refund total exceeds the reservation total.');
  if (refunded < booking.total_cents && refunds.filter(r => ['failed','canceled'].includes(r.status || '') && r.metadata?.bookingId === booking.id).length >= 3) throw new HttpError(503, 'Repeated refund failures require operator reconciliation.');
  return booking.total_cents - refunded;
}
export function checkoutUrl(value: string | null) {
  if (!value) throw new HttpError(503, 'Checkout URL is unavailable.');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com' || url.port || url.username || url.password) {
    throw new HttpError(503, 'Unexpected checkout destination.');
  }
  return url.toString();
}
export function payments(pool: Pool, stripe: Stripe | undefined = sandboxStripe()) {
  const required = !!stripe && process.env.PAYMENT_REQUIRED !== 'false';
  const base = new URL(process.env.PUBLIC_APP_URL || 'http://localhost:8080/');
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password) throw new Error('Invalid PUBLIC_APP_URL');
  base.hash = '/bookings'; base.search = '';
  async function limit(key: string) {
    const result = await pool.query(`INSERT INTO payment_rate_limits(key,count,expires_at) VALUES($1,1,now()+interval '1 minute')
      ON CONFLICT(key) DO UPDATE SET count=CASE WHEN payment_rate_limits.expires_at<=now() THEN 1 ELSE payment_rate_limits.count+1 END,
      expires_at=CASE WHEN payment_rate_limits.expires_at<=now() THEN now()+interval '1 minute' ELSE payment_rate_limits.expires_at END RETURNING count`, [key]);
    if (result.rows[0].count > 30) throw new HttpError(429, 'Too many payment requests. Try again in a minute.');
  }
  async function begin(client: PoolClient) {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='2s'");
    for (let slot=0; slot<3; slot++) {
      if ((await client.query('SELECT pg_try_advisory_xact_lock(70931,$1) AS ok', [slot])).rows[0].ok) return;
    }
    throw new HttpError(503, 'Payment processing is busy. Please retry.');
  }
  function provider() { if (!stripe) throw new HttpError(503, 'Sandbox checkout is not configured.'); return stripe; }
  async function session(client: PoolClient, booking: any, payment: any) {
    const api = provider();
    if (payment.session_id) return api.checkout.sessions.retrieve(payment.session_id);
    // Never reuse a creation key beyond Stripe's guaranteed idempotency retention window.
    if (Date.now() - new Date(payment.created_at).getTime() > 23 * 3600000) {
      let cursor: string | undefined;
      const matches: Stripe.Checkout.Session[] = [];
      for (let page=0; ; page++) {
        if (page===10) throw new HttpError(503, 'Checkout history requires operator reconciliation.');
        const batch = await api.checkout.sessions.list({ limit:100, starting_after:cursor, created:{gte:Math.floor(new Date(payment.created_at).getTime()/1000)-60} });
        matches.push(...batch.data.filter(item => item.client_reference_id === booking.id));
        if (!batch.has_more) break;
        const next=batch.data.at(-1)?.id;
        if (!next || next===cursor) throw new HttpError(503, 'Checkout history requires operator reconciliation.');
        cursor=next;
      }
      if (matches.length !== 1) throw new HttpError(503, 'This checkout needs operator reconciliation before it can continue.');
      validateSession(matches[0],booking);
      await client.query('UPDATE sandbox_payments SET session_id=$1 WHERE booking_id=$2',[matches[0].id,booking.id]);
      return matches[0];
    }
    const result = await api.checkout.sessions.create({ mode: 'payment', allowed_payment_method_types: ['card'],
      adaptive_pricing: { enabled: false },
      ...(payment.session_expires_at ? { expires_at: Number(payment.session_expires_at) } : {}),
      client_reference_id: booking.id, success_url: payment.return_url || base.toString(), cancel_url: payment.return_url || base.toString(),
      line_items: [{ quantity: 1, price_data: { currency: booking.currency.toLowerCase(), unit_amount: booking.total_cents,
        product_data: { name: 'GeoBook demo reservation — sandbox payment' } } }],
    }, { idempotencyKey: `geobook-checkout-${booking.id}` });
    validateSession(result, booking);
    await client.query('UPDATE sandbox_payments SET session_id=$1 WHERE booking_id=$2', [result.id, booking.id]);
    return result;
  }
  async function sync(client: PoolClient, booking: any, current: Stripe.Checkout.Session, cancel: boolean) {
    validateSession(current, booking);
    const recorded = await client.query('SELECT status FROM sandbox_payments WHERE booking_id=$1', [booking.id]);
    if (recorded.rows[0]?.status === 'refunded') return 'refunded';
    if (cancel && current.status === 'open') {
      try { current = await provider().checkout.sessions.expire(current.id); }
      catch { current = await provider().checkout.sessions.retrieve(current.id); }
      validateSession(current, booking);
      if (current.status === 'open') throw new HttpError(503, 'Could not close sandbox checkout. Please retry cancellation.');
    }
    let status = current.payment_status === 'paid' ? 'paid' : current.status === 'expired' ? 'expired' : 'pending';
    if (status === 'paid') {
      const intent = typeof current.payment_intent === 'string' ? current.payment_intent : current.payment_intent?.id;
      if (!intent) throw new HttpError(503, 'Sandbox refund is awaiting payment details.');
      await client.query('UPDATE sandbox_payments SET payment_intent_id=$1 WHERE booking_id=$2',[intent,booking.id]);
      const existing: Stripe.Refund[] = [];
      let cursor: string | undefined;
      for (let page = 0; ; page++) {
        if (page === 10) throw new HttpError(503, 'Refund history requires operator reconciliation.');
        const batch = await provider().refunds.list({ payment_intent: intent, limit: 100, ...(cursor ? { starting_after: cursor } : {}) });
        existing.push(...batch.data);
        if (!batch.has_more) break;
        const next = batch.data.at(-1)?.id;
        if (!next || next === cursor) throw new HttpError(503, 'Refund history is incomplete.');
        cursor = next;
      }
      const remaining = refundBalance(existing, intent, booking);
      if (remaining > 0 && cancel) {
        // Metadata alone is not proof of a full refund; account for manual/partial refunds too.
        const generation = createHash('sha256').update(existing.map(r=>r.id).sort().join(',')).digest('hex').slice(0,32);
        const refund = await provider().refunds.create({ payment_intent: intent, amount: remaining, metadata: { bookingId: booking.id } }, { idempotencyKey: `geobook-refund-${booking.id}-${generation}` });
        if (refundBalance([refund], intent, { ...booking, total_cents: remaining }) !== 0) throw new HttpError(503, 'Sandbox refund is not complete. Recovery will retry.');
      }
      if (remaining===0 || cancel) status = 'refunded';
    } else if (cancel && current.status === 'complete' && status === 'pending') {
      throw new HttpError(503, 'Sandbox payment is still processing. Retry cancellation later.');
    }
    // A late event must never undo a completed refund.
    await client.query("UPDATE sandbox_payments SET status=$1 WHERE booking_id=$2 AND status<>'refunded'", [status, booking.id]);
    return status;
  }
  async function finish(client: PoolClient, booking: any, status: 'confirmed'|'cancelled'|'expired') {
    if (booking.status === status) return;
    // Terminal reservations never resurrect. A late successful payment is refunded instead.
    if (['cancelled','expired'].includes(booking.status)) return;
    await client.query("UPDATE bookings SET status=$1,cancelled_at=CASE WHEN $1='cancelled' THEN now() ELSE cancelled_at END WHERE id=$2", [status, booking.id]);
    await emit(client, status === 'confirmed' ? 'booking.created' : status === 'expired' ? 'booking.expired' : 'booking.cancelled', booking);
    booking.status = status;
  }
  async function settle(client: PoolClient, booking: any, current: Stripe.Checkout.Session) {
    validateSession(current, booking);
    const cancelling = !!booking.cancel_requested_at || ['cancel_pending','cancelled','expired'].includes(booking.status);
    const overdue = booking.status === 'pending_payment' && new Date(booking.hold_expires_at).getTime() <= Date.now();
    if (overdue && !cancelling && current.status === 'open') {
      try { current = await provider().checkout.sessions.expire(current.id); }
      catch { current = await provider().checkout.sessions.retrieve(current.id); }
      validateSession(current, booking);
      if (current.status === 'open') throw new HttpError(503, 'Checkout could not be closed. Recovery will retry.');
    }
    const status = await sync(client, booking, current, cancelling);
    if (overdue && status === 'pending' && Date.now() - new Date(booking.hold_expires_at).getTime() > 30*60000) throw new HttpError(503, 'Payment remains unresolved; operator reconciliation is required.');
    if (cancelling && ['expired','refunded'].includes(status)) await finish(client, booking, 'cancelled');
    else if (booking.status === 'pending_payment' && status === 'refunded') await finish(client, booking, 'cancelled');
    else if (booking.status === 'pending_payment' && status === 'paid') await finish(client, booking, 'confirmed');
    else if (booking.status === 'pending_payment' && status === 'expired') await finish(client, booking, 'expired');
    await client.query("UPDATE sandbox_payments SET checked_at=now(),attempts=0,last_error=NULL,needs_review=false,recovery_requested=false,next_attempt_at=now()+interval '60 seconds' WHERE booking_id=$1", [booking.id]);
    return status;
  }
  async function reconcile(id: string, background = false) {
    const client = await pool.connect();
    try {
      await begin(client);
      const result = await client.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE SKIP LOCKED', [id]);
      if (!result.rowCount) { await client.query('COMMIT'); return { skipped: true }; }
      const booking = result.rows[0], payment = (await client.query('SELECT *,next_attempt_at>now() AS deferred FROM sandbox_payments WHERE booking_id=$1', [id])).rows[0];
      // Use the same database clock as batch selection, including across hosts.
      if (background && payment && (payment.needs_review || payment.deferred)) { await client.query('COMMIT'); return { skipped: true }; }
      if (!payment || (!payment.session_started_at && !payment.session_id)) {
        if (booking.cancel_requested_at) await finish(client, booking, 'cancelled');
        else if (booking.status === 'pending_payment' && new Date(booking.hold_expires_at).getTime() <= Date.now()) await finish(client, booking, 'expired');
        if (payment) await client.query("UPDATE sandbox_payments SET status=CASE WHEN $2 IN ('cancelled','expired') THEN 'expired' ELSE status END,checked_at=now(),next_attempt_at=now()+interval '30 seconds' WHERE booking_id=$1", [id, booking.status]);
      } else await settle(client, booking, await session(client, booking, payment));
      await client.query('COMMIT'); return { status: booking.status };
    } catch (error) {
      await client.query('ROLLBACK');
      if (error instanceof HttpError && error.message.startsWith('Payment processing is busy')) return { skipped:true };
      const message = error instanceof HttpError ? error.message : 'Payment provider request failed; recovery will retry.';
      const waiting = /pending|still processing|not complete/i.test(message);
      const permanent = error instanceof HttpError && (error.status === 409 || /reconciliation/i.test(message));
      await client.query(`UPDATE sandbox_payments p SET attempts=attempts+1,last_error=$2,checked_at=now(),
        needs_review=$3 OR (NOT $4 AND attempts>=11),
        next_attempt_at=now()+make_interval(secs=>CASE WHEN $4 THEN 60 ELSE least(900,30*power(2,least(attempts,5)))::int END)
        WHERE booking_id=$1 AND EXISTS(SELECT 1 FROM bookings b WHERE b.id=p.booking_id AND
          (b.status IN ('pending_payment','cancel_pending') OR p.status IN ('pending','paid') OR p.recovery_requested))`, [id,message,permanent,waiting]);
      return { pending: true };
    } finally { client.release(); }
  }
  async function reconcileBatch() {
    const due = await pool.query(`SELECT p.booking_id FROM sandbox_payments p JOIN bookings b ON b.id=p.booking_id
      WHERE NOT p.needs_review AND p.next_attempt_at<=now() AND
      (b.status IN ('pending_payment','cancel_pending') OR p.status IN ('pending','paid') OR p.recovery_requested) ORDER BY p.next_attempt_at LIMIT 25`);
    for (const row of due.rows) await reconcile(row.booking_id, true);
    await pool.query("DELETE FROM payment_rate_limits WHERE expires_at<now()-interval '1 hour'");
    return due.rowCount;
  }
  function webhook(app: Express) {
    let active=0;
    app.use(['/api/payments/webhook','/api/bookings/:id/checkout','/api/bookings/:id/cancel','/api/admin/payments/:id/retry'], (_req,res,next) => {
      if (active>=8) { res.status(503).json({error:'Payment processing is busy. Please retry.'}); return; }
      active++;
      let released=false;
      const release=()=>{if(!released){released=true;active--;}};
      res.once('finish',release);res.once('close',release);next();
    });
    app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '256kb' }), route(async (req, res) => {
      const api = provider();
      let event: Stripe.Event;
      try { event = api.webhooks.constructEvent(req.body, req.get('stripe-signature') || '', process.env.STRIPE_WEBHOOK_SECRET || ''); }
      catch { throw new HttpError(400, 'Invalid payment webhook.'); }
      if (event.livemode !== false || event.account) throw new HttpError(400, 'Only direct-account sandbox events are supported.');
      if (['refund.created','refund.updated','refund.failed','charge.refunded'].includes(event.type)) {
        const object=event.data.object as Stripe.Refund | Stripe.Charge;
        const intent=typeof object.payment_intent==='string' ? object.payment_intent : object.payment_intent?.id;
        // Events only schedule authoritative reconciliation; they never assert refund success.
        if (intent) await pool.query('UPDATE sandbox_payments SET recovery_requested=true,next_attempt_at=now() WHERE payment_intent_id=$1',[intent]);
        res.json({received:true});return;
      }
      if (!['checkout.session.completed', 'checkout.session.expired', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'].includes(event.type)) { res.json({ received: true }); return; }
      if (!event.id || typeof event.id !== 'string') throw new HttpError(400, 'Missing event identifier.');
      const incoming = event.data.object as Stripe.Checkout.Session;
      const client = await pool.connect();
      try {
        await begin(client);
        const receipt = await client.query('INSERT INTO payment_webhook_receipts(event_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING event_id', [event.id]);
        if (!receipt.rowCount) { await client.query('COMMIT'); res.json({ received: true }); return; }
        let result = await client.query('SELECT b.* FROM bookings b JOIN sandbox_payments p ON p.booking_id=b.id WHERE p.session_id=$1 FOR UPDATE OF b', [incoming.id]);
        if (!result.rowCount) {
          const reference = z.uuid().safeParse(incoming.client_reference_id);
          if (reference.success) {
            result = await client.query('SELECT b.* FROM bookings b JOIN sandbox_payments p ON p.booking_id=b.id WHERE b.id=$1 AND p.session_id IS NULL AND p.session_started_at IS NOT NULL FOR UPDATE OF b', [reference.data]);
          }
          if (!result.rowCount) { await client.query('COMMIT'); res.json({ received: true }); return; }
          const payment = (await client.query('SELECT * FROM sandbox_payments WHERE booking_id=$1', [result.rows[0].id])).rows[0];
          const recovered = await session(client, result.rows[0], payment);
          if (recovered.id !== incoming.id) throw new HttpError(409, 'Checkout does not match the recorded payment intent.');
        }
        // Retrieve authoritative state so duplicate or reordered events are harmless.
        const current = await provider().checkout.sessions.retrieve(incoming.id);
        await settle(client, result.rows[0], current);
        await client.query('COMMIT'); res.json({ received: true });
      } catch (e) {
        await client.query('ROLLBACK');
        await client.query('UPDATE sandbox_payments SET recovery_requested=true,next_attempt_at=now() WHERE session_id=$1', [incoming.id]);
        throw e;
      } finally { client.release(); }
    }));
  }
  function routes(app: Express) {
    app.get('/api/payments/config', (_req, res) => { res.json({ enabled: !!stripe, sandbox: true, required, initialHoldMinutes: 15, checkoutMinutes: 35 }); });
    app.get('/api/admin/payments', route(async (_req, res) => {
      user(res, ['admin']);
      res.json({ data: (await pool.query(`SELECT b.id,b.hotel_name,b.status,b.hold_expires_at,b.cancel_requested_at,p.status AS payment_status,
        p.attempts,p.last_error,p.needs_review,p.checked_at,p.next_attempt_at FROM bookings b JOIN sandbox_payments p ON p.booking_id=b.id
        WHERE b.status IN ('pending_payment','cancel_pending') OR p.needs_review OR p.recovery_requested ORDER BY p.needs_review DESC,p.next_attempt_at LIMIT 200`)).rows });
    }));
    app.post('/api/admin/payments/:id/retry', route(async (req, res) => {
      const admin=user(res, ['admin']); const id = z.uuid().parse(req.params.id);
      await limit('user:'+admin.id); await limit('ip:'+req.ip);
      const updated = await pool.query('UPDATE sandbox_payments SET needs_review=false,attempts=0,recovery_requested=true,next_attempt_at=now() WHERE booking_id=$1 RETURNING booking_id', [id]);
      if (!updated.rowCount) throw new HttpError(404, 'Payment not found.');
      res.json(await reconcile(id));
    }));
    app.post('/api/bookings/:id/checkout', route(async (req, res) => {
      const currentUser = user(res), id = z.uuid().parse(req.params.id); provider();
      await limit('user:'+currentUser.id); await limit('ip:'+req.ip);
      const client = await pool.connect();
      try {
        // Persist intent before contacting Stripe, including when an API response is lost.
        await begin(client);
        const owned = await client.query("SELECT * FROM bookings WHERE id=$1 AND user_id=$2 AND demo AND status IN ('confirmed','pending_payment') AND lower(stay)>CURRENT_DATE FOR UPDATE", [id, currentUser.id]);
        if (!owned.rowCount) throw new HttpError(404, 'Eligible demo reservation not found.');
        if (owned.rows[0].total_cents > 99999999) throw new HttpError(400, 'Reservation exceeds the sandbox checkout limit.');
        await client.query('INSERT INTO sandbox_payments(booking_id) VALUES($1) ON CONFLICT DO NOTHING', [id]);
        const intent = (await client.query('SELECT * FROM sandbox_payments WHERE booking_id=$1', [id])).rows[0];
        if (owned.rows[0].status === 'pending_payment' && !intent.session_started_at && new Date(owned.rows[0].hold_expires_at).getTime() <= Date.now()) {
          await finish(client, owned.rows[0], 'expired');
          await client.query("UPDATE sandbox_payments SET status='expired' WHERE booking_id=$1", [id]);
          await client.query('COMMIT'); throw new HttpError(409, 'Room hold expired. Please check availability again.');
        }
        if (!intent.session_started_at) {
          await client.query('UPDATE sandbox_payments SET return_url=$2 WHERE booking_id=$1',[id,base.toString()]);
          await client.query("UPDATE sandbox_payments SET session_started_at=now(),session_expires_at=CASE WHEN $2 THEN floor(extract(epoch from now()+interval '35 minutes'))::bigint ELSE NULL END WHERE booking_id=$1", [id,owned.rows[0].payment_required]);
          if (owned.rows[0].payment_required) await client.query('UPDATE bookings SET hold_expires_at=to_timestamp(p.session_expires_at) FROM sandbox_payments p WHERE bookings.id=$1 AND p.booking_id=bookings.id', [id]);
        }
        await client.query('COMMIT');
        await begin(client);
        const booking = (await client.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [id])).rows[0];
        if (!['confirmed','pending_payment'].includes(booking.status)) throw new HttpError(409, 'Reservation is no longer payable.');
        const payment = (await client.query('SELECT * FROM sandbox_payments WHERE booking_id=$1', [id])).rows[0];
        const checkout = await session(client, booking, payment);
        const status = await settle(client, booking, checkout);
        await client.query('COMMIT');
        res.json({ status, url: status === 'pending' && checkout.status === 'open' ? checkoutUrl(checkout.url) : null });
      } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    }));
  }
  return { webhook, routes, required, reconcile, reconcileBatch, limit };
}
export type Payments = ReturnType<typeof payments>;
