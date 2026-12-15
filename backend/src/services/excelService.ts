import * as XLSX from 'xlsx';
import { getDb } from '../db/client';
import {
  createProductWithVariant,
  listInventoryItems,
  listSalesOrders,
  updateProductOrVariant,
} from './inventoryService';

export interface ExcelUploadSummary {
  totalRows: number;
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; sku?: string; error: string }>;
  processedSkus: string[];
}

function normalizeHeader(key: string): string {
  return key
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');
}

export function importInventoryWorkbook(buffer: Buffer): ExcelUploadSummary {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Uploaded file has no sheets');
  }
  const sheet = wb.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const db = getDb();
  const summary: ExcelUploadSummary = {
    totalRows: rawRows.length,
    created: 0,
    updated: 0,
    skipped: 0,
    errors: [],
    processedSkus: [],
  };

  rawRows.forEach((rawRow, index) => {
    const rowNum = index + 2; // 1-indexed header + row
    const row: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawRow)) {
      row[normalizeHeader(k)] = v;
    }

    const sku = String(row.sku || '').trim();
    const title = String(row.title || row.product_title || row.name || '').trim();
    const category = String(row.category || row.product_type || 'Menswear').trim();
    const variantTitle = String(row.variant_title || row.variant || row.size || 'Default').trim();
    const warehouse = String(row.warehouse || 'Gurugram-HQ').trim();
    const statusRaw = String(row.status || 'active').toLowerCase().trim();
    const status =
      statusRaw === 'draft' || statusRaw === 'archived' ? statusRaw : 'active';

    const price = Number(row.price ?? row.retail_price ?? 0);
    const costPrice =
      row.cost_price !== '' && row.cost_price !== undefined
        ? Number(row.cost_price)
        : undefined;
    const stockQty =
      row.stock_qty !== '' && row.stock_qty !== undefined
        ? Math.round(Number(row.stock_qty))
        : row.stock !== '' && row.stock !== undefined
          ? Math.round(Number(row.stock))
          : undefined;
    const reorderPoint =
      row.reorder_point !== '' && row.reorder_point !== undefined
        ? Math.round(Number(row.reorder_point))
        : undefined;

    if (!sku) {
      summary.skipped++;
      summary.errors.push({ row: rowNum, error: 'Missing required SKU column' });
      return;
    }

    if (Number.isNaN(price) || price < 0) {
      summary.skipped++;
      summary.errors.push({ row: rowNum, sku, error: 'Invalid price value' });
      return;
    }

    try {
      const existingVariant = db.get<{ id: number; product_id: number }>(
        `SELECT id, product_id FROM variants WHERE LOWER(sku) = LOWER(?)`,
        sku
      );

      if (existingVariant) {
        updateProductOrVariant(sku, {
          title: title || undefined,
          category: category || undefined,
          status,
          price: price > 0 ? price : undefined,
          costPrice,
          stockQty,
          reorderPoint,
          warehouse: warehouse || undefined,
        });
        summary.updated++;
        summary.processedSkus.push(sku);
      } else {
        if (!title) {
          summary.skipped++;
          summary.errors.push({
            row: rowNum,
            sku,
            error: 'New SKU requires a product title',
          });
          return;
        }
        createProductWithVariant({
          title,
          category,
          sku,
          variantTitle,
          price: price > 0 ? price : 1999,
          costPrice,
          stockQty: stockQty ?? 25,
          reorderPoint: reorderPoint ?? 15,
          warehouse,
          status,
        });
        summary.created++;
        summary.processedSkus.push(sku);
      }
    } catch (err) {
      summary.skipped++;
      summary.errors.push({
        row: rowNum,
        sku,
        error: err instanceof Error ? err.message : 'Import error',
      });
    }
  });

  return summary;
}

export function buildExportWorkbook(options: {
  type: 'inventory' | 'sales' | 'low_stock' | 'template';
  format: 'xlsx' | 'csv';
  category?: string;
  warehouse?: string;
}): { buffer: Buffer; filename: string; contentType: string } {
  let rows: Record<string, unknown>[] = [];
  let sheetName = 'Data';

  if (options.type === 'template') {
    sheetName = 'Inventory_Template';
    rows = [
      {
        sku: 'BB-NEW-SKU-001',
        title: 'Blackberrys Formal Cotton Shirt - White',
        category: 'Formal Shirts',
        variant_title: '40 / Slim',
        price: 2799,
        cost_price: 1350,
        stock_qty: 50,
        reorder_point: 15,
        warehouse: 'Gurugram-HQ',
        status: 'active',
      },
    ];
  } else if (options.type === 'sales') {
    sheetName = 'Sales_Orders';
    rows = listSalesOrders({ category: options.category, limit: 500 }).map((s) => ({
      order_number: s.order_number,
      order_date: s.order_date,
      sku: s.sku,
      product_title: s.product_title,
      category: s.category,
      quantity: s.quantity,
      unit_price: s.unit_price,
      total_amount: s.total_amount,
      channel: s.channel,
      region: s.region,
      status: s.status,
    }));
  } else {
    sheetName = options.type === 'low_stock' ? 'Low_Stock_Alert' : 'Inventory';
    const inv = listInventoryItems({
      category: options.category,
      warehouse: options.warehouse,
      lowStockOnly: options.type === 'low_stock',
      limit: 500,
    });
    rows = inv.items.map((item) => ({
      sku: item.sku,
      title: item.title,
      category: item.category,
      variant_title: item.variant_title,
      price: item.price,
      cost_price: item.cost_price,
      stock_qty: item.stock_qty,
      reserved_qty: item.reserved_qty,
      available_qty: item.available_qty,
      reorder_point: item.reorder_point,
      is_low_stock: item.is_low_stock ? 'YES' : 'NO',
      warehouse: item.warehouse,
      status: item.status,
    }));
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ message: 'No matching rows' }]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  const dateTag = new Date().toISOString().slice(0, 10);
  if (options.format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    return {
      buffer: Buffer.from(csv, 'utf-8'),
      filename: `blackberrys-${options.type}-${dateTag}.csv`,
      contentType: 'text/csv; charset=utf-8',
    };
  }

  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return {
    buffer: xlsxBuf,
    filename: `blackberrys-${options.type}-${dateTag}.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}
