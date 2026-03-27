# SQLens

Interactive PostgreSQL query performance analyzer. Paste a query and schema, get instant analysis with AI-powered optimization suggestions.

## Features

- **SQL Parsing**: Uses PostgreSQL's actual parser (libpg-query) for accurate AST analysis
- **Rule-Based Analysis**: Detects sequential scans, N+1 patterns, missing indexes, cartesian joins, and subquery rewrites
- **Interactive Query Plan**: Visual EXPLAIN-like graph with React Flow — zoom, pan, click nodes for details
- **AI Optimization**: Claude-powered suggestions with SQL rewrites and impact estimates
- **Before/After Comparison**: Apply a suggestion and re-analyze to see the plan difference
- **Shareable Links**: Share analysis results via unique URLs

## Tech Stack

- **Frontend**: Next.js 15, TypeScript, Tailwind CSS, Monaco Editor, React Flow
- **Backend**: Express, TypeScript, libpg-query, Zod
- **Database**: Supabase (PostgreSQL + Auth + RLS)
- **AI**: Claude API (Haiku for standard, Sonnet for deep analysis)
- **Infrastructure**: Docker Compose, Caddy (auto HTTPS)

## Quick Start

### Prerequisites

- Node.js 20+
- npm 10+

### Local Development

```bash
# Clone and install
git clone <repo-url>
cd sqlens
npm install

# Configure environment
cp .env.example .env
# Edit .env with your Supabase and Claude API keys

# Start both frontend and backend
npm run dev
```

Frontend: http://localhost:3000
API: http://localhost:3001

### Docker

```bash
docker compose up
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | Supabase anonymous key (frontend) |
| `SUPABASE_SERVICE_KEY` | Supabase service role key (backend) |
| `CLAUDE_API_KEY` | Anthropic API key |
| `FRONTEND_URL` | Frontend URL for CORS |
| `DOMAIN` | Production domain (for Caddy) |

## API Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/analyze` | Optional | Analyze a SQL query |
| GET | `/api/analyses` | Required | List user's analyses |
| GET | `/api/analysis/:id` | Required | Get single analysis |
| POST | `/api/analysis/:id/share` | Required | Generate share link |
| GET | `/api/shared/:shareId` | None | View shared analysis |
| GET | `/api/health` | None | Health check |

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for system design decisions and trade-offs.

## License

MIT
