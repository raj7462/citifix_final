import mongoose from 'mongoose';
import { env, validateEnv } from './config/env.js';
import { createApp } from './app.js';
import { connectDB } from './config/db.js';
import { startEscalationScheduler } from './utils/escalationJob.js';

const boot = async () => {
  validateEnv();
  await connectDB();
  const server = createApp().listen(env.port, '0.0.0.0', () => {
    console.log(`[City Fix API] Running in ${env.nodeEnv} mode on port ${env.port}`);
  });
  const timer = startEscalationScheduler();

  const stop = () => {
    clearInterval(timer);
    server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
};

boot().catch((err) => {
  console.error(`[City Fix API] Failed to start: ${err.message}`);
  process.exit(1);
});
