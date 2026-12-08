import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { api } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { requestContext } from './middleware/requestId.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestContext);
  app.use(helmet());
  // Exactly the frontend's origin, with credentials (the refresh cookie); never a wildcard.
  // CORS headers only for the app's exact origin; any other origin gets none, so its browser blocks the read
  app.use(cors({ origin: (origin, done) => done(null, origin === env.CLIENT_ORIGIN ? origin : false), credentials: true }));
  // the largest body is a test run: code and a reference (64 KB each) plus 12 cases with input and expected output (4 KB each)
  app.use(express.json({ limit: '320kb' }));
  app.use(cookieParser());

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
