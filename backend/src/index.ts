import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { getDb } from './db/client';
import { runSeed } from './db/seed';
import { authRouter } from './routes/authRoutes';
import { adminRouter } from './routes/adminRoutes';
import { excelRouter } from './routes/excelRoutes';
import { promptRouter } from './routes/promptRoutes';
import { agentRouter } from './routes/agentRoutes';

export function createApp() {
  const app = express();
  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(cors({ origin: config.corsOrigin === '*' ? true : config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: '5mb' }));

  let initialized = false;
  const ensureDb = () => {
    if (!initialized) {
      getDb();
      runSeed(false);
      initialized = true;
    }
  };

  app.get('/health', (_req, res) => {
    try {
      ensureDb();
      res.json({
        status: 'ok',
        service: 'blackberrys-admin-backend',
        brand: config.brandName,
        node: process.version,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.use((_req, res, next) => {
    try {
      ensureDb();
      next();
    } catch (err) {
      res.status(500).json({
        error: 'Database initialization failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Root discovery redirects/hints toward admin API & agentic JSON manifest (no public storefront)
  app.get('/', (_req, res) => {
    res.json({
      service: 'Blackberrys AdminOS Backend',
      notice: 'Admin-only Inventory Management API & Agentic JSON Server (no public storefront)',
      health: '/health',
      admin_api: '/api',
      agent_manifest: '/agent/v1/manifest',
    });
  });

  app.use('/api', authRouter);
  app.use('/api', adminRouter);
  app.use('/api', excelRouter);
  app.use('/api', promptRouter);
  app.use('/agent/v1', agentRouter);

  return app;
}

const app = createApp();
export default app;

const isDirectRun =
  !process.env.VERCEL &&
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module;

if (isDirectRun) {
  app.listen(config.port, () => {
    console.log(`Blackberrys AdminOS Backend listening on http://localhost:${config.port}`);
    console.log(`Agentic JSON Manifest: http://localhost:${config.port}/agent/v1/manifest`);
  });
}
