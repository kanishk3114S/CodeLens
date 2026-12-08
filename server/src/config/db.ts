import mongoose from 'mongoose';
import { env } from './env.js';
import { log } from '../utils/logger.js';

// Reject query objects built from user input ({ $gt: '' } and the like) everywhere.
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);

export async function connectDb(): Promise<void> {
  mongoose.connection.on('disconnected', () => log.warn('MongoDB disconnected', { category: 'database' }));
  mongoose.connection.on('reconnected', () => log.info('MongoDB reconnected', { category: 'database' }));
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
  log.info('MongoDB connected', { category: 'database' });
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}

export function dbReady(): boolean {
  return mongoose.connection.readyState === 1;
}
