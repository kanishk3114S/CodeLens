import mongoose from 'mongoose';
import { env } from './env.js';

// Reject query objects built from user input ({ $gt: '' } and the like) everywhere.
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);

export async function connectDb(): Promise<void> {
  mongoose.connection.on('disconnected', () => console.warn('MongoDB: disconnected'));
  mongoose.connection.on('reconnected', () => console.info('MongoDB: reconnected'));
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
  console.info('MongoDB: connected');
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}

export function dbReady(): boolean {
  return mongoose.connection.readyState === 1;
}
