/**
 * Manual CLI script to seed development demo accounts.
 * Usage: npm run seed:demo
 */
const env = require('../src/config/env');
const { connectDatabase, disconnectDatabase } = require('../src/config/db');
const { seedDemoAccounts } = require('../src/services/seed.service');

async function run() {
  if (env.isProduction) {
    console.error('[seed:demo] Aborted: demo accounts must never be seeded in production.');
    process.exit(1);
  }
  await connectDatabase();
  const result = await seedDemoAccounts({ force: true });
  if (result.created && result.created.length === 0) {
    console.log('[seed:demo] Demo accounts already exist.');
  }
  await disconnectDatabase();
}

run().catch((err) => {
  console.error('[seed:demo] Failed:', err.message);
  process.exit(1);
});
