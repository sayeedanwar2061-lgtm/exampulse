/**
 * Seeds the main Super Admin owner account (and optional SUPERADMIN_EMAILS allowlist) from .env.
 * Usage: npm run seed:admin
 */
const crypto = require('crypto');
const env = require('../src/config/env');
const { connectDatabase, disconnectDatabase } = require('../src/config/db');
const SuperAdmin = require('../src/superadmin/models/SuperAdmin');

async function run() {
  const email = env.superadmin.ownerEmail;
  const name = env.superadmin.seedName;
  let password = env.superadmin.seedPassword;

  if (env.isProduction && (!password || password.includes('replace-with-'))) {
    console.error('[seed:admin] Set a strong SUPERADMIN_PASSWORD in .env before running in production.');
    process.exit(1);
  }

  let generated = false;
  if (!password || password.includes('replace-with-')) {
    password = `Admin@${crypto.randomBytes(6).toString('hex')}!`;
    generated = true;
  }

  await connectDatabase();

  let owner = await SuperAdmin.findOne({ email }).select('+passwordHash');
  if (owner) {
    owner.name = owner.name || name;
    owner.role = 'owner';
    owner.status = 'active';
    owner.isActive = true;
    owner.emailVerified = true;
    if (password) await owner.setPassword(password);
    await owner.save();
    console.log(`[seed:admin] Updated main Owner account: ${email}`);
  } else {
    owner = new SuperAdmin({
      name,
      email,
      role: 'owner',
      status: 'active',
      isActive: true,
      emailVerified: true,
    });
    await owner.setPassword(password);
    await owner.save();
    console.log(`[seed:admin] Created main Owner account: ${email}`);
  }

  // Also ensure any extra SUPERADMIN_EMAILS from .env appear in the team table as invited
  for (const extraEmail of env.superadmin.extraEmails) {
    const exists = await SuperAdmin.findOne({ email: extraEmail });
    if (!exists) {
      await SuperAdmin.create({
        email: extraEmail,
        role: 'superadmin',
        status: 'invited',
        isActive: true,
        invitedBy: owner._id,
      });
      console.log(`[seed:admin] Invited extra allowlisted Super Admin: ${extraEmail}`);
    }
  }

  if (generated) {
    console.log(`[seed:admin] Generated dev password (save this!): ${password}`);
  }
  console.log(`[seed:admin] Login URL:    ${env.app.url}/superadmin/login`);
  console.log(`[seed:admin] Register URL: ${env.app.url}/superadmin/register`);

  await disconnectDatabase();
}

run().catch((err) => {
  console.error('[seed:admin] Failed:', err.message);
  process.exit(1);
});
