import { Router } from 'express';
import { z } from 'zod';
import { requireHumanAuth, requireHumanPermission } from '../middleware/auth';
import {
  executePrompt,
  listSavedDashboards,
  saveDashboard,
} from '../services/promptService';
import { getDb } from '../db/client';

export const promptRouter = Router();
promptRouter.use(requireHumanAuth);

const executeSchema = z.object({
  prompt: z.string().min(2),
  saveDashboard: z.boolean().optional(),
});

promptRouter.post('/prompts/execute', async (req, res) => {
  const parsed = executeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Prompt text is required' });
    return;
  }

  try {
    const result = await executePrompt(parsed.data.prompt, req.human!);
    if (!result.allowed) {
      res.status(403).json(result);
      return;
    }

    if (parsed.data.saveDashboard && result.dashboard) {
      saveDashboard(
        result.dashboard.title,
        parsed.data.prompt,
        result.dashboard,
        req.human!.email
      );
    }

    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Prompt execution failed',
    });
  }
});

promptRouter.get('/prompts/dashboards', requireHumanPermission('prompt:dashboard'), (_req, res) => {
  res.json({ dashboards: listSavedDashboards() });
});

promptRouter.post('/prompts/dashboards', requireHumanPermission('prompt:dashboard'), (req, res) => {
  const { title, prompt, spec } = req.body as {
    title?: string;
    prompt?: string;
    spec?: Record<string, unknown>;
  };
  if (!title || !prompt || !spec) {
    res.status(400).json({ error: 'title, prompt, and spec are required' });
    return;
  }
  const saved = saveDashboard(title, prompt, spec as never, req.human!.email);
  res.status(201).json({ dashboard: saved });
});

promptRouter.delete('/prompts/dashboards/:id', requireHumanPermission('prompt:write'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  db.run(`DELETE FROM saved_dashboards WHERE id = ?`, id);
  res.json({ deleted: true, id });
});
