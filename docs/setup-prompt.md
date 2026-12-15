# Reusable Setup Prompt & Automated Brand-to-Agentic Workflow

This document provides **both** the reusable LLM/Agent Setup Prompt and the executable automation script (`scripts/setup-brand-platform.mjs`) that take:
1. A target **D2C Brand URL** (e.g., `https://blackberrys.com`, `https://allbirds.com`, or any Shopify store),
2. **Backend configuration** (Database + Auth/RBAC settings), and
3. An **Excel/CSV inventory upload** (e.g., `sample-data/blackberrys-inventory-sample.xlsx`),

and automatically produce:
1. **Base E-Commerce Site & Admin Setup** (Shopify-compatible product import CSV + Admin Storefront/Backend configuration), and
2. **Agentic JSON Version** (`agent-manifest.json` + structured `/agent/v1/*` catalog/inventory JSON feeds + MCP config).

---

## 1. Reusable Master Setup Prompt

Copy and parameterize the prompt below in any AI coding agent or automation pipeline:

```text
You are setting up an automated D2C E-Commerce Inventory System and its Agentic JSON twin.

INPUTS:
- BRAND_NAME: {{BRAND_NAME}} (e.g. "Blackberrys")
- BRAND_URL: {{BRAND_URL}} (e.g. "https://blackberrys.com")
- INVENTORY_FILE: {{EXCEL_PATH}} (e.g. "sample-data/blackberrys-inventory-sample.xlsx")
- TARGET_PLATFORM: "Shopify + Custom AdminOS Backend"
- DATABASE_URL: {{DATABASE_URL}}

TASK 1 — PULL & NORMALIZE BRAND DATA:
1. Fetch the brand's public product catalog from {{BRAND_URL}}/products.json (or scrape collection pages if non-Shopify).
2. Parse {{INVENTORY_FILE}} (.xlsx/.csv) and merge/upsert SKU quantities, cost prices, warehouse locations, and reorder points by SKU.
3. Load the normalized products, variants, and sales ledger into the database schema (`products`, `variants`, `sales_orders`).

TASK 2 — SET UP BASE E-COMMERCE SITE (SHOPIFY + ADMIN BACKEND):
1. Generate a Shopify-ready bulk import file (`shopify-products-import.csv`) matching Shopify's exact CSV column specification (`Handle`, `Title`, `Body (HTML)`, `Vendor`, `Type`, `Tags`, `Published`, `Variant SKU`, `Variant Inventory Qty`, `Variant Price`, `Image Src`, `Status`).
2. If SHOPIFY_STORE_DOMAIN and SHOPIFY_ADMIN_ACCESS_TOKEN are provided, push products via Shopify Admin GraphQL/REST API (`POST /admin/api/2025-01/products.json`); otherwise emit the verified import bundle and AdminOS config (`base-site-config.json`).
3. Configure Human RBAC (`admin`, `inventory_manager`, `analyst`) and enable Excel `.xlsx`/`.csv` upload/download and Prompt CRUD/Dashboards.

TASK 3 — CREATE THE AGENTIC JSON VERSION OF THE SITE:
1. Expose `/agent/v1/manifest` describing brand metadata, Bearer JWT auth (`/agent/v1/auth/login`), agent roles (`agent_reader`, `agent_operator`, `agent_admin`), and endpoint schemas.
2. Serve structured JSON envelopes (`schema_version`, `brand`, `agent_context`, `meta`, `data`, `links`) at:
   - `GET /agent/v1/catalog`
   - `GET /agent/v1/inventory`
   - `GET /agent/v1/inventory/low-stock`
   - `GET /agent/v1/sales`
   - `GET /agent/v1/analytics/summary`
   - `POST /agent/v1/inventory/adjust`
   - `POST/PATCH/DELETE /agent/v1/products`
3. Generate static snapshot fallbacks (`agent-manifest.json`, `agent-catalog.json`, `agent-inventory.json`) and an `mcp.json` pointing the MCP server to the live `/agent/v1` API.

OUTPUT:
Report counts of imported products/SKUs, paths to generated Shopify & Agentic artifacts, and verify `/agent/v1/manifest` + RBAC checks pass.
```

---

## 2. Executable Automated Workflow Script

Run the workflow directly from the repository root:

```bash
node scripts/setup-brand-platform.mjs \
  --brand-name "Blackberrys" \
  --brand-url "https://blackberrys.com" \
  --excel "sample-data/blackberrys-inventory-sample.xlsx" \
  --api-base "http://localhost:4000"
```

### What the Script Outputs (`generated/<brand-slug>/`)
- `shopify-products-import.csv` — Ready-to-import Shopify CSV for setting up the base e-commerce store.
- `base-site-config.json` — Storefront & Admin backend provisioning config (and optionally pushes live to Shopify if `SHOPIFY_STORE_DOMAIN` + `SHOPIFY_ADMIN_ACCESS_TOKEN` are set).
- `agent-manifest.json` — Machine-readable AI agent discovery manifest.
- `agent-catalog.json` — Clean JSON product & variant catalog for AI agents.
- `agent-inventory.json` — Clean JSON SKU inventory, warehouse, and reorder-alert feed.
- `mcp-client-config.json` — Ready-to-use MCP client config wired to the brand's backend.
