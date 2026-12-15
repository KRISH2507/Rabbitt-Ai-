import React from 'react';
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
  LineChart,
  Line,
  AreaChart,
  Area,
} from 'recharts';
import { DashboardSpec } from '../types';

const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6'];

interface Props {
  spec: DashboardSpec;
}

export const DashboardRenderer: React.FC<Props> = ({ spec }) => {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-white">{spec.title}</h3>
          <p className="text-xs text-slate-400">{spec.subtitle}</p>
        </div>
        <span className="text-[11px] font-mono text-slate-500">
          Generated {new Date(spec.generatedAt).toLocaleTimeString()}
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {spec.kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="bg-slate-900/90 border border-slate-800 rounded-xl p-4"
          >
            <div className="text-xs text-slate-400">{kpi.label}</div>
            <div
              className={`text-xl font-bold mt-1 ${
                kpi.tone === 'warn'
                  ? 'text-amber-400'
                  : kpi.tone === 'good'
                    ? 'text-emerald-400'
                    : 'text-white'
              }`}
            >
              {kpi.value}
            </div>
            {kpi.subtext && <div className="text-[11px] text-slate-500 mt-1">{kpi.subtext}</div>}
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {spec.charts.map((chart) => (
          <div
            key={chart.id}
            className="bg-slate-900/90 border border-slate-800 rounded-xl p-4"
          >
            <div className="text-sm font-medium text-slate-200 mb-3">{chart.title}</div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chart.type === 'pie' ? (
                  <PieChart>
                    <Pie
                      data={chart.data}
                      dataKey={chart.yKey}
                      nameKey={chart.xKey}
                      cx="50%"
                      cy="50%"
                      outerRadius={88}
                      label={(entry) => String(entry[chart.xKey] || '')}
                    >
                      {chart.data.map((_, idx) => (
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
                ) : chart.type === 'line' ? (
                  <LineChart data={chart.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey={chart.xKey} stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: '1px solid #334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey={chart.yKey}
                      stroke="#6366f1"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                ) : chart.type === 'area' ? (
                  <AreaChart data={chart.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey={chart.xKey} stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: '1px solid #334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey={chart.yKey}
                      stroke="#10b981"
                      fill="#10b981"
                      fillOpacity={0.2}
                    />
                  </AreaChart>
                ) : (
                  <BarChart data={chart.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey={chart.xKey} stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: '1px solid #334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey={chart.yKey} fill="#6366f1" radius={[6, 6, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>

      {/* Table */}
      {spec.table && spec.table.rows.length > 0 && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 text-sm font-medium text-slate-200">
            {spec.table.title}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/60 text-slate-400 uppercase">
                <tr>
                  {spec.table.columns.map((col) => (
                    <th key={col} className="px-4 py-2.5 font-medium">
                      {col.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {spec.table.rows.map((row, i) => (
                  <tr key={i} className="hover:bg-slate-800/30">
                    {spec.table!.columns.map((col) => (
                      <td key={col} className="px-4 py-2.5 text-slate-200 whitespace-nowrap">
                        {col === 'price' ? `₹${Number(row[col]).toLocaleString('en-IN')}` : String(row[col] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
