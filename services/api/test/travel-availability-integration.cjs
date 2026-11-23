// PostgreSQL-only test; creates and removes its own random schema. No routing calls.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../dist/migrate.js');
const { travelAvailability } = require('../dist/travel-availability.js');
async function main() {
  assert.ok(process.env.DATABASE_URL, 'Set a development DATABASE_URL');
  const schema = 'geobook_test_' + randomUUID().replaceAll('-', '');
  const root = new Pool({ connectionString: process.env.DATABASE_URL });
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema + ',public' });
  let created = false;
  try {
    await root.query('CREATE SCHEMA "' + schema + '"'); created = true; await migrate(pool);
    const user = (await pool.query("INSERT INTO users(email,password_hash) VALUES('travel@test.invalid','unused') RETURNING id")).rows[0].id;
    for (const id of ['available','unpublished','suspended']) await pool.query('INSERT INTO properties(hotel_id,owner_id,published,suspended) VALUES($1,$2,$3,$4)', [id,user,id !== 'unpublished',id === 'suspended']);
    const rooms = [];
    for (const [name, hotel, capacity, price, active] of [
      ['booked','available',4,5000,true], ['blocked','available',4,7000,true], ['small','available',1,3000,true],
      ['family','available',4,15000,true], ['inactive','available',4,4000,false], ['hidden','unpublished',4,2000,true], ['suspended','suspended',4,2000,true],
    ]) rooms.push((await pool.query('INSERT INTO rooms(hotel_id,name,capacity,nightly_cents,active) VALUES($1,$2,$3,$4,$5) RETURNING *',[hotel,name,capacity,price,active])).rows[0]);
    const day = offset => new Date(Date.now() + offset*86400000).toISOString().slice(0,10);
    const stay = { checkIn: day(10), checkOut: day(12), guests: 3 };
    await pool.query("INSERT INTO bookings(user_id,hotel_id,room_id,stay,total_cents) VALUES($1,'available',$2,daterange($3,$4,'[)'),10000)",[user,rooms[0].id,stay.checkIn,stay.checkOut]);
    await pool.query("INSERT INTO room_blocks(room_id,stay) VALUES($1,daterange($2,$3,'[)'))",[rooms[1].id,stay.checkIn,stay.checkOut]);
    let result = await travelAvailability(pool,stay,0,200);
    assert.deepEqual([...result.keys()], ['available']); assert.equal(result.get('available').roomId,rooms[3].id); assert.equal(result.get('available').availableRooms,1); assert.equal(result.get('available').totalCents,30000);
    assert.equal((await travelAvailability(pool,stay,0,149)).size,0);
    assert.equal((await travelAvailability(pool,stay,0,200,['unpublished'])).size,0);
    // Half-open stays allow a new guest on the previous guest's checkout date.
    result = await travelAvailability(pool,{checkIn:day(12),checkOut:day(14),guests:3},0,200);
    assert.equal(result.get('available').availableRooms,3); assert.equal(result.get('available').nightlyCents,5000);
    await pool.query("UPDATE bookings SET status='cancelled' WHERE room_id=$1",[rooms[0].id]);
    result = await travelAvailability(pool,stay,0,200); assert.equal(result.get('available').availableRooms,2);
    console.log('PASS: real SQL availability excludes overlapping reservations, blocked rooms, insufficient capacity, inactive inventory, unpublished/suspended properties, and over-budget rates; adjacent stays and cancellations release inventory.');
  } finally { await pool.end(); if(created) await root.query('DROP SCHEMA "'+schema+'" CASCADE'); await root.end(); }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
