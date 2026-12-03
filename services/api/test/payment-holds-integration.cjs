// Isolated PostgreSQL schemas and an injected Stripe fake; no real provider calls.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const Stripe = require('stripe');
const { Pool } = require('pg');
const { migrate } = require('../dist/migrate.js');
const { payments } = require('../dist/payments.js');
const { registerBookings, availability } = require('../dist/bookings.js');
const { errors } = require('../dist/http.js');
async function main() {
  assert.ok(process.env.DATABASE_URL, 'Use a development DATABASE_URL');
  const schema = 'geobook_test_' + randomUUID().replaceAll('-', '');
  const root = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema + ',public' });
  let server, created = false;
  try {
    await root.query('CREATE SCHEMA "'+schema+'"'); created=true; await migrate(pool); await migrate(pool);
    process.env.PAYMENT_REQUIRED='true'; process.env.STRIPE_WEBHOOK_SECRET='whsec_holds_test';
    const user = (await pool.query("INSERT INTO users(email,password_hash) VALUES('holds@test.invalid','unused') RETURNING id")).rows[0].id;
    const stranger = (await pool.query("INSERT INTO users(email,password_hash) VALUES('stranger@test.invalid','unused') RETURNING id")).rows[0].id;
    await pool.query("INSERT INTO properties(hotel_id,owner_id,demo) VALUES('demo:holds',$1,true)",[user]);
    const sessions = new Map(), refunds = [], sdk = new Stripe('sk_test_fixture');
    let lostCreate=false, offline=false, refundPending=true, raceExpire=false;
    const provider = { webhooks: sdk.webhooks, checkout: { sessions: {
      list: async () => ({ data:[...sessions.values()], has_more:false }),
      create: async (data, options) => {
        if(sessions.has(options.idempotencyKey)) return sessions.get(options.idempotencyKey);
        assert.ok(data.expires_at >= Date.now()/1000+30*60-2);
        const value={id:'cs_'+randomUUID(),livemode:false,mode:'payment',client_reference_id:data.client_reference_id,currency:'usd',amount_total:data.line_items[0].price_data.unit_amount,status:'open',payment_status:'unpaid',payment_intent:'pi_'+randomUUID(),url:'https://checkout.stripe.com/test'};
        sessions.set(options.idempotencyKey,value); if(lostCreate){lostCreate=false;throw Error('Lost response');} return value;
      },
      retrieve: async id => { if(offline)throw Error('Offline');return [...sessions.values()].find(s=>s.id===id); },
      expire: async id => { if(offline)throw Error('Offline');const s=[...sessions.values()].find(s=>s.id===id); if(raceExpire){raceExpire=false;s.status='complete';s.payment_status='paid';throw Error('Already complete');}s.status='expired';return s; },
    } }, refunds: {
      list: async ({payment_intent})=>({data:refunds.filter(r=>r.payment_intent===payment_intent),has_more:false}),
      create: async (data,opts)=>{const prior=refunds.find(r=>r.key===opts.idempotencyKey);if(prior)return prior;const r={...data,key:opts.idempotencyKey,id:'re_'+randomUUID(),currency:'usd',status:refundPending?'pending':'succeeded'};refunds.push(r);return r;},
    } };
    const payment=payments(pool,provider), app=express();payment.webhook(app);app.use(express.json());
    app.use((req,res,next)=>{res.locals.user={id:req.get('x-user')||user,role:req.get('x-role')||'guest'};next();});
    payment.routes(app);registerBookings(app,pool,{db:()=>({collection:()=>({findOne:async()=>({name:'Hold Test Hotel'})})})},payment);app.use(errors);
    server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
    async function call(path, body={}, headers={}, method='POST'){const r=await fetch(base+'/api'+path,{method,headers:{'content-type':'application/json',...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};}
    const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10), stay={checkIn:day(10),checkOut:day(12),guests:2};
    async function input(){const room=(await pool.query("INSERT INTO rooms(hotel_id,name,capacity,nightly_cents) VALUES('demo:holds','Test room',2,10000) RETURNING id")).rows[0].id;return {...stay,hotelId:'demo:holds',roomId:room,requestKey:randomUUID(),expectedTotalCents:20000,guestName:'Test Guest'};}
    async function reserve(){const data=await input();const r=await call('/bookings',data);assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.data.status,'pending_payment');return {booking:r.body.data,input:data};}
    async function status(id){return (await pool.query('SELECT b.*,p.status AS payment_status,p.needs_review FROM bookings b JOIN sandbox_payments p ON p.booking_id=b.id WHERE b.id=$1',[id])).rows[0];}
    async function recover(){await pool.query('UPDATE sandbox_payments SET next_attempt_at=now()');await payment.reconcileBatch();}
    async function checkout(id){return call('/bookings/'+id+'/checkout');}
    const firstInput=await input();const attempts=await Promise.all(Array.from({length:8},()=>call('/bookings',{...firstInput,requestKey:randomUUID()})));
    assert.equal(attempts.filter(r=>r.status===201).length,1);assert.equal(attempts.filter(r=>r.status===409).length,7);
    const first=attempts.find(r=>r.status===201).body.data;assert.equal(first.status,'pending_payment');
    assert.equal((await availability(pool,'demo:holds',stay)).rooms.length,0);
    assert.equal((await pool.query("SELECT 1 FROM outbox WHERE event_type='booking.created'")).rowCount,0);
    assert.equal((await call('/bookings/'+first.id+'/checkout',{}, {'x-user':stranger})).status,404);
    const checks=await Promise.all(Array.from({length:4},()=>checkout(first.id)));assert.ok(checks.every(r=>[200,503].includes(r.status)));for(const response of checks)if(response.status===503)assert.equal((await checkout(first.id)).status,200);assert.equal(sessions.size,1);
    const session=sessions.get('geobook-checkout-'+first.id);session.status='complete';session.payment_status='paid';await recover();
    assert.equal((await status(first.id)).status,'confirmed',JSON.stringify((await pool.query('SELECT last_error,needs_review,attempts FROM sandbox_payments WHERE booking_id=$1',[first.id])).rows));
    async function webhook(s){const payload=JSON.stringify({id:'evt_'+randomUUID(),type:'checkout.session.completed',livemode:false,data:{object:s}});const r=await fetch(base+'/api/payments/webhook',{method:'POST',headers:{'content-type':'application/json','stripe-signature':sdk.webhooks.generateTestHeaderString({payload,secret:process.env.STRIPE_WEBHOOK_SECRET})},body:payload});return r.status;}
    assert.deepEqual(await Promise.all([webhook(session),webhook(session)]),[200,200]);
    assert.equal((await pool.query("SELECT 1 FROM outbox WHERE event_type='booking.created' AND payload->>'bookingId'=$1",[first.id])).rowCount,1);
    assert.equal((await call('/bookings/'+first.id+'/cancel')).status,202);assert.equal((await status(first.id)).status,'cancel_pending');
    assert.equal((await call('/bookings',{...firstInput,requestKey:randomUUID()})).status,409);
    refunds[0].status='succeeded';await recover();assert.equal((await status(first.id)).status,'cancelled');assert.equal(refunds.length,1);
    const abandoned=await reserve();await pool.query("UPDATE bookings SET hold_expires_at=now()-interval '1 second' WHERE id=$1",[abandoned.booking.id]);await recover();assert.equal((await status(abandoned.booking.id)).status,'expired');
    assert.equal(sessions.size,1,'unopened checkout expires without contacting Stripe');
    const lost=await reserve();lostCreate=true;assert.equal((await checkout(lost.booking.id)).status,500);const lostSession=sessions.get('geobook-checkout-'+lost.booking.id);lostSession.status='complete';lostSession.payment_status='paid';await recover();assert.equal((await status(lost.booking.id)).status,'confirmed');
    const expiring=await reserve();await checkout(expiring.booking.id);await pool.query("UPDATE bookings SET hold_expires_at=now()-interval '1 second' WHERE id=$1",[expiring.booking.id]);await recover();assert.equal((await status(expiring.booking.id)).status,'expired');assert.equal(sessions.get('geobook-checkout-'+expiring.booking.id).status,'expired');
    const racing=await reserve();await checkout(racing.booking.id);await pool.query("UPDATE bookings SET hold_expires_at=now()-interval '1 second' WHERE id=$1",[racing.booking.id]);raceExpire=true;await recover();assert.equal((await status(racing.booking.id)).status,'confirmed');
    const outage=await reserve();await checkout(outage.booking.id);offline=true;await pool.query("UPDATE bookings SET hold_expires_at=now()-interval '1 second' WHERE id=$1",[outage.booking.id]);await pool.query('UPDATE sandbox_payments SET attempts=11 WHERE booking_id=$1',[outage.booking.id]);await recover();assert.equal((await status(outage.booking.id)).status,'pending_payment');assert.equal((await status(outage.booking.id)).needs_review,true);
    assert.equal((await call('/admin/payments',{}, {},'GET')).status,403);
    const queue=await call('/admin/payments',{}, {'x-role':'admin'},'GET');assert.ok(queue.body.data.some(p=>p.id===outage.booking.id&&p.needs_review));
    offline=false;assert.equal((await call('/admin/payments/'+outage.booking.id+'/retry',{}, {'x-role':'admin'})).status,200);assert.equal((await status(outage.booking.id)).status,'expired');
    const pending=await reserve();assert.equal((await call('/bookings/'+pending.booking.id+'/cancel')).status,200);assert.equal((await status(pending.booking.id)).status,'cancelled');
    const late=sessions.get('geobook-checkout-'+expiring.booking.id);late.status='complete';late.payment_status='paid';
    assert.equal(await webhook(late),503,'a pending late-payment refund must remain recoverable');
    const lateQueue=await call('/admin/payments',{}, {'x-role':'admin'},'GET');assert.ok(lateQueue.body.data.some(p=>p.id===expiring.booking.id));
    refunds.at(-1).status='succeeded';await recover();
    assert.equal((await status(expiring.booking.id)).status,'expired','late payment cannot resurrect released inventory');
    assert.equal((await status(expiring.booking.id)).payment_status,'refunded');
    // A committed cancellation must survive process loss before its first provider/local reconciliation.
    const legacy=(await pool.query("INSERT INTO bookings(user_id,hotel_id,room_id,stay,total_cents,demo) VALUES($1,'demo:holds',$2,daterange(CURRENT_DATE+10,CURRENT_DATE+12,'[)'),20000,true) RETURNING id",[user,randomUUID()])).rows[0].id;
    const originalReconcile=payment.reconcile;payment.reconcile=async()=>({pending:true});
    assert.equal((await call('/bookings/'+legacy+'/cancel')).status,202);payment.reconcile=originalReconcile;
    await recover();assert.equal((await status(legacy)).status,'cancelled','worker recovers legacy cancellation without a prior checkout');
    const capped=[];for(let i=0;i<5;i++)capped.push(await reserve());
    assert.equal((await call('/bookings',await input())).status,429,'account cannot hoard more than five holds');
    const replay=await call('/bookings',capped[0].input);assert.equal(replay.status,200);assert.equal(replay.body.data.id,capped[0].booking.id);
    await pool.query("UPDATE bookings SET hold_expires_at=now()-interval '1 second' WHERE status='pending_payment'");
    await pool.query('UPDATE sandbox_payments SET next_attempt_at=now()');
    await Promise.all([payment.reconcileBatch(),payment.reconcileBatch()]);
    for(const hold of capped){assert.equal((await status(hold.booking.id)).status,'expired');assert.equal((await pool.query("SELECT 1 FROM outbox WHERE event_type='booking.expired' AND payload->>'bookingId'=$1",[hold.booking.id])).rowCount,1);}
    const workerOutput=require('node:child_process').execFileSync(process.execPath,[require('node:path').resolve(__dirname,'../dist/payment-reconciler.js'),'--once'],{encoding:'utf8',timeout:15000,env:{...process.env,STRIPE_SECRET_KEY:'',PGOPTIONS:'-c search_path='+schema+',public'}});
    assert.match(workerOutput,/Payment recovery checked: 0/);
    console.log('PASS: 8-way hold race, hold inventory exclusion, concurrent Checkout, missed webhooks, one confirmation event, pending refunds, lost responses, expiry/payment race, outage fail-closed, authorized admin retry, legacy cancellation restart recovery, five-hold cap, concurrent recovery workers, one expiry event, and standalone worker startup.');
  } finally {if(server)await new Promise(resolve=>server.close(resolve));await pool.end();if(created)await root.query('DROP SCHEMA "'+schema+'" CASCADE');await root.end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
