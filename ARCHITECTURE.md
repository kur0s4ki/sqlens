# SQLens Architecture

## System Overview

```
┌─────────────────────────────────────────────────┐
│  Frontend: Next.js 15 + TypeScript               │
│  - Monaco editor for SQL/schema input            │
│  - React Flow for interactive query plan graphs  │
│  - Tailwind CSS dark theme                       │
└────────────────────┬────────────────────────────┘
                     │ REST API
┌────────────────────▼────────────────────────────┐
│  Backend: Node.js + Express + TypeScript         │
│  - libpg-query (real PostgreSQL parser → WASM)   │
│  - Rule-based analysis engine (5 rules)          │
│  - Heuristic query plan estimator                │
│  - Claude API integration (optimization layer)   │
└────────┬──────────────────────┬─────────────────┘
         │                      │
┌────────▼────────┐  ┌─────────▼────────────────┐
│  Supabase        │  │  Claude API               │
│  - GitHub OAuth  │  │  - Haiku: standard        │
│  - analyses tbl  │  │  - Sonnet: deep analysis  │
│  - RLS policies  │  │  - Zod-validated JSON     │
└─────────────────┘  └──────────────────────────┘
```

## Key Decisions

### Why libpg-query over regex or pgsql-ast-parser

We parse SQL using `libpg-query`, which compiles PostgreSQL's actual parser to a native Node.js addon. This means we get the _real_ PostgreSQL parse tree, not an approximation. This matters because:

- The parser handles every SQL edge case that PostgreSQL itself handles
- We can detect complex patterns (correlated subqueries, implicit cartesian joins) that regex approaches miss
- The AST structure is documented and stable across PostgreSQL versions

Trade-off: `libpg-query` is a native addon, requiring build tools in Docker. We use `node:20-slim` with `python3 make g++` in the builder stage.

### Why rule-based analysis before AI

The analysis pipeline runs deterministic rules _first_, then sends findings to Claude. This is deliberate:

1. **Cost control**: Rules handle 80% of common issues at $0 cost. Claude is only called when rules find something to contextualize.
2. **Speed**: Rules execute in <10ms. Claude adds 1-3s of latency. For queries with no issues, the response is instant.
3. **Reliability**: If the Claude API is down or the budget is exhausted, the app still works. AI is a convenience layer, not a dependency.
4. **Testability**: Rules are deterministic and unit-tested with known-bad queries. AI suggestions are validated with Zod but inherently variable.

### Why React Flow over D3.js

The query plan visualization uses React Flow (`@xyflow/react`) rather than raw D3.js:

- React Flow provides interactive graph primitives (zoom, pan, click, drag) out of the box
- Custom node rendering integrates naturally with React components
- `dagre` handles automatic tree layout calculation
- D3 would require building every interaction from scratch — unnecessary complexity for this use case

### Why JSONB for analysis results

Analysis results (rule findings, Claude suggestions, estimated plan) are stored as JSONB columns rather than normalized tables:

- The result structure may evolve as we add rules or change Claude's response format
- Each analysis is an immutable snapshot — we never update individual findings
- JSONB with GIN indexes supports efficient querying if needed later
- For a read-heavy, write-once pattern, denormalization is the right trade-off

### Why Supabase RLS + application middleware

Tenant isolation operates at two layers:

1. **Express middleware**: Validates the JWT and extracts `user_id`. The API only returns data belonging to the authenticated user.
2. **Supabase RLS**: Policies enforce `auth.uid() = user_id` for anyone who reaches the database directly with the public (anon) key.

The two layers cover different paths. The API connects with the service key, which bypasses RLS, so inside the API the `user_id` filter on each query is what separates users. Shared analyses are read through the API only, by share ID.

### Why guest mode

Unauthenticated users can analyze queries but results are not persisted. This is a demo-first design decision — a visitor should be able to paste a query and see results without creating an account. The "Sign in with GitHub to save and share" banner provides a natural upgrade path.

## Claude API Budget Strategy

| Mode | Model | Max tokens | Rate limit | Cost/analysis |
|------|-------|-----------|------------|---------------|
| Standard | claude-haiku-4-5 | 1024 | 30/user/day | ~$0.001 |
| Deep | claude-sonnet-5-5 | 16000 (thinking included) | 3/user/day | $0.16 at most |

Budget controls:
- **SHA-256 caching**: Identical query+schema+model combinations return cached results
- **Rules-first gating**: Claude is only called when the rule engine finds issues
- **In-memory rate limiting**: Per-user daily limits, no Redis needed for single-server
- **Hard spending limit**: Set at $20 on the Anthropic dashboard

## Rule Engine Architecture

Rules implement a `Rule` interface with an `evaluate(query, schema)` method. The engine runs all rules, catches individual failures, and returns aggregated findings sorted by severity.

Current rules:
1. **sequential-scan**: Flags WHERE on unindexed columns in large tables (>10k rows)
2. **n-plus-one**: Detects correlated subqueries and structurally similar repeated queries
3. **missing-index**: Suggests indexes for WHERE and JOIN columns, including composite indexes
4. **cartesian-join**: Detects implicit cross joins (comma-separated FROM without WHERE) and explicit CROSS JOINs without LIMIT
5. **subquery-rewrite**: Identifies scalar subqueries and IN subqueries that could be JOINs

Adding a new rule: create a file in `src/rules/`, implement the `Rule` interface, add to the registry in `src/rules/index.ts`.

## Deployment Topology

```
VPS (2 vCPU, 4GB RAM)
├── Docker Compose
│   ├── caddy (reverse proxy, automatic HTTPS)
│   ├── web (Next.js, standalone output)
│   └── api (Express, compiled TypeScript)
└── Caddyfile routes:
    ├── sqlens.domain.com → web:3000
    └── api.sqlens.domain.com → api:3001
```

Single VPS is a deliberate choice for a portfolio project. The SPOF is documented and acceptable. Scaling path: move to a managed container service (Railway, Fly.io) when traffic justifies it.
