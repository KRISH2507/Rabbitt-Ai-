import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { AlertTriangle, IndianRupee, Package, ShoppingBag, TrendingUp, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import { OverviewData } from '../types';

const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6'];

export const OverviewPage: React.FC = () => {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch<OverviewData>('/api/analytics/overview');
      setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (loading || !data) {
    return <div className="text-sm text-slate-400 p-8">Loading Blackberrys operational telemetry...</div>;
  }

  const kpis = [
    {
      label: 'Active Catalog / SKUs',
      value: `${data.kpis.total_products} / ${data.kpis.total_skus}`,
      sub: `${data.kpis.total_units.toLocaleString('en-IN')} units on hand`,
      icon: Package,
      color: 'text-indigo-400',
    },
    {
      label: 'Inventory Retail Value',
      value: `₹${data.kpis.inventory_retail_value.toLocaleString('en-IN')}`,
      sub: `Cost basis ₹${data.kpis.inventory_cost_value.toLocaleString('en-IN')}`,
      icon: IndianRupee,
      color: 'text-emerald-400',
    },
    {
      label: '60-Day Sales Revenue',
      value: `₹${data.kpis.total_revenue.toLocaleString('en-IN')}`,
      sub: `${data.kpis.total_orders} orders • AOV ₹${data.kpis.avg_order_value.toLocaleString('en-IN')}`,
      icon: TrendingUp,
      color: 'text-cyan-400',
    },
    {
      label: 'Low Stock Alerts',
      value: String(data.kpis.low_stock_count),
      sub: 'SKUs at or below reorder threshold',
      icon: AlertTriangle,
      color: data.kpis.low_stock_count > 0 ? 'text-amber-400' : 'text-emerald-400',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white">Executive Inventory Overview</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-time Blackberrys D2C catalog, multi-warehouse stock, and sales performance
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-slate-900 border border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400 font-medium">{k.label}</span>
                <Icon className={`w-4 h-4 ${k.color}`} />
              </div>
              <div className="text-2xl font-bold text-white mt-2">{k.value}</div>
              <div className="text-[11px] text-slate-500 mt-1">{k.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Revenue by Product Category (INR)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.revenueByCategory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="category" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="revenue" fill="#6366f1" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Sales by Channel</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.revenueByChannel}
                  dataKey="revenue"
                  nameKey="channel"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  label={(e) => e.channel}
                >
                  {data.revenueByChannel.map((_, idx) => (
                    <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom: Warehouse Health & Low Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-indigo-400" />
            Warehouse Distribution
          </h3>
          <div className="space-y-3">
            {data.stockByWarehouse.map((w) => (
              <div
                key={w.warehouse}
                className="flex items-center justify-between p-3 rounded-lg bg-slate-950/70 border border-slate-800"
              >
                <div>
                  <div className="text-sm font-medium text-white">{w.warehouse}</div>
                  <div className="text-xs text-slate-400">
                    {w.skus} SKUs • {w.units.toLocaleString('en-IN')} units
                  </div>
                </div>
                <div className="text-sm font-semibold text-emerald-400">
                  ₹{w.value.toLocaleString('en-IN')}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            Priority Low-Stock SKUs
          </h3>
          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {data.lowStockItems.slice(0, 8).map((item) => (
              <div
                key={item.sku}
                className="flex items-center justify-between p-2.5 rounded-lg bg-amber-500/5 border border-amber-500/20"
              >
                <div className="min-w-0 pr-3">
                  <div className="text-xs font-medium text-slate-100 truncate">{item.title}</div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {item.sku} • {item.warehouse}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-bold text-amber-400">
                    {item.stock_qty} / {item.reorder_point}
                  </div>
                  <div className="text-[10px] text-slate-500">stock / min</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
