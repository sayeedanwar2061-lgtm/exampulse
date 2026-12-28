const mongoose = require('mongoose');
const env = require('./env');

let slowQueryPluginInstalled = false;

function installSlowQueryLogger() {
  if (slowQueryPluginInstalled) return;
  const thresholdMs = Number(process.env.DB_SLOW_QUERY_MS) || (env.isProduction ? 250 : 150);
  if (thresholdMs <= 0) return;

  mongoose.plugin((schema) => {
    const ops = ['find', 'findOne', 'countDocuments', 'updateOne', 'updateMany', 'deleteMany'];
    schema.pre(ops, function startTimer() {
      this._perfStart = process.hrtime.bigint();
    });
    schema.post(ops, function logIfSlow() {
      if (!this._perfStart) return;
      const durMs = Number(process.hrtime.bigint() - this._perfStart) / 1e6;
      if (durMs >= thresholdMs) {
        const col = this.mongooseCollection ? this.mongooseCollection.name : 'unknown';
        console.warn(`[MongoDB] Slow query ${col}.${this.op} took ${durMs.toFixed(1)}ms`);
      }
    });
  });

  slowQueryPluginInstalled = true;
}

async function connectDatabase() {
  mongoose.set('strictQuery', true);
  installSlowQueryLogger();

  mongoose.connection.on('error', (err) => {
    console.error('[MongoDB] Connection error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[MongoDB] Disconnected from database.');
  });

  try {
    const conn = await mongoose.connect(env.db.uri, {
      family: 4,
      maxPoolSize: 15,
      minPoolSize: 2,
      maxIdleTimeMS: 60000,
      serverSelectionTimeoutMS: 12000,
      socketTimeoutMS: 30000,
    });
    console.log(`[MongoDB] Connected -> ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    console.error(`[MongoDB] Failed to connect to ${env.db.uri}`);
    console.error(`[MongoDB] Reason: ${err.message}`);
    console.error('[MongoDB] Tip: Start local mongod OR set a MongoDB Atlas connection string in .env (MONGODB_URI).');
    throw err;
  }
}

async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
    console.log('[MongoDB] Connection closed cleanly.');
  }
}

module.exports = { connectDatabase, disconnectDatabase };
