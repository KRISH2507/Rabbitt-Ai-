# Blackberrys AdminOS — Prompt-Ready, Agent-Ready D2C Inventory & MCP Platform

An internal, admin-only E-Commerce Inventory Management System built for **Blackberrys** (D2C Menswear & Footwear), featuring:
- **No Public Storefront**: Strictly an internal admin control plane + machine-readable Agentic JSON layer.
- **Real Brand Data**: Seeded with 45 live products pulled from `blackberrys.com/products.json`, multi-warehouse SKU inventory, and 150 sales orders.
- **Excel/CSV Workflows**: Bulk upload (`.xlsx` / `.csv`) with row-level validation and one-click Excel/CSV exports.
- **Prompt-Ready Interface**: Add/read/update/delete records, trigger Excel uploads/downloads, and generate live interactive Recharts dashboards via text prompts (with optional Gemini/OpenAI LLM + deterministic intent fallback).
- **Agentic JSON Serving & Agent Auth**: Dedicated `/agent/v1/*` endpoints returning structured JSON envelopes with separate Agent JWT login and strict RBAC scopes.
- **Authenticated MCP Server**: TypeScript MCP server (`@modelcontextprotocol/sdk`) exposing 10 tools + 2 resources over both `stdio` and Streamable HTTP (`/mcp`).
- **Reusable Brand-to-Agentic Setup Workflow**: Parameterized prompt and CLI script (`scripts/setup-brand-platform.mjs`) converting any D2C brand URL + Excel sheet into both a Shopify-compatible base site and an agentic JSON site.

---

## Tech Stack
- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide Icons
- **Backend (`backend/`)**: Node.js 24, Express, TypeScript, Built-in SQLite (`node:sqlite`), SheetJS (`xlsx`), Zod, JWT, Bcrypt
- **MCP Server (`mcp-server/`)**: `@modelcontextprotocol/sdk` (Stdio & Streamable HTTP), Express, Zod

---

## Live Deployed Links
> Replace placeholders below once deployed to your hosting provider (e.g., Vercel for `frontend/`, Render/Railway for `backend/` and `mcp-server/`):
- **Admin Web App**: `https://your-admin-app.vercel.app`
- **Backend & Agentic JSON Base URL**: `https://your-backend.onrender.com/agent/v1/manifest`
- **MCP Server URL (Streamable HTTP)**: `https://your-mcp-server.onrender.com/mcp`

---

## Test Credentials (Ready to Use)

### Human Admin Roles (`/api/auth/login`)
| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **`admin`** | `admin@blackberrys.local` | `Admin@123` | Full CRUD, Delete, Excel I/O, Prompt CRUD/BI, Manage Agents |
| **`inventory_manager`** | `manager@blackberrys.local` | `Manager@123` | Catalog/Stock CRUD, Excel I/O, Prompt Updates/BI (No Delete) |
| **`analyst`** | `analyst@blackberrys.local` | `Analyst@123` | Read-only, Excel Export, Prompt Read & BI Dashboards (Writes blocked `403`) |

### AI Agent Roles (`/agent/v1/auth/login`)
| Agent Role | `agent_key` | `agent_secret` | Scopes |
| :--- | :--- | :--- | :--- |
| **`agent_reader`** | `agt_catalog_reader` | `reader-secret-2026` | `catalog:read`, `inventory:read`, `sales:read`, `analytics:read` |
| **`agent_operator`** | `agt_inventory_ops` | `operator-secret-2026` | Read scopes + `catalog:write`, `inventory:write` |
| **`agent_admin`** | `agt_super_admin` | `superadmin-secret-2026` | All scopes including `catalog:delete` |

---

## Local Setup & Run Instructions

### Prerequisites
- Node.js `v22+` (tested on `v24.14.0` with native `node:sqlite`)
- npm `v10+`

### 1. Configure Environment
```bash
cp .env.example .env
```

### 2. Backend Setup & Seed
```bash
cd backend
npm install
npm run seed
npm run dev
# Runs on http://localhost:4000
```

### 3. Frontend Setup
```bash
cd frontend
npm install
npm run dev
# Runs on http://localhost:5173
```

### 4. MCP Server Setup
```bash
cd mcp-server
npm install

# Option A: Streamable HTTP mode (http://localhost:4001/mcp)
npm run start:http

# Option B: Stdio mode (for Claude Desktop / Cursor / Antigravity via mcp-server/mcp.json)
npm run start:stdio
```

### 5. Run Automated Verification Tests
```bash
cd backend
npm test
```

### 6. Run Brand-to-Agentic Setup Workflow
```bash
node scripts/setup-brand-platform.mjs \
  --brand-name "Blackberrys" \
  --brand-url "https://blackberrys.com" \
  --excel "sample-data/blackberrys-inventory-sample.xlsx"
```

---

## Example Prompts to Try in Prompt Studio
- **Dashboard**: `Build a dashboard showing revenue by category, channel split, and low stock alerts`
- **Dashboard**: `Visualize warehouse stock valuation, sales trend, and top selling SKUs`
- **Read**: `Show all low stock Formal Shirts in inventory`
- **Create**: `Add product "Blackberrys Cashmere Navy Blazer" in Blazers SKU BB-CASH-777 price 12999 stock 35 in Gurugram-HQ`
- **Update**: `Increase stock for SKU 8909520551264 by 20`
- **Excel Export**: `Export low stock inventory report as xlsx`
- **Excel Upload**: `Upload inventory Excel sheet`
- **RBAC Test (Delete)**: `Delete SKU BB-CASH-777` (Allowed for `admin`, blocked `403` for `analyst` and `inventory_manager`)

---

## Sample `curl` Requests for Agentic JSON Endpoints

```bash
# 1. Inspect Public Agentic Manifest
curl http://localhost:4000/agent/v1/manifest

# 2. Authenticate Agent & Capture Token
TOKEN=$(curl -s -X POST http://localhost:4000/agent/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"agent_key":"agt_inventory_ops","agent_secret":"operator-secret-2026"}' \
  | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.access_token)")

# 3. Fetch Structured Catalog JSON
curl -H "Authorization: Bearer $TOKEN" "http://localhost:4000/agent/v1/catalog?limit=5"

# 4. Adjust SKU Stock
curl -X POST http://localhost:4000/agent/v1/inventory/adjust \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sku":"8909520551264","delta":10,"reason":"Automated replenishment"}'

# 5. Verify RBAC Blocks Delete for Operator Agent (Returns 403 AGENT_RBAC_FORBIDDEN)
curl -i -X DELETE http://localhost:4000/agent/v1/products/8909520551264 \
  -H "Authorization: Bearer $TOKEN"
```

---

## Documentation
- [Architecture Diagram & Overview](docs/architecture.md) ([SVG Diagram](docs/architecture.svg))
- [Human, Agent & MCP Auth & RBAC](docs/auth-rbac.md)
- [Reusable Setup Prompt & Automated Workflow](docs/setup-prompt.md)
- [Sample Excel / CSV Inventory Data](sample-data/)
