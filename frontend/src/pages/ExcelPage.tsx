import React, { useState } from 'react';
import { FileSpreadsheet, Upload, Download, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../api';
import { User } from '../types';

interface Props {
  user: User;
}

interface UploadSummary {
  totalRows: number;
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; sku?: string; error: string }>;
  processedSkus: string[];
}

export const ExcelPage: React.FC<Props> = ({ user }) => {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{ message: string; summary: UploadSummary } | null>(null);
  const [error, setError] = useState('');

  const canImport = user.permissions.includes('excel:import');

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError('');
    setResult(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch<{ message: string; summary: UploadSummary }>('/api/excel/upload', {
        method: 'POST',
        body: formData,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function triggerDownload(type: string, format: string) {
    setError('');
    try {
      await downloadWithAuth(`/api/excel/export?type=${type}&format=${format}`, `blackberrys-${type}.${format}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Excel & CSV Bulk Operations</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Upload <code className="text-indigo-300">.xlsx</code> or <code className="text-indigo-300">.csv</code> sheets to upsert inventory SKUs, or export live inventory & sales workbooks.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upload Card */}
        <form
          onSubmit={handleUpload}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Upload className="w-4 h-4 text-indigo-400" />
              Bulk Inventory Upload (.xlsx / .csv)
            </div>
            {!canImport && (
              <span className="text-[11px] px-2 py-0.5 rounded bg-rose-500/10 text-rose-300 border border-rose-500/30">
                Requires admin / inventory_manager
              </span>
            )}
          </div>

          <div className="border-2 border-dashed border-slate-700 rounded-xl p-6 text-center bg-slate-950/60">
            <FileSpreadsheet className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
            <p className="text-xs text-slate-300 mb-3">
              Select <code className="text-indigo-300">sample-data/blackberrys-inventory-sample.xlsx</code> or your own SKU sheet
            </p>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:text-white file:text-xs file:cursor-pointer"
            />
            {file && (
              <div className="mt-2 text-xs text-emerald-400 font-mono">Selected: {file.name}</div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => triggerDownload('template', 'xlsx')}
              className="text-xs text-indigo-300 hover:text-indigo-200 underline cursor-pointer"
            >
              Download Import Template (.xlsx)
            </button>
            <button
              type="submit"
              disabled={!file || uploading}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
            >
              {uploading ? 'Importing...' : 'Upload & Upsert SKUs'}
            </button>
          </div>
        </form>

        {/* Export Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Download className="w-4 h-4 text-emerald-400" />
            Export Live Datasets
          </div>
          <p className="text-xs text-slate-400">
            All roles (including <code className="text-indigo-300">analyst</code>) can export live Excel and CSV snapshots.
          </p>

          <div className="space-y-2.5">
            {[
              { label: 'Full Catalog & Inventory', type: 'inventory', desc: 'All SKUs, stock, cost, margin & warehouse' },
              { label: 'Low Stock Replenishment Alert', type: 'low_stock', desc: 'SKUs at or below reorder threshold' },
              { label: 'Sales & Orders Ledger', type: 'sales', desc: 'Channel & region revenue records' },
            ].map((exp) => (
              <div
                key={exp.type}
                className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-slate-800"
              >
                <div>
                  <div className="text-xs font-semibold text-white">{exp.label}</div>
                  <div className="text-[11px] text-slate-400">{exp.desc}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => triggerDownload(exp.type, 'xlsx')}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-xs cursor-pointer"
                  >
                    .XLSX
                  </button>
                  <button
                    onClick={() => triggerDownload(exp.type, 'csv')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                  >
                    .CSV
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {result && (
        <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            {result.message}
          </div>
          <div className="grid grid-cols-4 gap-3 text-center">
            <div className="p-2.5 rounded-lg bg-slate-950">
              <div className="text-lg font-bold text-white">{result.summary.totalRows}</div>
              <div className="text-[11px] text-slate-400">Total Rows</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950">
              <div className="text-lg font-bold text-emerald-400">{result.summary.created}</div>
              <div className="text-[11px] text-slate-400">Created</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950">
              <div className="text-lg font-bold text-indigo-400">{result.summary.updated}</div>
              <div className="text-[11px] text-slate-400">Updated</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950">
              <div className="text-lg font-bold text-amber-400">{result.summary.skipped}</div>
              <div className="text-[11px] text-slate-400">Skipped</div>
            </div>
          </div>
          {result.summary.errors.length > 0 && (
            <div className="text-xs text-rose-300 bg-rose-500/10 p-3 rounded-lg">
              {result.summary.errors.map((e, i) => (
                <div key={i}>
                  Row {e.row} ({e.sku || 'no SKU'}): {e.error}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
