import { Router, Request, Response } from 'express';
import { ScheduleService } from '../services/schedule.service';

const router = Router();
const scheduleService = new ScheduleService();

// POST /api/schedules — Create a schedule
router.post('/', async (req: Request, res: Response) => {
  try {
    const { jobId, workspaceId, notebookId, description, cronExpression, enabled, recurrence } =
      req.body;

    if (!jobId || !workspaceId || !cronExpression) {
      return res.status(400).json({ error: 'jobId, workspaceId and cronExpression are required' });
    }

    const schedule = await scheduleService.createSchedule({
      jobId,
      workspaceId,
      notebookId,
      description,
      cronExpression,
      enabled,
      recurrence,
    });
    res.status(201).json(schedule);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create schedule';
    res.status(500).json({ error: message });
  }
});

// GET /api/schedules — List schedules
router.get('/', async (req: Request, res: Response) => {
  try {
    const workspaceId = req.query.workspaceId as string | undefined;
    const schedules = await scheduleService.listSchedules(workspaceId);
    res.json(schedules);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list schedules';
    res.status(500).json({ error: message });
  }
});

// PATCH /api/schedules/:id — Update a schedule
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const { cronExpression, enabled, description, recurrence } = req.body;
    const schedule = await scheduleService.updateSchedule(req.params.id, {
      cronExpression,
      enabled,
      description,
      recurrence,
    });
    res.json(schedule);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update schedule';
    const status = message.includes('not found') ? 404 : 400;
    res.status(status).json({ error: message });
  }
});

// DELETE /api/schedules/:id — Delete a schedule
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    await scheduleService.deleteSchedule(req.params.id);
    res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete schedule';
    const status = message.includes('not found') ? 404 : 400;
    res.status(status).json({ error: message });
  }
});

// PATCH /api/schedules/:id/assign — Re-link an existing schedule to a new notebook
router.patch('/:id/assign', async (req: Request, res: Response) => {
  try {
    const { notebookId, jobId } = req.body;
    if (!notebookId) {
      return res.status(400).json({ error: 'notebookId is required' });
    }
    const schedule = await scheduleService.assignSchedule(req.params.id, { notebookId, jobId });
    res.json(schedule);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to assign schedule';
    const status = message.includes('not found') ? 404 : 400;
    res.status(status).json({ error: message });
  }
});

// POST /api/schedules/:id/trigger — Trigger immediate execution
router.post('/:id/trigger', async (req: Request, res: Response) => {
  try {
    const schedule = await scheduleService.triggerSchedule(req.params.id);
    res.json(schedule);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to trigger schedule';
    const status = message.includes('not found') ? 404 : 400;
    res.status(status).json({ error: message });
  }
});

export default router;
