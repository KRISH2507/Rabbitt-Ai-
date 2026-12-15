# Authentication & Role-Based Access Control (RBAC)

Blackberrys AdminOS enforces strict, independent RBAC policies across **Human Admins**, **Prompt Execution**, **Agentic JSON Endpoints**, and the **MCP Server**.

---

## 1. Human Roles & Permissions (`/api/*`)

Human operators authenticate via `POST /api/auth/login` and receive a JWT (`type: "human"`) verified by `requireHumanAuth` and `requireHumanPermission`.

| Role | Demo Email | Password | Allowed Actions | Blocked Actions (`403 RBAC_FORBIDDEN`) |
| :--- | :--- | :--- | :--- | :--- |
| **`admin`** | `admin@blackberrys.local` | `Admin@123` | Full Catalog/Inventory CRUD, Delete Products, Excel Import & Export, Prompt CRUD/Dashboards, Manage AI Agents, Audit Logs | None |
| **`inventory_manager`** | `manager@blackberrys.local` | `Manager@123` | Create/Update Catalog & Stock, Excel Import & Export, Prompt Create/Update/Read/Dashboards, Read Audit Logs | `catalog:delete`, `agents:manage` |
| **`analyst`** | `analyst@blackberrys.local` | `Analyst@123` | Read Catalog/Inventory/Sales/Analytics, Excel Export, Prompt Read & Prompt Dashboards | `catalog:write`, `catalog:delete`, `inventory:write`, `excel:import`, `agents:manage` |

### Prompt-Level RBAC
When an admin submits a text prompt to `POST /api/prompts/execute`, the Prompt Engine resolves the intent (`crud_create`, `crud_read`, `crud_update`, `crud_delete`, `excel_export`, `excel_upload_trigger`, `dashboard_generate`) and checks the human user's permission **before** executing any DB operation. Unauthorized prompts return HTTP `403` and are recorded in `audit_logs` with `actor_type: "prompt"` and `status: "denied"`.

---

## 2. AI Agent Authentication & RBAC (`/agent/v1/*`)

AI agents do **not** use human passwords. Instead, an admin registers an `agent_key` and `agent_secret` (hashed with bcrypt in the `agents` table).

### Agent Login Flow
1. Agent calls `POST /agent/v1/auth/login` with `{ "agent_key": "...", "agent_secret": "..." }`.
2. Backend validates credentials, verifies `is_active === 1`, and returns a short-lived (`2h`) Bearer JWT (`type: "agent"`) signed with `AGENT_JWT_SECRET` containing the agent's `role` and `scopes`.
3. Every `/agent/v1/*` request passes through `requireAgentAuth` + `requireAgentScope("<scope>")`.

### Agent Roles & Scopes

| Agent Role | Demo `agent_key` | Demo `agent_secret` | Granted Scopes | Blocked Actions (`403 AGENT_RBAC_FORBIDDEN`) |
| :--- | :--- | :--- | :--- | :--- |
| **`agent_reader`** | `agt_catalog_reader` | `reader-secret-2026` | `catalog:read`, `inventory:read`, `sales:read`, `analytics:read` | Stock adjustments, creating/updating/deleting products |
| **`agent_operator`** | `agt_inventory_ops` | `operator-secret-2026` | All read scopes + `catalog:write`, `inventory:write` | Deleting products (`catalog:delete`) |
| **`agent_admin`** | `agt_super_admin` | `superadmin-secret-2026` | All read & write scopes + `catalog:delete` | None |

---

## 3. MCP Server Authentication (`mcp-server/`)

1. **Upstream Backend Auth**: The MCP server authenticates against `POST /agent/v1/auth/login` using `AGENT_KEY` and `AGENT_SECRET`, caches the scoped Agent JWT, refreshes automatically on expiry, and attaches `x-mcp-client: true` so every tool call is logged in `audit_logs` with `actor_type: "mcp"`.
2. **Downstream Gateway Auth (HTTP Mode)**: When deployed remotely via Streamable HTTP (`POST /mcp`), requests must include `Authorization: Bearer <MCP_AUTH_TOKEN>`.
3. **RBAC Enforcement on MCP Tools**: If the MCP server is configured with `agt_catalog_reader` and a client invokes `adjust_stock` or `delete_product`, the backend rejects the call with `403 AGENT_RBAC_FORBIDDEN` and the MCP server returns an explicit tool error.
