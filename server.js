const http = require('http');
const os = require('os');
const env = require('./src/config/env');
const { connectDatabase, disconnectDatabase } = require('./src/config/db');
const { seedDemoAccounts } = require('./src/services/seed.service');
const app = require('./src/app');

let server;

async function start() {
  try {
    await connectDatabase();

    if (env.demo.seedEnabled) {
      await seedDemoAccounts();
    }

    server = http.createServer(app);
    server.listen(env.app.port, '0.0.0.0', () => {
      const nets = os.networkInterfaces();
      const lanIps = [];
      Object.values(nets).forEach((ifaces) => {
        (ifaces || []).forEach((iface) => {
          if (iface.family === 'IPv4' && !iface.internal) lanIps.push(iface.address);
        });
      });
      console.log('');
      console.log(`  ${env.app.name} Auth Portal running`);
      console.log(`  Mode:        ${env.nodeEnv.toUpperCase()}`);
      console.log(`  URL:         ${env.app.url}`);
      if (lanIps.length > 0) {
        console.log(`  Network:     http://${lanIps[0]}:${env.app.port}`);
      }
      console.log(`  Mail Mode:   ${env.mail.mode}${env.mail.mode === 'console' ? ' (OTPs printed to console)' : ''}`);
      console.log(`  Google Auth: ${env.google.configured ? 'configured (OAuth 2.0)' : env.flags.devGoogleMock ? 'dev mock enabled' : 'not configured'}`);
      console.log(`  Demo Login:  ${env.demo.enabled ? 'ENABLED (development only)' : 'disabled'}`);
      console.log('');
    });
  } catch (err) {
    console.error('[Startup] Unable to start server:', err.message);
    process.exit(1);
  }
}

async function shutdown(signal) {
  console.log(`\n[Shutdown] Received ${signal}. Closing gracefully...`);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDatabase();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => {
  console.error('[UnhandledRejection]', err);
});

start();
