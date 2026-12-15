import React, { useEffect, useState } from 'react';
import { Plus, Search, Trash2, Edit3, AlertCircle, PackageCheck, ArrowUpDown } from 'lucide-react';
import { apiFetch } from '../api';
import { InventoryItem, SalesOrder, User } from '../types';

interface Props {
  user: User;
}

export const InventoryPage: React.FC<Props> = ({ user }) => {
  const [tab, setTab] = useState<'inventory' | 'sales'>('inventory');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [sales, setSales] = useState<SalesOrder[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [warehouse, setWarehouse] = useState('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modals
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [newForm, setNewForm] = useState({
    title: '',
    category: 'Formal Shirts',
    sku: '',
    variantTitle: '40 / Slim',
    price: 2999,
    stockQty: 40,
    reorderPoint: 15,
    warehouse: 'Gurugram-HQ',
  });

  const canWrite = user.permissions.includes('catalog:write');
  const canDelete = user.permissions.includes('catalog:delete');

  async function loadData() {
    setLoading(true);
    try {
      if (tab === 'inventory') {
        const params = new URLSearchParams();
        if (search) params.set('search', search);
        if (category !== 'all') params.set('category', category);
        if (warehouse !== 'all') params.set('warehouse', warehouse);
        if (lowStockOnly) params.set('low_stock', 'true');
        const res = await apiFetch<{ items: InventoryItem[] }>(`/api/inventory?${params.toString()}`);
        setItems(res.items);
      } else {
        const params = new URLSearchParams();
        if (search) params.set('search', search);
        if (category !== 'all') params.set('category', category);
        const res = await apiFetch<{ orders: SalesOrder[] }>(`/api/sales?${params.toString()}`);
        setSales(res.orders);
      }
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load data' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [tab, category, warehouse, lowStockOnly]);

  async function handleQuickAdjust(sku: string, delta: number) {
    try {
      await apiFetch(`/api/variants/${encodeURIComponent(sku)}/adjust`, {
        method: 'POST',
        body: JSON.stringify({ delta, reason: 'Admin inline adjustment' }),
      });
      setBanner({ type: 'ok', text: `Adjusted stock for ${sku} by ${delta > 0 ? `+${delta}` : delta}` });
      loadData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Adjustment failed' });
    }
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/products', {
        method: 'POST',
        body: JSON.stringify({
          ...newForm,
          price: Number(newForm.price),
          stockQty: Number(newForm.stockQty),
          reorderPoint: Number(newForm.reorderPoint),
        }),
      });
      setShowAdd(false);
      setNewForm({
        title: '',
        category: 'Formal Shirts',
        sku: '',
        variantTitle: '40 / Slim',
        price: 2999,
        stockQty: 40,
        reorderPoint: 15,
        warehouse: 'Gurugram-HQ',
      });
      setBanner({ type: 'ok', text: 'Created new product and SKU.' });
      loadData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Create failed' });
    }
  }

  async function handleUpdateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    try {
      await apiFetch(`/api/products/${encodeURIComponent(editing.sku)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editing.title,
          category: editing.category,
          status: editing.status,
          price: Number(editing.price),
          stockQty: Number(editing.stock_qty),
          reorderPoint: Number(editing.reorder_point),
          warehouse: editing.warehouse,
        }),
      });
      setEditing(null);
      setBanner({ type: 'ok', text: `Updated SKU ${editing.sku}.` });
      loadData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  }

  async function handleDelete(item: InventoryItem) {
    try {
      await apiFetch(`/api/products/${item.product_id}`, { method: 'DELETE' });
      setBanner({ type: 'ok', text: `Deleted product "${item.title}".` });
      loadData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Delete blocked' });
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Catalog, Inventory & Sales Ledger</h2>
          <p className="text-xs text-slate-400">
            Role: <span className="font-mono text-indigo-300">{user.role}</span> —{' '}
            {canWrite ? 'Read/Write enabled' : 'Read-only (mutations blocked by RBAC)'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-1 flex">
            <button
              onClick={() => setTab('inventory')}
              className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                tab === 'inventory' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Inventory SKUs
            </button>
            <button
              onClick={() => setTab('sales')}
              className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                tab === 'sales' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sales Orders
            </button>
          </div>

          {tab === 'inventory' && (
            <button
              onClick={() => (canWrite ? setShowAdd(true) : setBanner({ type: 'err', text: `RBAC Denied: role '${user.role}' lacks catalog:write` }))}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                canWrite
                  ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                  : 'bg-slate-800 text-slate-400 border border-slate-700'
              }`}
            >
              <Plus className="w-4 h-4" />
              Add SKU
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs border flex items-center justify-between ${
            banner.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="text-xs underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadData()}
            placeholder="Search by title, SKU, or order number..."
            className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
          />
        </div>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200"
        >
          <option value="all">All Categories</option>
          <option value="Formal Shirts">Formal Shirts</option>
          <option value="Trousers">Trousers</option>
          <option value="Suits">Suits</option>
          <option value="Blazers">Blazers</option>
          <option value="Footwear & Accessories">Footwear & Accessories</option>
          <option value="Khakis & Chinos">Khakis & Chinos</option>
        </select>

        {tab === 'inventory' && (
          <>
            <select
              value={warehouse}
              onChange={(e) => setWarehouse(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Warehouses</option>
              <option value="Gurugram-HQ">Gurugram-HQ</option>
              <option value="Mumbai-West">Mumbai-West</option>
              <option value="Bengaluru-South">Bengaluru-South</option>
            </select>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => setLowStockOnly(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950"
              />
              Low Stock Only
            </label>
          </>
        )}

        <button
          onClick={loadData}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white cursor-pointer"
        >
          Apply
        </button>
      </div>

      {/* Data Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-xs text-slate-400">Loading records...</div>
        ) : tab === 'inventory' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Warehouse</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {items.map((item) => (
                  <tr key={item.sku} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-mono text-indigo-300">{item.sku}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-100 max-w-xs truncate">{item.title}</div>
                      <div className="text-[11px] text-slate-500">{item.variant_title}</div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-300">{item.category}</td>
                    <td className="px-4 py-2.5 text-slate-300">{item.warehouse}</td>
                    <td className="px-4 py-2.5 text-slate-100 font-medium">
                      ₹{item.price.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-semibold ${
                            item.is_low_stock ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        >
                          {item.stock_qty}
                        </span>
                        {item.is_low_stock ? (
                          <span title="Below reorder point">
                            <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                          </span>
                        ) : (
                          <PackageCheck className="w-3.5 h-3.5 text-emerald-500" />
                        )}
                        <div className="inline-flex items-center gap-1 ml-1">
                          <button
                            onClick={() => handleQuickAdjust(item.sku, -5)}
                            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] cursor-pointer"
                          >
                            -5
                          </button>
                          <button
                            onClick={() => handleQuickAdjust(item.sku, 5)}
                            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] cursor-pointer"
                          >
                            +5
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-medium ${
                          item.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                      <button
                        onClick={() => setEditing(item)}
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                        title="Edit SKU"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(item)}
                        className={`p-1.5 rounded cursor-pointer ${
                          canDelete
                            ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400'
                            : 'bg-slate-800/50 text-slate-600'
                        }`}
                        title={canDelete ? 'Delete product' : 'Requires admin role'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Channel</th>
                  <th className="px-4 py-3">Qty</th>
                  <th className="px-4 py-3">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {sales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-mono text-indigo-300">{s.order_number}</td>
                    <td className="px-4 py-2.5 text-slate-400">{s.order_date}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-300">{s.sku}</td>
                    <td className="px-4 py-2.5 text-slate-100 max-w-xs truncate">{s.product_title}</td>
                    <td className="px-4 py-2.5 text-slate-300">{s.channel}</td>
                    <td className="px-4 py-2.5 text-slate-200">{s.quantity}</td>
                    <td className="px-4 py-2.5 font-semibold text-emerald-400">
                      ₹{s.total_amount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateProduct}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-md w-full space-y-4"
          >
            <h3 className="text-base font-semibold text-white">Add New Product & SKU</h3>
            <div className="space-y-3 text-xs">
              <input
                required
                placeholder="Product Title (e.g. Blackberrys Velvet Blazer)"
                value={newForm.title}
                onChange={(e) => setNewForm({ ...newForm, title: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="SKU (e.g. BB-BLZ-901)"
                  value={newForm.sku}
                  onChange={(e) => setNewForm({ ...newForm, sku: e.target.value })}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                />
                <select
                  value={newForm.category}
                  onChange={(e) => setNewForm({ ...newForm, category: e.target.value })}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                >
                  <option>Formal Shirts</option>
                  <option>Trousers</option>
                  <option>Suits</option>
                  <option>Blazers</option>
                  <option>Footwear & Accessories</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] text-slate-400">Price (INR)</label>
                  <input
                    type="number"
                    required
                    value={newForm.price}
                    onChange={(e) => setNewForm({ ...newForm, price: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">Initial Stock</label>
                  <input
                    type="number"
                    required
                    value={newForm.stockQty}
                    onChange={(e) => setNewForm({ ...newForm, stockQty: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">Reorder Pt</label>
                  <input
                    type="number"
                    required
                    value={newForm.reorderPoint}
                    onChange={(e) => setNewForm({ ...newForm, reorderPoint: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                  />
                </div>
              </div>
              <select
                value={newForm.warehouse}
                onChange={(e) => setNewForm({ ...newForm, warehouse: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
              >
                <option>Gurugram-HQ</option>
                <option>Mumbai-West</option>
                <option>Bengaluru-South</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-medium cursor-pointer"
              >
                Create SKU
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Modal */}
      {editing && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleUpdateProduct}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-md w-full space-y-4"
          >
            <h3 className="text-base font-semibold text-white flex items-center gap-2">
              <ArrowUpDown className="w-4 h-4 text-indigo-400" />
              Edit SKU {editing.sku}
            </h3>
            <div className="space-y-3 text-xs">
              <input
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
              />
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] text-slate-400">Price (INR)</label>
                  <input
                    type="number"
                    value={editing.price}
                    onChange={(e) => setEditing({ ...editing, price: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">Stock Qty</label>
                  <input
                    type="number"
                    value={editing.stock_qty}
                    onChange={(e) => setEditing({ ...editing, stock_qty: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">Status</label>
                  <select
                    value={editing.status}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        status: e.target.value as 'active' | 'draft' | 'archived',
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-2 text-white"
                  >
                    <option value="active">active</option>
                    <option value="draft">draft</option>
                    <option value="archived">archived</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-medium cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
