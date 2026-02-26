import { Request, Response, NextFunction } from 'express';
import { logger } from '../services/logger';
import { CosmosDbService } from '../services/cosmos.service';

export async function authenticateCallback(req: Request, res: Response, next: NextFunction): Promise<void> {
  const callbackToken = process.env.CALLBACK_AUTH_TOKEN || '';

  if (!callbackToken) {
    // If no token is configured, skip authentication (development mode)
    logger.warn('CALLBACK_AUTH_TOKEN not configured — callback authentication disabled');
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header' });
    return;
  }

  const token = authHeader.slice(7);

  // Check global token first
  if (token === callbackToken) {
    next();
    return;
  }

  // Check per-job token stored in CosmosDB
  const jobId = req.body?.jobId as string | undefined;
  if (jobId) {
    try {
      const cosmosService = new CosmosDbService();
      const job = await cosmosService.getJobById(jobId);
      if (job && job.callbackToken === token) {
        next();
        return;
      }
    } catch (err) {
      logger.error('Failed to validate per-job callback token:', err);
    }
  }

  res.status(403).json({ error: 'Invalid callback token' });
}
