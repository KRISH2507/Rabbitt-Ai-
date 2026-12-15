# System Architecture — Blackberrys AdminOS

This document describes how the database, admin panel, prompt layer, agentic JSON layer, and MCP server connect.

## Architecture Diagram (Mermaid)

```mermaid
flowchart TB
    subgraph Clients["Clients & Consumers"]
        Human["Human Admins\n(Admin / Inventory Manager / Analyst)"]
        ExtAgent["External AI Agents\n(REST / JSON Consumers)"]
        McpClient["MCP Clients\n(Claude / Cursor / Antigravity)"]
    end

    subgraph Frontend["frontend/ (React + Vite + Recharts)"]
        UI["Admin-Only Control Plane\n(No Public Storefront)"]
        PromptUI["Prompt Studio & BI Dashboards"]
        ExcelUI["Excel / CSV Bulk Uploader"]
        AgentPlay["Agent JSON & Audit Playground"]
    end

    subgraph MCP["mcp-server/ (@modelcontextprotocol/sdk)"]
        McpGateway["Stdio & Streamable HTTP (/mcp)\nBearer Gateway Auth"]
        McpTools["10 Inventory/Catalog Tools\n+ 2 Resources"]
    end

    subgraph Backend["backend/ (Node.js + Express + TypeScript)"]
        HumanAuth["Human Auth & RBAC Middleware\n(/api/auth/*)"]
        AgentAuth["Agent Auth & Scope Middleware\n(/agent/v1/auth/login)"]
        PromptEngine["Hybrid Prompt Engine\n(LLM + Deterministic Fallback + RBAC)"]
        ExcelSvc["Excel/CSV Engine\n(SheetJS xlsx)"]
        CoreSvc["Shared Inventory & Sales Service"]
        AgentJSON["Agentic JSON Endpoints\n(/agent/v1/* + /manifest)"]
    end

    subgraph Storage["Database & Seed Layer"]
        DB[("SQLite / PostgreSQL\nusers, agents, products, variants,\nsales_orders, saved_dashboards, audit_logs")]
        BrandFeed["Live Brand Feed\n(blackberrys.com/products.json)"]
    end

    Human --> UI
    UI --> PromptUI
    UI --> ExcelUI
    UI --> AgentPlay

    PromptUI -->|"Bearer Human JWT"| HumanAuth
    ExcelUI -->|"Bearer Human JWT"| HumanAuth
    UI -->|"Bearer Human JWT"| HumanAuth

    ExtAgent -->|"Agent Key + Secret -> Scoped JWT"| AgentAuth
    McpClient --> McpGateway
    McpGateway --> McpTools
    McpTools -->|"Agent JWT + x-mcp-client: true"| AgentAuth

    HumanAuth --> PromptEngine
    HumanAuth --> ExcelSvc
    HumanAuth --> CoreSvc
    AgentAuth --> AgentJSON
    AgentJSON --> CoreSvc
    PromptEngine --> CoreSvc
    PromptEngine --> ExcelSvc

    CoreSvc --> DB
    BrandFeed -->|"Seed & Setup Workflow"| DB
```

## Key Design Principles
1. **Single Source of Truth (`inventoryService.ts`)**: Human UI, Prompt Studio, Excel workflows, Agent JSON endpoints, and MCP tools all read and mutate the exact same database layer.
2. **Strict Separation of Auth Realms**: Human users sign in at `/api/auth/login` (signed with `JWT_SECRET`), while AI agents and the MCP server sign in at `/agent/v1/auth/login` (signed with `AGENT_JWT_SECRET`). A human JWT is rejected by `/agent/v1/*`, and an agent JWT is rejected by `/api/*`.
3. **Zero-Storefront Admin Isolation**: `/` returns API/manifest discovery metadata only; there is no public storefront or checkout.
4. **Unified Audit Trail**: Every human, prompt, agent, and MCP call (both `allowed` and `denied`) is persisted in `audit_logs`.
