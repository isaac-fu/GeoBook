import { Pool } from 'pg';
import { payments } from './payments.js';
async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  const payment = payments(pool);
  let stopping = false, timer: ReturnType<typeof setTimeout> | undefined, wake: (() => void) | undefined;
  const stop = () => { stopping = true; if (timer) clearTimeout(timer); wake?.(); };
  process.on('SIGTERM',stop); process.on('SIGINT',stop);
  try {
    do {
      try { console.log('Payment recovery checked:', await payment.reconcileBatch()); }
      catch {
        console.error('Payment recovery batch failed; check database connectivity and migrations.');
        if (process.argv.includes('--once')) process.exitCode=1;
      }
      if (!stopping && !process.argv.includes('--once')) await new Promise<void>(resolve => { wake=resolve; timer=setTimeout(resolve,15000); });
    } while (!stopping && !process.argv.includes('--once'));
  } finally { await pool.end(); }
}
main().catch(() => { console.error('Payment recovery startup failed'); process.exitCode=1; });
