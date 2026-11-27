import express from 'express';
import path from 'node:path';
import { database, first, type Config } from './db';
import { auth } from './auth';
import { registry } from './registry';
import { coverage } from './coverage';
import { schedule } from './schedule';
import { records } from './records';
import { errors, missing } from './http';

export function createApp(config: Config, pool = database(config)) {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY) app.set('trust proxy', config.TRUST_PROXY);
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin'
    });
    next();
  });
  app.get('/healthz', async (_req, res) => {
    try {
      await first(pool, 'SELECT 1 FROM SESSOES LIMIT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'indisponivel' });
    }
  });
  const security = auth(pool, config);
  const api = express.Router();
  app.use('/api', api);
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '64kb' }));
  api.use('/auth', security.router);
  api.use(security.authenticate);
  api.use(registry(pool, security));
  api.use(coverage(pool, security));
  api.use(schedule(pool, security));
  api.use(records(pool, security));
  api.use(() => missing());
  app.get('/', (_req, res) => res.redirect('/pages/login.html'));
  app.use(express.static(path.resolve(__dirname, '../../Frontend'), { index: false, dotfiles: 'deny' }));
  app.use(errors);
  return { app, pool };
}
