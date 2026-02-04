import { Router, Request, Response } from 'express';
import { OneLakeService } from '../services/onelake.service';

const router = Router();
const oneLakeService = new OneLakeService();

router.get('/directories', async (req: Request, res: Response) => {
  try {
    const path = (req.query.path as string) || '/';
    const directories = await oneLakeService.getDirectories(path);
    res.json(directories);
  } catch (error) {
    console.error('Error fetching OneLake directories:', error);
    res.status(500).json({ error: 'Failed to fetch directories' });
  }
});

export default router;
