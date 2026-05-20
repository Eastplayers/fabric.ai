# Fabric AI v2 — Quick Onboarding

## For Claude Chat (new conversation)

```
Read docs/SPEC.md to understand the full system.
Read BUG_LOG.md for known issues.
I need help with: [your request]
```

## For Claude Code (new session)

```
Read CLAUDE.md, docs/SPEC.md, and BUG_LOG.md first.
Then: [your task with FR-ID reference]
```

## How to start the app

```bash
# Backend
cd C:\Ha\dloom\fabric-ai-v2\backend && node server.js

# Frontend (separate terminal)
cd C:\Ha\dloom\fabric-ai-v2\frontend && npm run dev
```

## Current stack

| Layer | Technology | Detail |
|-------|-----------|--------|
| Frontend | React 19 + Vite 8 | Port 5173 |
| Backend | Node.js + Express 4 | Port 3001 |
| Database | PostgreSQL (Neon) + pgvector | Serverless, SSL |
| AI extraction | Anthropic claude-sonnet-4-6 | PDF via document API; DOCX/XLSX via text |
| AI embeddings | Voyage AI voyage-3 | 1024-dim vectors |
| Auth | JWT (HS256, 7d expiry) + bcryptjs | |
| File watching | chokidar | Auto-ingest from watch folder |

## Key URLs

| URL | Purpose |
|-----|---------|
| http://localhost:5173 | Main app |
| http://localhost:5173/admin | Admin panel |
| http://localhost:3001/api/health | Backend health check |
| http://localhost:3001/api/admin/settings/sync/status | Sync progress |

## Environment

- `.env` at: `C:\Ha\dloom\.env`
- Required: `DATABASE_URL`, `JWT_SECRET`
- AI keys set via Admin UI → API Keys tab (stored in `settings` table)

## Project file map

```
fabric-ai-v2/
├── docs/SPEC.md              ← Full system specification (FR-IDs, data model, API)
├── BUG_LOG.md                ← All known bugs with status and root cause
├── PLAN.md                   ← Implementation plan (all phases complete)
├── ONBOARDING.md             ← This file
├── .claude/CLAUDE.md         ← Claude Code session rules
├── backend/
│   ├── server.js             ← Express app entry point
│   ├── database.js           ← DB setup, table migrations
│   ├── routes/
│   │   ├── admin.js          ← All admin endpoints (upload, sync, fabrics, mills)
│   │   ├── auth.js           ← Registration, login, JWT
│   │   ├── fabrics.js        ← Public fabric search endpoints
│   │   ├── mills.js          ← Mills directory endpoints
│   │   └── search.js         ← RAG chat endpoint
│   └── services/
│       ├── anthropic.js      ← Claude extraction + RAG (callWithRetry, document API)
│       ├── voyage.js         ← Voyage AI embeddings
│       ├── fileParser.js     ← PDF/DOCX/XLSX/PPTX parsing + readFileAsBase64
│       ├── fabricHelpers.js  ← mergeFields, detectChangedFields, buildFabricDescription
│       ├── fileHasher.js     ← MD5 hash, isAlreadyImported, logImport
│       └── folderWatcher.js  ← chokidar auto-import watcher
└── frontend/src/
    ├── pages/
    │   ├── AdminPage.jsx     ← Admin panel (8 tabs)
    │   ├── FabricsPage.jsx   ← Fabric library browse
    │   ├── SearchPage.jsx    ← RAG chat interface
    │   └── MillsPage.jsx     ← Mills directory
    └── components/           ← Shared UI components
```

## Current known issues

| Bug | Description | Status |
|-----|-------------|--------|
| BUG-006 | Stop button backend done; needs end-to-end verification | ⚠ Partial |
| BUG-007 | Changing watch folder path during active sync has no guard | 🔲 Open |

See `BUG_LOG.md` for full details and root causes.
