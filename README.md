# The Brain

A universal AI knowledge base that syncs information across AI assistants and devices. Save a note from Claude Code on your PC, retrieve it from ChatGPT on your phone.

## What It Does

- **Cross-platform knowledge sync** — one database accessible from Claude Code, ChatGPT, Telegram, and any MCP-compatible client
- **MCP Server** — built-in Model Context Protocol server using streamable-http transport, so AI tools connect directly
- **REST API** — full CRUD + search endpoints for any integration
- **Keyword search** — Postgres full-text search across all entries
- **Semantic search ready** — pgvector + OpenAI embeddings infrastructure in place

## Tech Stack

- **Next.js 16** (App Router)
- **React 19**
- **TypeScript**
- **Supabase** (PostgreSQL + pgvector + Row Level Security)
- **MCP SDK** (@modelcontextprotocol/sdk v1.29.0)
- **Tailwind CSS 4**
- **Vercel** (deployment)

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/brain` | List entries with filters (project, type, tag, limit) |
| POST | `/api/brain` | Create a new entry |
| PATCH | `/api/brain?id=` | Update an entry |
| DELETE | `/api/brain?id=` | Delete an entry |
| POST | `/api/brain/search` | Keyword search |

### Safe Routes (filter sensitive entries)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/brain/safe` | List (excludes sensitive) |
| POST | `/api/brain/safe` | Create (strips sensitive tag) |
| POST | `/api/brain/safe/search` | Search (filters sensitive) |

## MCP Tools

The built-in MCP server exposes 5 tools for AI assistants:

- `brain_save` — Create an entry (title, content, type, tags, project)
- `brain_search` — Keyword search with optional filters
- `brain_list` — List entries with project/type/tag filters
- `brain_update` — Update an entry by ID
- `brain_delete` — Delete an entry by ID

## Entry Types

`note` · `decision` · `snippet` · `context` · `preference` · `reference`

## Setup

```bash
git clone https://github.com/noahgniffke-sys/brain.git
cd brain
npm install
cp .env.example .env  # fill in your keys
npm run dev
```

## MCP Client Configuration

Connect any MCP-compatible AI tool:

```json
{
  "mcpServers": {
    "brain": {
      "type": "http",
      "url": "https://your-deployment.vercel.app/mcp",
      "headers": {
        "x-api-key": "your-api-key"
      }
    }
  }
}
```

## Architecture

```
src/
├── app/
│   ├── api/brain/          # REST API routes (CRUD + search)
│   │   └── safe/           # Filtered routes for external access
│   ├── mcp/                # MCP server (streamable-http transport)
│   └── page.tsx            # Landing page
└── lib/
    ├── auth.ts             # API key authentication
    └── supabase.ts         # Database client
```

## License

Private project by Noah Gniffke.
