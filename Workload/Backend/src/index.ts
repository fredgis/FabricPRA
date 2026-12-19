import './environment';
import express from 'express';
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import onelakeRoutes from './routes/onelake.routes';
import jobRoutes from './routes/job.routes';
import scheduleRoutes from './routes/schedule.routes';
import callbackRoutes from './routes/callback.routes';
import executionRoutes from './routes/execution.routes';
import dashboardRoutes from './routes/dashboard.routes';
import notebookRoutes from './routes/notebook.routes';
import { logger } from './services/logger';
import { SyncService } from './services/sync.service';
import type { OperationFailure } from './types';

const app = express();
const PORT = process.env.PORT || 5000;

const origins = ['http://127.0.0.1:60006', 'http://localhost:60006'];
app.use(cors({ origin: origins }));
const writers = new Map<string, { since: number; count: number }>();
app.use((req, res, next) => {
  const reference = randomUUID();
  res.set('x-ms-client-request-id', reference);
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode < 400) return json(body);
    const failure: OperationFailure = {
      status: res.statusCode,
      reference,
      code: body?.code ?? `http_${res.statusCode}`,
      error: typeof body?.error === 'string' ? body.error : 'The operation could not be completed.',
    };
    return json(failure);
  };
  const action = `${req.method} ${req.path.split('/').slice(0, 3).join('/')}`;
  res.once('finish', () =>
    logger.info('Local API', { actor: 'local-operator', action, reference, status: res.statusCode })
  );
  const origin = req.get('origin');
  if (origin && !origins.includes(origin))
    return res.status(403).json({ code: 'origin_denied', reference, error: 'Origin not allowed.' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const key = req.ip || 'loopback';
    let window = writers.get(key);
    if (!window || Date.now() - window.since >= 60000) {
      window = { since: Date.now(), count: 0 };
      writers.set(key, window);
    }
    if (++window.count > 120)
      return res
        .set('Retry-After', '60')
        .status(429)
        .json({ code: 'rate_limited', reference, error: 'Too many writes.' });
  }
  next();
});
app.use(express.json({ limit: '128kb' }));

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api/onelake', onelakeRoutes);
app.use('/api/jobs', jobRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/callbacks', callbackRoutes);
app.use('/api/executions', executionRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/notebooks', notebookRoutes);

// Error handling
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) return _next(err);
  const status = Number((err as { status?: number }).status);
  if (status === 400 || status === 413)
    return res.status(status).json({ error: 'Invalid or oversized request body.', code: 'invalid_body' });
  logger.error('Unhandled local API error', { reference: res.getHeader('x-ms-client-request-id') });
  res.status(500).json({ error: 'Internal server error' });
});

export { app };

if (require.main === module) {
  const syncService = new SyncService();
  const server = app.listen(Number(PORT), '127.0.0.1', () => {
    logger.info(`Backup for PRA Zone Manager Backend listening on port ${PORT}`);
    logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
    syncService.start();
  });

  const shutdown = () => {
    logger.info('Shutting down...');
    syncService.stop();
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
