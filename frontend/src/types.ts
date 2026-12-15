export type HumanRole = 'admin' | 'inventory_manager' | 'analyst';

export interface User {
  id: number;
  email: string;
  name: string;
  role: HumanRole;
  permissions: string[];
}

export interface InventoryItem {
  variant_id: number;
  product_id: number;
  handle: string;
  title: string;
  brand: string;
  category: string;
  description: string;
  status: 'active' | 'draft' | 'archived';
  image_url: string;
  sku: string;
  variant_title: string;
  price: number;
  cost_price: number;
  stock_qty: number;
  reserved_qty: number;
  available_qty: number;
  reorder_point: number;
  warehouse: string;
  is_low_stock: boolean;
  margin_pct: number;
  updated_at: string;
}

export interface SalesOrder {
  id: number;
  order_number: string;
  sku: string;
  product_title: string;
  category: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  channel: string;
  region: string;
  order_date: string;
  status: string;
}

export interface OverviewData {
  kpis: {
    total_products: number;
    total_skus: number;
    total_units: number;
    inventory_retail_value: number;
    inventory_cost_value: number;
    low_stock_count: number;
    total_orders: number;
    total_units_sold: number;
    total_revenue: number;
    avg_order_value: number;
  };
  revenueByCategory: Array<{ category: string; revenue: number; units: number }>;
  revenueByChannel: Array<{ channel: string; revenue: number; orders: number }>;
  stockByWarehouse: Array<{ warehouse: string; skus: number; units: number; value: number }>;
  salesTrend: Array<{ date: string; revenue: number; orders: number }>;
  topProducts: Array<{
    sku: string;
    product_title: string;
    category: string;
    units_sold: number;
    revenue: number;
  }>;
  lowStockItems: InventoryItem[];
}

export interface DashboardSpec {
  title: string;
  subtitle: string;
  generatedAt: string;
  kpis: Array<{ label: string; value: string; subtext?: string; tone?: 'default' | 'warn' | 'good' }>;
  charts: Array<{
    id: string;
    title: string;
    type: 'bar' | 'pie' | 'line' | 'area';
    xKey: string;
    yKey: string;
    secondaryKey?: string;
    data: Array<Record<string, unknown>>;
  }>;
  table?: {
    title: string;
    columns: string[];
    rows: Array<Record<string, unknown>>;
  };
}

export interface PromptResponse {
  intent: {
    kind: string;
    engine: string;
    confidence: number;
    params: Record<string, unknown>;
  };
  requiredPermission: string;
  allowed: boolean;
  message: string;
  data?: unknown;
  dashboard?: DashboardSpec;
  downloadAction?: {
    url: string;
    filenameHint: string;
    type: string;
    format: string;
  };
  uploadTrigger?: {
    openUploadModal: boolean;
    templateUrl: string;
  };
}

export interface AgentRecord {
  id: number;
  name: string;
  agent_key: string;
  role: string;
  scopes: string[];
  description: string;
  is_active: boolean;
  last_login_at: string | null;
}

export interface AuditLog {
  id: number;
  actor_type: 'human' | 'agent' | 'mcp' | 'prompt';
  actor_id: string;
  actor_role: string;
  action: string;
  resource: string;
  details: Record<string, unknown>;
  status: 'allowed' | 'denied';
  created_at: string;
}
