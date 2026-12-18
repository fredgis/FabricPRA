import './environment';
import express from 'express';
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

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Request logging
app.use((req, _res, next) => {
  logger.info(`${req.method} ${req.path}`);
  next();
});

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
  logger.error('Unhandled error:', err);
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
