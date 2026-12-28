const env = require('../config/env');
const { ACCOUNT_TYPES, AUTH_PROVIDERS } = require('../config/constants');
const Account = require('../user_org_auth/models/Account');

async function seedDemoAccounts({ force = false } = {}) {
  if (env.isProduction) {
    console.warn('[Seed] Refusing to seed demo accounts in production.');
    return { skipped: true };
  }

  if (!force && !env.demo.seedEnabled) {
    return { skipped: true };
  }

  const results = [];

  let demoUser = await Account.findOne({ email: env.demo.userEmail }).select('+passwordHash');
  if (!demoUser) {
    demoUser = new Account({
      accountType: ACCOUNT_TYPES.USER,
      email: env.demo.userEmail,
      fullName: 'Alex Morgan',
      phone: '+1 (555) 204-8821',
      authProviders: [AUTH_PROVIDERS.LOCAL],
      emailVerified: true,
      emailVerifiedAt: new Date(),
      isDemo: true,
    });
    await demoUser.setPassword(env.demo.userPassword);
    await demoUser.save();
    results.push(`Created demo user: ${demoUser.email}`);
  }

  let demoOrg = await Account.findOne({ email: env.demo.orgEmail }).select('+passwordHash');
  if (!demoOrg) {
    demoOrg = new Account({
      accountType: ACCOUNT_TYPES.ORGANIZATION,
      email: env.demo.orgEmail,
      fullName: 'Priya Nair',
      organization: {
        name: 'Apex Academy',
        type: 'University',
        contactPerson: 'Priya Nair',
        slug: 'apex-academy',
      },
      authProviders: [AUTH_PROVIDERS.LOCAL],
      emailVerified: true,
      emailVerifiedAt: new Date(),
      isDemo: true,
    });
    await demoOrg.setPassword(env.demo.orgPassword);
    await demoOrg.save();
    results.push(`Created demo organization: ${demoOrg.email}`);
  }

  if (results.length > 0) {
    results.forEach((line) => console.log(`[Seed] ${line}`));
  }

  return { skipped: false, created: results };
}

module.exports = { seedDemoAccounts };
