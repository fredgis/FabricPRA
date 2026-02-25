import { Request, Response, NextFunction } from 'express';
import { logger } from '../services/logger';

const CALLBACK_TOKEN = process.env.CALLBACK_AUTH_TOKEN || '';

export function authenticateCallback(req: Request, res: Response, next: NextFunction): void {
  if (!CALLBACK_TOKEN) {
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
  if (token !== CALLBACK_TOKEN) {
    res.status(403).json({ error: 'Invalid callback token' });
    return;
  }

  next();
}
