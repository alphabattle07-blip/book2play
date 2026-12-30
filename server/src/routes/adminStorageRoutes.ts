import { NextFunction, Response, Router } from 'express';
import { env } from '../config/env.js';
import { AuthenticatedRequest, optionalAuth } from '../middleware/authMiddleware.js';
import { runReferenceAwareTempCleanup } from '../services/cleanupService.js';
import {
  collectStorageMetrics,
  getStorageHistory,
} from '../services/storageMonitorService.js';

export const adminStorageRouter = Router();

function requireAdminAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const providedKey = String(req.headers['x-admin-key'] || '').trim();

  // If ADMIN_API_KEY is configured in server/.env, require exact key match
  if (env.adminApiKey) {
    if (providedKey && providedKey === env.adminApiKey) {
      next();
      return;
    }
    res.status(403).json({ error: 'Admin authorization required (invalid or missing X-Admin-Key).' });
    return;
  }

  // When ADMIN_API_KEY is unset during local development, allow authenticated users or localhost requests
  const remoteIp = req.ip || req.socket.remoteAddress || '';
  const isLocal =
    remoteIp === '127.0.0.1' ||
    remoteIp === '::1' ||
    remoteIp === '::ffff:127.0.0.1';

  if (req.auth?.userId || isLocal) {
    next();
    return;
  }

  res.status(403).json({
    error: 'Admin access requires ADMIN_API_KEY or an authenticated session.',
  });
}

adminStorageRouter.use(optionalAuth, requireAdminAccess);

/**
 * GET /api/admin/storage/metrics?record=true
 * Inspects total object storage usage, asset counts, temp storage usage,
 * active/failed jobs, FFmpeg concurrency stats, and configurable cost warnings.
 */
adminStorageRouter.get('/metrics', async (req, res) => {
  try {
    const recordSnapshot = req.query.record === 'true';
    const report = await collectStorageMetrics({ recordSnapshot });
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to collect storage metrics.' });
  }
});

/**
 * GET /api/admin/storage/history?limit=30
 * Returns historical storage snapshots for tracking storage growth over time.
 */
adminStorageRouter.get('/history', async (req, res) => {
  try {
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 30;
    const history = await getStorageHistory(limit);
    res.json({ history });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load storage history.' });
  }
});

/**
 * POST /api/admin/storage/cleanup
 * Triggers an on-demand reference-aware temporary file cleanup pass.
 */
adminStorageRouter.post('/cleanup', async (req, res) => {
  try {
    const retentionMinutes =
      typeof req.body?.retentionMinutes === 'number'
        ? req.body.retentionMinutes
        : undefined;
    const report = await runReferenceAwareTempCleanup({ retentionMinutes });
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Temporary cleanup failed.' });
  }
});
