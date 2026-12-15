import { Router } from 'express';
import multer from 'multer';
import { requireHumanAuth, requireHumanPermission } from '../middleware/auth';
import { logAudit } from '../services/audit';
import { buildExportWorkbook, importInventoryWorkbook } from '../services/excelService';

export const excelRouter = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

excelRouter.use(requireHumanAuth);

excelRouter.post(
  '/excel/upload',
  requireHumanPermission('excel:import'),
  upload.single('file'),
  (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No Excel (.xlsx) or CSV (.csv) file uploaded' });
      return;
    }

    try {
      const summary = importInventoryWorkbook(req.file.buffer);
      logAudit({
        actorType: 'human',
        actorId: req.human!.email,
        actorRole: req.human!.role,
        action: 'excel:import',
        resource: '/api/excel/upload',
        details: {
          filename: req.file.originalname,
          created: summary.created,
          updated: summary.updated,
          skipped: summary.skipped,
        },
        status: 'allowed',
      });
      res.json({
        message: `Processed ${summary.totalRows} rows (${summary.created} created, ${summary.updated} updated, ${summary.skipped} skipped)`,
        summary,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to parse uploaded spreadsheet',
      });
    }
  }
);

excelRouter.get('/excel/export', requireHumanPermission('excel:export'), (req, res) => {
  const typeParam = String(req.query.type || 'inventory');
  const type: 'inventory' | 'sales' | 'low_stock' | 'template' =
    typeParam === 'sales' || typeParam === 'low_stock' || typeParam === 'template'
      ? typeParam
      : 'inventory';

  const formatParam = String(req.query.format || 'xlsx').toLowerCase();
  const format: 'xlsx' | 'csv' = formatParam === 'csv' ? 'csv' : 'xlsx';

  const category = typeof req.query.category === 'string' ? req.query.category : undefined;
  const warehouse = typeof req.query.warehouse === 'string' ? req.query.warehouse : undefined;

  const exported = buildExportWorkbook({ type, format, category, warehouse });

  logAudit({
    actorType: 'human',
    actorId: req.human!.email,
    actorRole: req.human!.role,
    action: 'excel:export',
    resource: `/api/excel/export?type=${type}&format=${format}`,
    details: { filename: exported.filename, category, warehouse },
    status: 'allowed',
  });

  res.setHeader('Content-Type', exported.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
  res.send(exported.buffer);
});
