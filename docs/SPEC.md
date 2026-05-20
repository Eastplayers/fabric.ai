# SOFTWARE REQUIREMENTS SPECIFICATION
## Fabric AI — Intelligent Textile Sourcing Platform
### Version 2.2.0 | Revision D

---

**Document Number:** FAB-SRS-2024-001  
**Prepared by:** Engineering Team  
**Date:** 2026-05-11  
**Status:** APPROVED  
**Classification:** Internal — Confidential  

---

## TABLE OF CONTENTS

1. [Document Control](#1-document-control)
2. [System Overview](#2-system-overview)
3. [Stakeholders & User Roles](#3-stakeholders--user-roles)
4. [Functional Requirements](#4-functional-requirements)
5. [Non-Functional Requirements](#5-non-functional-requirements)
6. [Data Model](#6-data-model)
7. [API Specification](#7-api-specification)
8. [External Integrations](#8-external-integrations)
9. [Security Architecture](#9-security-architecture)
10. [Migration & Upgrade Path](#10-migration--upgrade-path)
11. [Testing Requirements](#11-testing-requirements)
12. [Deployment](#12-deployment)
13. [Known Issues & Technical Debt](#13-known-issues--technical-debt)
14. [Appendix A — Glossary](#appendix-a--glossary)
15. [Appendix B — Changelog](#appendix-b--changelog)

---

## 1. DOCUMENT CONTROL

### 1.1 Version History

| Version | Date       | Author            | Description                                    |
|---------|------------|-------------------|------------------------------------------------|
| 0.1.0   | 2024-01-15 | Engineering       | Initial draft — single-page concept             |
| 0.5.0   | 2024-03-01 | Engineering       | MVP scope locked: fabric search + chat          |
| 1.0.0   | 2024-06-01 | Engineering       | GA release: search, RAG chat, admin import      |
| 1.2.0   | 2024-09-15 | Engineering       | Mills directory, MillsPage UI                   |
| 1.5.0   | 2024-11-01 | Engineering       | Knowledge base, duplicate detection             |
| 1.8.0   | 2025-02-01 | Engineering       | Projects system, user auth, subscription plans  |
| 2.0.0   | 2026-05-11 | Engineering       | Data integrity: manual edit tracking, smart merge, updated-file detection, background sync, lock UI |
| 2.1.0   | 2026-05-11 | Engineering       | Bug fixes: BUG-001 (loading), BUG-002 (rate limiting + retry + isAlreadyImported), BUG-003–005 (multi-format parsing), BUG-006 (stop button), BUG-008 (FDS DOCX tables) |
| 2.2.0   | 2026-05-12 | Engineering       | Direct Anthropic API file parsing (BUG-009): PDF sent as native document blocks; DOCX restricted to text path (Anthropic API PDF-only) |

### 1.2 Purpose

This Software Requirements Specification (SRS) describes the functional and non-functional requirements for the Fabric AI platform (product code **fabric-ai-v2**). It follows the structure prescribed by IEEE Std 830-1998 and quality characteristics defined in ISO/IEC 25010:2011.

This document is the authoritative source for:
- System behavior visible to end users and administrators
- API contracts between frontend and backend
- Data integrity guarantees and migration rules
- Integration requirements with external AI providers
- Security and access control policies

### 1.3 Scope

**In scope:**
- Web application frontend (React SPA)
- REST API backend (Node.js/Express)
- PostgreSQL database with pgvector extension
- File import pipeline (PDF, DOCX, XLSX)
- AI extraction pipeline (Anthropic Claude)
- Vector embedding and semantic search (Voyage AI)
- RAG-based conversational interface
- Admin tooling (import, sync, duplicate detection, knowledge base)
- User authentication and project management

**Out of scope:**
- Mobile native applications
- Supplier-facing portals
- Automated procurement or ordering
- ERP/PLM integrations
- Pricing negotiation workflows

### 1.4 Definitions

| Term | Definition |
|------|-----------|
| Fabric | A single textile product record with physical and commercial attributes |
| Mill | A textile manufacturer (company entity) |
| Mill Location | A specific factory/country-of-origin record under a mill |
| COO | Country of Origin |
| GSM | Grams per Square Metre — fabric weight measurement |
| MOQ | Minimum Order Quantity |
| SMS | Sample Meterage Service — small-quantity sample orders |
| Bulk | Full production orders |
| Embedding | A 1024-dimensional vector representation of text for semantic search |
| IVFFlat | Inverted File with Flat Compression — approximate nearest-neighbour index type |
| RAG | Retrieval-Augmented Generation — AI answering augmented with retrieved context |
| Chunk | A segment of a knowledge document prepared for embedding |
| Lock / Manual Edit Lock | A per-field flag on a fabric record indicating admin has manually set that field and it should not be overwritten by AI re-sync |
| Smart Merge | The algorithm that blends AI-extracted fields with manually locked fields on file re-import |
| Updated File | A file with the same filename as a previously imported file but different content (new hash) |
| Duplicate Candidate | A pair of fabric or mill records flagged as potentially identical |
| Confidence Score | A 0.0–1.0 numeric score indicating duplicate likelihood |
| Knowledge File | An uploaded document (PDF/DOCX/MD) ingested into the RAG knowledge base |
| Project | A user's saved workspace containing chat history and saved fabrics |

### 1.5 References

| ID | Document |
|----|---------|
| REF-01 | IEEE Std 830-1998 — Recommended Practice for Software Requirements Specifications |
| REF-02 | ISO/IEC 25010:2011 — Systems and software Quality Requirements and Evaluation (SQuaRE) |
| REF-03 | Anthropic API Documentation — claude-sonnet-4-6 model |
| REF-04 | Voyage AI API Documentation — voyage-3 embedding model |
| REF-05 | pgvector GitHub Repository — PostgreSQL vector extension |
| REF-06 | Neon Serverless PostgreSQL Documentation |
| REF-07 | React Router v7 Documentation |
| REF-08 | chokidar File Watcher Documentation |

---

## 2. SYSTEM OVERVIEW

### 2.1 Product Vision

Fabric AI is an intelligent textile sourcing assistant that enables fashion designers, product developers, and sourcing teams to discover relevant fabrics through natural language conversation. The platform ingests supplier documents (PDFs, spreadsheets, Word files), extracts structured fabric data using large language models, and serves that data through a semantic search interface.

Key differentiators:
- **Natural language search** — "Find lightweight moisture-wicking fabrics under $4/yard" works as well as keyword search
- **Document-agnostic import** — Works with supplier PDFs, Excel price lists, and Word documents without manual data entry
- **Smart data preservation** — Admin manual edits are never overwritten by subsequent AI re-syncs
- **Supplier intelligence** — Mills directory with contact information, capabilities, and location context
- **Institutional knowledge** — Upload company documents (guidelines, standards, brand books) that augment AI answers

### 2.2 High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                         CLIENT TIER                                  │
│                                                                       │
│  ┌───────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │  SearchPage   │  │   MillsPage  │  │       AdminPage          │  │
│  │  (RAG Chat)   │  │ (Directory)  │  │  (8 management tabs)     │  │
│  └───────┬───────┘  └──────┬───────┘  └──────────┬───────────────┘  │
│          │                 │                       │                  │
│          └────────────────────────────────────────┘                  │
│                             │  Fetch / REST                          │
└─────────────────────────────┼───────────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────────┐
│                         API TIER (Node.js/Express)                   │
│                                                                       │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────────┐   │
│  │  auth.js     │  │  mills.js    │  │       admin.js           │   │
│  │  /api/auth   │  │  /api/mills  │  │   /api/admin/*           │   │
│  └──────────────┘  └──────────────┘  └──────────────────────────┘   │
│                                                                       │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────────┐   │
│  │ search.js    │  │ projects.js  │  │   middleware/auth.js      │   │
│  │ /api/search  │  │ /api/projects│  │   JWT verification        │   │
│  └──────────────┘  └──────────────┘  └──────────────────────────┘   │
│                                                                       │
│  Services Layer:                                                      │
│  ┌────────────┐ ┌──────────────┐ ┌────────────┐ ┌──────────────┐   │
│  │anthropic.js│ │  voyage.js   │ │fileParser.js│ │fabricHelpers │   │
│  │(extraction)│ │(embeddings)  │ │(PDF/DOCX/  │ │(merge,detect)│   │
│  └────────────┘ └──────────────┘ │ XLSX parse) │ └──────────────┘   │
│                                  └────────────┘                      │
│  ┌────────────────────────┐ ┌──────────────────────────────────┐    │
│  │    folderWatcher.js    │ │      knowledgeProcessor.js       │    │
│  │  (chokidar; auto-ingest│ │   (chunk, embed, store MD)       │    │
│  │  from watched folder)  │ │                                  │    │
│  └────────────────────────┘ └──────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────────┘
                              │
                              │  pg / SSL
┌─────────────────────────────▼───────────────────────────────────────┐
│                      DATA TIER (Neon PostgreSQL)                      │
│                                                                       │
│  Core: mills · mill_locations · fabrics (vector(1024))               │
│  Auth: users · settings                                               │
│  RAG:  knowledge_files · knowledge_chunks (vector(1024))              │
│  Admin: import_log · duplicate_candidates                             │
│  Projects: projects · project_messages · project_fabrics             │
│                                                                       │
│  Indexes: IVFFlat cosine (fabrics.embedding lists=100)               │
│           IVFFlat cosine (knowledge_chunks.embedding lists=50)        │
└─────────────────────────────────────────────────────────────────────┘
                              │
              ┌───────────────┼───────────────┐
              │               │               │
     ┌────────▼───┐  ┌───────▼────┐  ┌──────▼──────┐
     │  Anthropic  │  │  Voyage AI  │  │  File System│
     │  claude-    │  │  voyage-3   │  │  (uploads/) │
     │  sonnet-4-6 │  │  1024-dim  │  │             │
     └────────────┘  └────────────┘  └─────────────┘
```

### 2.3 Technology Stack

| Layer | Technology | Version | Purpose |
|-------|-----------|---------|---------|
| Frontend | React | 19.x | UI component framework |
| Frontend | Vite | 8.x | Build tool and dev server |
| Frontend | React Router | 7.x | Client-side routing |
| Backend | Node.js | 20.x LTS | JavaScript runtime |
| Backend | Express | 4.x | HTTP server framework |
| Backend | multer | 1.x | Multipart file upload handling |
| Backend | chokidar | 3.x | File system watcher |
| Backend | jsonwebtoken | 9.x | JWT generation and verification |
| Backend | bcryptjs | 2.x | Password hashing |
| Database | PostgreSQL | 16.x | Relational data store |
| Database | pgvector | 0.7.x | Vector similarity extension |
| Database | Neon | — | Serverless PostgreSQL host |
| AI | Anthropic | API v1 | claude-sonnet-4-6 for extraction + RAG |
| AI | Voyage AI | API v1 | voyage-3 1024-dim embeddings |
| Parsing | pdf-parse | 1.x | PDF text extraction |
| Parsing | mammoth | 1.x | DOCX text extraction |
| Parsing | xlsx | 0.18.x | Excel/CSV parsing |
| Parsing | marked | 5.x | Markdown rendering |

### 2.4 Deployment Environment

**Development:**
- Backend: `node server.js` on port 3001
- Frontend: `vite dev` on port 5173
- Database: Neon shared instance (DATABASE_URL via .env)

**Production (current):**
- Backend: Node.js process on Google Cloud Run or similar managed container
- Frontend: Static build served via CDN or same container
- Database: Neon serverless PostgreSQL with SSL enforced
- Environment: All secrets via environment variables (no .env files in production)

---

## 3. STAKEHOLDERS & USER ROLES

### 3.1 Stakeholder Summary

| Stakeholder | Role | Primary Concerns |
|-------------|------|-----------------|
| Textile Sourcing Manager | Primary end user | Fast fabric discovery, accurate data |
| Product Developer / Designer | End user | Natural language search, project saving |
| Admin / Data Manager | Platform administrator | Import accuracy, data quality, API keys |
| Company IT | Infra owner | Security, uptime, backup |
| Anthropic / Voyage | AI providers | API usage within rate limits |
| Textile Suppliers (indirect) | Data originators | Data accuracy, representation |

### 3.2 User Roles

#### 3.2.1 Unauthenticated Visitor
- Can view the login and registration pages
- Cannot access any data endpoints
- Cannot perform searches or view fabrics

#### 3.2.2 Authenticated User (Standard)
- Can perform fabric searches (semantic and faceted)
- Can engage in RAG-based chat conversations per project
- Can create, rename, and delete their own projects
- Can save and unsave fabrics to projects
- Can view the mills directory and fabric detail pages
- Cannot access admin routes
- Subscription plan stored in `users.subscription_plan` (future gating)

#### 3.2.3 Administrator
- All permissions of authenticated user
- Can access `/admin` route and all 8 admin tabs
- Can import fabric files (upload, folder watch, bulk sync)
- Can edit fabric records with per-field manual lock control
- Can manage mills (create, edit, merge)
- Can manage mill locations
- Can run duplicate detection scans and resolve duplicates
- Can upload and manage knowledge base documents
- Can configure system settings (watch folder, API keys)
- Can view import logs with action history

#### 3.2.4 Access Control Matrix

| Action | Unauthenticated | Authenticated | Administrator |
|--------|:-:|:-:|:-:|
| View login/register | ✓ | ✓ | ✓ |
| Search fabrics | ✗ | ✓ | ✓ |
| View mills directory | ✗ | ✓ | ✓ |
| Create/manage projects | ✗ | ✓ | ✓ |
| Chat (RAG) | ✗ | ✓ | ✓ |
| Admin: import files | ✗ | ✗ | ✓ |
| Admin: edit fabrics | ✗ | ✗ | ✓ |
| Admin: manage mills | ✗ | ✗ | ✓ |
| Admin: knowledge base | ✗ | ✗ | ✓ |
| Admin: settings | ✗ | ✗ | ✓ |
| Admin: duplicates | ✗ | ✗ | ✓ |

**Implementation note:** Admin access is determined by checking the authenticated user's email against a hard-coded allowlist defined in `ADMIN_EMAILS` (environment variable or code constant). The auth middleware (`middleware/auth.js`) validates the JWT and populates `req.user`; admin-only routes apply an additional `requireAdmin` middleware check.

---

## 4. FUNCTIONAL REQUIREMENTS

### 4.1 User Authentication

#### FR-001 User Registration
- The system SHALL allow new users to register with an email address and password.
- The system SHALL reject registrations from free/consumer email domains including but not limited to: gmail.com, yahoo.com, hotmail.com, outlook.com, icloud.com, aol.com, msn.com, live.com, me.com, mac.com, protonmail.com.
- The system SHALL hash passwords using bcrypt with a minimum cost factor of 10 before storage.
- The system SHALL return a JWT upon successful registration.
- The system SHALL return HTTP 400 with a descriptive error message for invalid registrations.
- The system SHALL store `subscription_plan = 'free'` by default for new users.

#### FR-002 User Login
- The system SHALL authenticate users with email and password.
- The system SHALL return a signed JWT valid for 7 days upon successful authentication.
- The system SHALL return HTTP 401 for invalid credentials.
- The system SHALL NOT reveal whether the email or the password was incorrect (generic error message).

#### FR-003 JWT Authorization
- All non-public API routes SHALL require a valid JWT in the `Authorization: Bearer <token>` header.
- The system SHALL return HTTP 401 for missing or malformed tokens.
- The system SHALL return HTTP 401 for expired tokens.
- The decoded JWT payload SHALL contain `{ id, email }` accessible as `req.user`.

#### FR-004 Password Security
- Passwords SHALL be stored as bcrypt hashes only. Plain-text passwords SHALL never be persisted.
- The system SHALL NOT provide password reset functionality (v2.0.0 scope; see §13).

### 4.2 Fabric Search

#### FR-010 Semantic Text Search
- The system SHALL accept a natural language query and return semantically relevant fabrics.
- The system SHALL embed the query using the Voyage AI voyage-3 model (1024 dimensions).
- The system SHALL retrieve the top 20 fabrics by cosine similarity against stored embeddings using the IVFFlat index.
- The system SHALL join fabric results with their associated mill and location data.
- If no Voyage API key is configured, the system SHALL fall back to a keyword-based ILIKE search across `article_no`, `fabric_type`, `content`, and `certifications`.

#### FR-011 Faceted Filters
- The system SHALL support optional filter parameters: `millId`, `coo`, `fabric_type`, `content`, `weight_gsm`, `certifications`, `finish`.
- Filters SHALL be applied as WHERE clauses in addition to semantic ranking.
- Multiple filter values for the same parameter SHALL be combined with OR logic.
- Filter parameters SHALL be ignored if empty or absent.

#### FR-012 Search Result Structure
- Each search result SHALL include: fabric fields, mill name, mill initials, COO, country flag, `manually_edited_fields` array.
- Results SHALL be ordered by semantic similarity (descending) when using vector search.
- The system SHALL return a maximum of 20 results per search query.

#### FR-013 Filter Enumeration
- The system SHALL provide an endpoint to list all distinct values for: mill, COO, fabric type, content, GSM, certification, finish.
- These values SHALL be derived from the live `fabrics` table joined with `mills` and `mill_locations`.
- The response SHALL be used to populate search filter dropdowns in the frontend.

### 4.3 RAG Chat

#### FR-020 Project-Scoped Conversation
- Each chat conversation SHALL be scoped to a Project (`project_id`).
- Chat history SHALL be persisted to `project_messages` across sessions.
- The system SHALL load and include the last N messages as context for each new query (N configurable, currently all messages in project).

#### FR-021 Fabric Context Retrieval
- Before generating a response, the system SHALL embed the user's query and retrieve the top 20 fabrics by cosine similarity.
- Retrieved fabrics SHALL be formatted as structured context blocks and injected into the Claude prompt.
- The `matched_fabric_ids` of each assistant message SHALL be stored in `project_messages`.

#### FR-022 Knowledge Base Context
- The system SHALL retrieve the top 5 knowledge chunks by cosine similarity to the user query.
- If at least one knowledge chunk is retrieved, it SHALL be appended to the Claude prompt under a "Company Knowledge" heading.
- The `used_knowledge` boolean SHALL be set to TRUE in `project_messages` when knowledge chunks are used.

#### FR-023 Claude Response Generation
- The system SHALL send a structured prompt to Claude claude-sonnet-4-6 with: system role definition, fabric context, knowledge context (if available), and conversation history.
- The system message SHALL instruct Claude to act as a specialist textile sourcing assistant.
- The system SHALL return the assistant's text response to the frontend in real-time (or as a single JSON response).
- The assistant response SHALL be persisted to `project_messages` with `role = 'assistant'`.

#### FR-024 Message Persistence
- All user messages SHALL be saved to `project_messages` before the AI response is generated.
- All assistant messages SHALL be saved to `project_messages` after the AI response is received.
- Messages SHALL include: `role`, `content`, `matched_fabric_ids`, `used_knowledge`, `created_at`.

### 4.4 Projects

#### FR-030 Project CRUD
- Authenticated users SHALL be able to create projects with a name and optional description.
- Authenticated users SHALL be able to list all their own projects.
- Authenticated users SHALL be able to retrieve a single project with all its messages and saved fabrics.
- Authenticated users SHALL be able to update a project's name and description.
- Authenticated users SHALL be able to delete their own projects (cascade deletes messages and saved fabrics).
- Users SHALL NOT be able to access or modify other users' projects.

#### FR-031 Fabric Saving to Projects
- Authenticated users SHALL be able to save a fabric to a project with optional notes.
- Authenticated users SHALL be able to remove a saved fabric from a project.
- A fabric SHALL NOT be saveable to the same project twice (enforced by UNIQUE constraint).

#### FR-032 Project Fabric Retrieval
- The system SHALL return saved fabrics with their full fabric data, mill name, COO, and flag when fetching a project.
- Saved fabrics SHALL include the `notes` field set at save time.

### 4.5 Mills Directory

#### FR-040 Mill Listing
- The system SHALL return all mills with their associated locations.
- Each mill SHALL include: `id`, `company_name`, `initials`, `website`, `contact_email`, `address`, `city`, `country`, `phone`, `contact_person`, `contact_title`, `created_at`.
- Each location SHALL include: `id`, `coo`, `country_flag`, `lead_time_sms`, `lead_time_bulk`, `moq_yards`, `price_from`, `capabilities`, `certifications`, `address`, `city`, `phone`, `contact_person`, `contact_email`, `additional_notes`, `created_at`.
- The response SHALL be structured as an array of mill objects, each with a `locations` array.

#### FR-041 Mill Detail
- The frontend SHALL display a modal (`MillDetailModal`) with full mill information.
- Contact information SHALL be sourced from the mill record first; if absent, from the mill's primary location.
- The modal SHALL display: company overview, contact details, all locations with capabilities.

#### FR-042 Mill Search & Filter
- The frontend SHALL support filtering mills by country (COO), capability, and certification.
- The frontend SHALL support free-text search across company name, capabilities, and certifications.
- Filter and search operations SHALL be performed client-side on the full dataset.

#### FR-043 Mill View Modes
- The frontend SHALL support both List view and Grid/Card view for the mills directory.
- The user's view preference SHALL persist during the session.

### 4.6 Admin: Fabric Import

#### FR-050 Manual File Upload
- Administrators SHALL be able to upload individual files (PDF, DOCX, XLSX) via the admin UI.
- The system SHALL enforce a 50 MB per-file size limit.
- The system SHALL compute an MD5 hash of the uploaded file.
- If the hash matches an existing `import_log` entry, the system SHALL return `{ skipped: true, reason: 'duplicate' }` and delete the temporary file.
- If the filename matches an existing `import_log` entry but with a different hash (updated file), the system SHALL run the merge path (see §FR-055).
- For new files, the system SHALL run the insert path (see §FR-056).

#### FR-051 File Parsing

**PDF (primary path — document API):**
- PDF files SHALL be read as base64 and sent directly to the Anthropic Claude API as native `document` blocks.
- Claude receives the original PDF with full layout, tables, and formatting intact — no local text extraction.
- The system SHALL NOT use `pdf-parse` for fabric datasheets; `pdf-parse` may still be used for knowledge base ingestion.

**DOCX (text path — mammoth + XML extraction):**
- DOCX files SHALL be parsed using `mammoth` to extract paragraph and heading text.
- Additionally, table content SHALL be extracted from `word/document.xml` via JSZip (`extractDocxTables()`).
- The table extractor handles 4-column FDS layout (col0=label, col1=value, col2=label, col3=value), 2-column pairs, and merged-cell section headers.
- Table text is appended to body text with `--- TABLES ---` separator.
- Note: The Anthropic document API does NOT support DOCX (only PDF). DOCX must always use this text path.

**XLSX (local parser — 3-format detection):**
- XLSX files SHALL be parsed using the `xlsx` library.
- The system SHALL detect the sheet format via `detectXlsxFormat()`:
  - `houdini` — col A = sequential integers, col B = field label, col C/D = value → `parseHoudiniFormat()`
  - `vertical-kv` — col A = text label, col B = sub-label (optional), col C = value → `parseVerticalKvFormat()`
  - `default` — regular multi-column table → `parseDefaultXlsx()`
- All sheets SHALL be parsed and joined with `\n\n---\n\n` separators.

**PPTX:**
- PPTX files SHALL have text extracted from all slides via JSZip + XML parsing.

**Unsupported formats** SHALL throw `Error: Unsupported file type: <ext>`.

#### FR-052 AI Data Extraction
- The system SHALL extract structured data using `extractFabricData(rawText, filename, filePath)` in `backend/services/anthropic.js`.
- **PDF path (document API):** When `filePath` is provided and the file is a `.pdf`, the raw file SHALL be sent to Claude as a native `document` block (base64, `media_type: application/pdf`). No local text extraction.
- **DOCX/XLSX/PPTX path (text):** The pre-parsed `rawText` SHALL be included in a plain text prompt (truncated to 8000 chars).
- Both paths SHALL request the following fields in JSON: `company_name`, `coo`, `article_no`, `fabric_type`, `content`, `weight_gsm`, `width_inches`, `construction`, `finish`, `shrinkage`, `dye_method`, `bulk_moq_yards`, `bulk_moq_order`, `bulk_price_usd`, `bulk_lead_time`, `sms_moq_yards`, `sms_price_usd`, `sms_lead_time`, `sms_upcharge`, `certifications`, `care_instructions`, `additional_comments`.
- The document API path SHALL additionally request `is_datasheet` (boolean) and `confidence` (0–1) fields.
- The system SHALL set `max_tokens = 1500` for extraction requests.
- The extraction prompt SHALL include field mapping aliases (e.g. `Item Number` → `article_no`), unit conversion hints (cm width → inches), composition abbreviations (rNY = Recycled Nylon), and filename-based company name fallback.
- The system SHALL use exponential backoff retry on Anthropic 429 rate-limit errors: delays of 2s, 4s, 8s (up to 3 retries) via `callWithRetry()`.
- If `is_datasheet = false` (document API path only), the system SHALL throw `EMPTY_TEMPLATE` and skip the record.
- If fewer than 2 of 5 key fields (`article_no`, `content`, `weight_gsm`, `fabric_type`, `company_name`) are non-empty, the system SHALL throw `EMPTY_TEMPLATE` and skip the record.
- If Claude returns invalid JSON, the system SHALL throw and the file SHALL be logged as an error.

#### FR-053 Mill and Location Resolution
- After extraction, the system SHALL look up the mill by `company_name` (case-insensitive).
- If no mill exists, the system SHALL create one with auto-generated initials (first letter of each word, up to 4 characters, uppercased).
- The system SHALL look up the mill location by `millId + coo` (case-insensitive).
- If no location exists, the system SHALL create one.

#### FR-054 Embedding Generation
- After fabric insertion or update, the system SHALL create a text embedding for the fabric.
- For new fabrics, the embedding input SHALL be the raw extracted text (truncated to 4000 characters).
- For updated fabrics where embedding-relevant fields changed, the embedding input SHALL be the `buildFabricDescription()` output.
- Embedding-relevant fields are: `content`, `fabric_type`, `weight_gsm`, `finish`, `construction`, `certifications`.
- The embedding SHALL be stored as a `vector(1024)` in `fabrics.embedding`.
- A 100ms delay SHALL be inserted before each Voyage API call to avoid rate limiting.

#### FR-055 Updated File Merge Path
- When a file shares a name with a previous import but has different content (new hash):
  1. Extract data from the new file via Claude.
  2. Resolve mill and location.
  3. Look up existing fabric by `article_no` + `location_id` (case-insensitive article_no match).
  4. If existing fabric found, call `mergeFields(existing, aiData)`:
     - For each of the 20 FABRIC_FIELDS:
       - If the field is in `existing.manually_edited_fields` AND `existing[field]` is non-empty → keep existing value (manual lock wins)
       - Else if the AI-extracted value is non-empty → use AI value
       - Else keep existing value
  5. UPDATE the fabric with the merged values, new `source_file_hash`, `last_ai_sync = NOW()`.
  6. If any embedding-relevant fields changed (detected via `detectChangedFields`), generate new embedding and UPDATE.
  7. Call `insertImportLog()` with `action = 'updated'`, `manualFieldsKept = keptCount`.
- If no existing fabric is found for the article_no + location combination, fall through to insert path.

#### FR-056 New File Insert Path
- For files with no prior import history:
  1. Call `logImport()` with status `'processing'`.
  2. Insert new fabric row with all extracted fields plus `source_file_hash`, `last_ai_sync = NOW()`.
  3. Generate embedding from raw text.
  4. Call `logImport()` with status `'success'`, `action = 'imported'`, `fabricId`.

#### FR-057 Import Log
- Every import attempt SHALL create or update a row in `import_log`.
- The `import_log` table SHALL store: `file_name`, `file_path`, `file_hash`, `status` (pending/processing/success/error/skipped), `fabric_id`, `error_message`, `action` (imported/updated/skipped), `manual_fields_kept`, `imported_at`.
- The `file_hash` column SHALL be UNIQUE; duplicate-hash imports trigger ON CONFLICT UPDATE for same-run status updates.
- Updated-file imports (new hash, same filename) SHALL use plain INSERT (no ON CONFLICT) to preserve full history.

### 4.7 Admin: Folder Watcher

#### FR-060 Watch Folder Configuration
- Administrators SHALL be able to configure a watch folder path in system settings.
- The path SHALL be stored in the `settings` table with key `watch_folder`.
- The system SHALL start the watcher on server startup if a watch folder is configured.

#### FR-061 Automatic File Detection
- The folder watcher SHALL use chokidar to monitor the configured folder and all subdirectories.
- The watcher SHALL process files with extensions `.pdf`, `.docx`, `.xlsx`.
- The watcher SHALL process both existing files (`ignoreInitial: false`) and new files added after startup.
- The watcher SHALL wait for files to stabilize before processing (`awaitWriteFinish: { stabilityThreshold: 1000 }`).

#### FR-062 Watcher Import Logic
- For each detected file, the watcher SHALL follow the same import logic as manual upload:
  - Hash check → skip if already imported
  - Updated file detection → merge path
  - New file → insert path
- The watcher SHALL log all errors to console without crashing.

#### FR-063 Watcher State Control
- Administrators SHALL be able to start and stop the watcher from the admin UI.
- The API SHALL expose `GET /settings/watcher/status` returning `{ active: boolean, folder: string }`.
- The API SHALL expose `POST /settings/watcher/start` and `POST /settings/watcher/stop`.

### 4.8 Admin: Bulk Sync

#### FR-065 Background Bulk Sync
- Administrators SHALL be able to trigger a bulk re-sync of all files in the watch folder.
- The sync SHALL run as a background process; the HTTP POST SHALL return `{ started: true }` immediately without waiting.
- If a sync is already running, the API SHALL return `{ alreadyRunning: true }`.
- If no watch folder is configured, the API SHALL return HTTP 400.
- **Rate limiting:** A 1300ms delay SHALL be inserted between each file that reaches the API call stage (~46 req/min, safely under Anthropic's 50/min limit). Files skipped via hash check bypass this delay.
- **Retry on 429:** All Anthropic API calls SHALL be wrapped in `callWithRetry()` with exponential backoff (2s, 4s, 8s; up to 3 retries). Per-retry hits are tracked in `syncState.rateLimitHits`.
- **Stop signal:** `POST /settings/sync/stop` SHALL immediately set `syncState.running = false`. The sync loop checks this flag before processing each file and before each inter-file delay; the sync halts within at most one in-flight file.
- **isAlreadyImported:** The hash check SHALL return `true` ONLY for rows with `status = 'success'`. Files with `status = 'error'` or `'processing'` SHALL be retried on next sync.

#### FR-066 Sync Progress Tracking
- The system SHALL maintain a module-level `syncState` singleton tracking: `running`, `done`, `total`, `processed`, `skipped`, `currentFile`, `errors[]`, `startedAt`, `finishedAt`, `rateLimitHits`.
- The API SHALL expose `GET /settings/sync/status` returning the current `syncState` plus `rateLimitHits` from `getRateLimitHits()`.
- The frontend SHALL poll this endpoint every 2 seconds while a sync is running.
- On page load, if `syncState.running` is true, the frontend SHALL immediately resume polling.
- The frontend SHALL display "⚠ N rate limit retries" when `rateLimitHits > 0`.

#### FR-067 Per-File Timeout
- Each file's processing steps SHALL be wrapped in a 30-second timeout:
  - `parseFile()` → 30s timeout
  - `extractFabricData()` → 30s timeout
  - `createEmbedding()` → 30s timeout
- If a timeout fires, the file SHALL be logged as an error and processing SHALL continue with the next file.

#### FR-068 API Key Validation at Sync Start
- Before processing files, the sync SHALL verify that the Anthropic API key is set.
- The sync SHALL log a warning if the Voyage AI API key is absent (embeddings will be skipped).
- If the Anthropic key is missing, the sync SHALL abort with an error logged to `syncState.errors`.

### 4.9 Admin: Fabric Management

#### FR-070 Fabric Listing
- The admin SHALL be able to list all fabrics with pagination and search.
- The listing SHALL include: fabric fields, mill name, mill initials, COO, `manually_edited_fields`, `source_file`, `last_ai_sync`.
- Fabrics SHALL support inline search by article number or fabric type.

#### FR-071 Fabric Edit with Lock Control
- Administrators SHALL be able to edit any fabric field via the `FabricEditModal`.
- The modal SHALL display a 🔒/🔓 toggle button next to each field.
- 🔒 (locked) indicates the field is in `manually_edited_fields`; the field WILL NOT be overwritten by future AI re-syncs.
- 🔓 (unlocked) indicates the field is not locked; AI re-syncs MAY overwrite it.
- Clicking a lock icon SHALL toggle that field's lock status within the modal.
- A "Clear all locks" button SHALL remove all locks for the fabric.
- On save, the PUT request SHALL include `manually_edited_fields: [...locks]`.

#### FR-072 Lock Propagation on Save
- The PUT `/fabrics/:id` endpoint SHALL:
  1. Fetch the existing fabric from the database.
  2. Identify which fields in the request body actually changed (via `detectChangedFields`).
  3. Compute the new lock set: union of `req.body.manually_edited_fields` (sent locks) and `changedFields` (newly changed fields that should be auto-locked).
  4. Store the new lock set in `manually_edited_fields`.
  5. If any EMBED_FIELDS changed, generate a new embedding and update `fabrics.embedding`.
  6. Return the updated fabric.

#### FR-073 Manual Edit Badge
- In the fabrics list, any fabric with `manually_edited_fields.length > 0` SHALL display a purple badge: "✏ N edits".
- The badge title (tooltip) SHALL list the locked field names.

#### FR-074 Fabric Delete
- Administrators SHALL be able to delete a fabric record.
- Deletion SHALL be immediate and permanent (no soft delete).
- The associated `import_log` row SHALL NOT be deleted (preserving import history).

### 4.10 Admin: Mill Management

#### FR-080 Mill CRUD
- Administrators SHALL be able to create mills with: company_name, initials, website, contact_email, address, city, country, phone, contact_person, contact_title.
- Administrators SHALL be able to update any mill field.
- Administrators SHALL be able to delete a mill (CASCADE deletes locations and fabrics).

#### FR-081 Location Management
- Each mill SHALL support multiple locations (countries of origin).
- Administrators SHALL be able to create, update, and delete mill locations.
- Each location SHALL support: coo, country_flag, lead_time_sms, lead_time_bulk, moq_yards, price_from, capabilities, certifications, address, city, phone, contact_person, contact_email, additional_notes.

#### FR-082 Mill Merge
- Administrators SHALL be able to merge two mills (typically from a duplicate detection resolution).
- The merge SHALL transfer all locations and fabrics from the source mill to the target mill.
- The source mill SHALL be deleted after merge.

### 4.11 Admin: Duplicate Detection

#### FR-085 Fabric Duplicate Scan
- The system SHALL implement a rule-based duplicate detection algorithm for fabrics.
- All four HARD RULES must pass for a fabric pair to be considered:
  1. **Article match:** Levenshtein distance between normalized article numbers < 2
  2. **Fabric type match:** Normalized fabric type strings are equal (after removing parentheticals, filler words, punctuation)
  3. **Content match:** Normalized fiber content strings are equal (after removing non-alphanumeric/% characters)
  4. **GSM match:** Parsed weights within ±5% of each other
- Base confidence for any passing pair is 0.60.
- Confidence boosters:
  - +0.20 if article numbers are identical (edit distance = 0)
  - +0.10 if same mill (case-insensitive)
  - +0.05 if same COO
  - +0.10 if prices within ±10%
  - +0.10 if finish strings are equal and non-empty/non-"n/a"
- Maximum confidence is capped at 1.0.
- Confidence labels: ≥ 0.91 = "Near-certain duplicate"; ≥ 0.80 = "Likely duplicate"; < 0.80 = "Possible duplicate".

#### FR-086 Mill Duplicate Scan
- The scan SHALL also detect mills with identical company names (case-insensitive) and record them with confidence = 0.99 and label "Near-certain duplicate: Same company name".

#### FR-087 Duplicate Candidate Storage
- Detected pairs SHALL be stored in `duplicate_candidates` with: `type` (fabric/mill), `entity_a_id`, `entity_b_id`, `confidence`, `reason`, `status = 'pending'`.
- Re-scanning SHALL skip pairs already recorded in `duplicate_candidates`.

#### FR-088 Duplicate Resolution
- Administrators SHALL be able to resolve duplicate candidates as:
  - `merged` — the two records were merged
  - `not_duplicate` — the pair was reviewed and determined to be distinct
  - `ignored` — the pair was dismissed without review
- Resolution SHALL update `status`, `resolution`, and `resolved_at` in `duplicate_candidates`.

### 4.12 Admin: Knowledge Base

#### FR-090 Knowledge File Upload
- Administrators SHALL be able to upload documents (PDF, DOCX, MD) to the knowledge base.
- The system SHALL compute a hash and reject duplicate files.
- The system SHALL save the file to the server filesystem and convert it to Markdown.
- The system SHALL split the Markdown into chunks (configurable size, default ~500 tokens per chunk).
- Each chunk SHALL be embedded via Voyage AI and stored in `knowledge_chunks`.

#### FR-091 Knowledge File Listing
- The admin SHALL be able to list all knowledge files with: original filename, title, description, category, chunk count, status, upload date.

#### FR-092 Knowledge File Deletion
- Administrators SHALL be able to delete knowledge files (CASCADE deletes all associated chunks).

#### FR-093 Knowledge RAG Integration
- During chat, the top 5 most relevant knowledge chunks SHALL be retrieved for each user query.
- Knowledge chunks SHALL be retrieved via cosine similarity using the IVFFlat index on `knowledge_chunks.embedding`.
- Retrieved chunks SHALL be included in the Claude prompt as supplementary context.

### 4.13 Admin: Settings

#### FR-094 API Key Configuration
- Administrators SHALL be able to set and update the Anthropic API key.
- Administrators SHALL be able to set and update the Voyage AI API key.
- API keys SHALL be stored in the `settings` table (key-value pairs).
- API keys SHALL never be returned in full in API responses (masked or omitted).

#### FR-095 Watch Folder Configuration
- Administrators SHALL be able to set the watch folder path.
- The path SHALL be validated to exist on the server filesystem.
- Changing the watch folder SHALL restart the chokidar watcher.

#### FR-096 Import Log Visibility
- The admin FTP/import tab SHALL display the full `import_log` table.
- Each row SHALL show: filename, status (color-coded), action badge (imported=green, updated=blue, skipped=gray, error=red), manual fields kept count with tooltip, import date.

---

## 5. NON-FUNCTIONAL REQUIREMENTS

### 5.1 Performance (ISO/IEC 25010: Performance Efficiency)

#### NFR-001 Search Response Time
- Semantic search requests SHALL complete in ≤ 2 seconds under normal load (≤ 10 concurrent users).
- Keyword fallback search SHALL complete in ≤ 500ms.

#### NFR-002 Chat Response Time
- The first token of the Claude response SHALL be delivered within ≤ 8 seconds.
- Full response including context retrieval SHALL complete within ≤ 15 seconds.

#### NFR-003 File Import Throughput
- Single-file upload and processing SHALL complete within ≤ 45 seconds for files up to 10 MB.
- The background bulk sync SHALL process at least 20 files per minute under normal network conditions.

#### NFR-004 Embedding Generation
- Voyage AI embedding calls SHALL complete within ≤ 5 seconds per call.
- The 100ms inter-call delay SHALL prevent rate limit errors under normal import volumes.

#### NFR-005 Database Query Performance
- All non-vector SQL queries (CRUD operations) SHALL execute in ≤ 100ms.
- Vector similarity queries (cosine search over fabrics) SHALL complete in ≤ 500ms for up to 10,000 fabric records with the IVFFlat index.

#### NFR-006 Cold Start Tolerance
- The application SHALL handle Neon PostgreSQL cold start delays of up to 30 seconds.
- Health check endpoints SHALL retry with backoff during cold start.

### 5.2 Scalability (ISO/IEC 25010: Performance Efficiency)

#### NFR-010 Fabric Catalog Scale
- The system SHALL maintain query performance for up to 50,000 fabric records.
- The IVFFlat index with `lists = 100` is appropriate for this scale; re-indexing guidance is provided in §13.

#### NFR-011 Concurrent Users
- The system SHALL support at least 50 concurrent authenticated users without degradation.
- The Node.js event loop SHALL handle concurrent requests without blocking (all DB/API operations are async).

#### NFR-012 Knowledge Base Scale
- The system SHALL support up to 500 knowledge files with up to 50,000 total knowledge chunks.
- The IVFFlat index with `lists = 50` is appropriate for this chunk volume.

### 5.3 Security (ISO/IEC 25010: Security)

#### NFR-020 Authentication Strength
- All JWT tokens SHALL use HS256 algorithm with a minimum 256-bit secret.
- Tokens SHALL expire after 7 days.
- Passwords SHALL be hashed with bcrypt at cost factor ≥ 10.

#### NFR-021 API Security
- All non-public endpoints SHALL require JWT authentication.
- Admin endpoints SHALL require additional admin role verification.
- File uploads SHALL be validated for MIME type (server-side) in addition to extension.
- Uploaded files SHALL be stored with multer-generated random names (not original filenames) to prevent path traversal.

#### NFR-022 Data Privacy
- API keys stored in `settings` SHALL NOT be returned in API responses to clients.
- User passwords SHALL never appear in logs, API responses, or error messages.

#### NFR-023 Injection Prevention
- All database queries SHALL use parameterized statements (pg library `$1, $2, ...` syntax).
- No dynamic SQL string concatenation SHALL be used with user-supplied input.

#### NFR-024 CORS Policy
- The Express server SHALL configure CORS to allow the frontend origin only.
- In development, `*` may be used; in production, the specific frontend domain SHALL be specified.

#### NFR-025 Domain Blocklist
- Registration SHALL enforce a server-side blocklist of consumer email domains.
- The blocklist SHALL be maintained in code and not configurable by end users.

### 5.4 Data Integrity (ISO/IEC 25010: Reliability)

#### NFR-030 Manual Edit Preservation
- The smart merge algorithm SHALL NEVER overwrite a fabric field that appears in `manually_edited_fields` unless the admin explicitly removes it from the lock set.
- This guarantee APPLIES to: folder watcher auto-imports, manual file uploads, and bulk sync operations.

#### NFR-031 Duplicate File Prevention
- No file with an MD5 hash matching a previously processed file SHALL be processed again (de-duplication at hash level).
- Files with the same name but different content (updated files) SHALL be processed via the merge path, not silently skipped.

#### NFR-032 Import Atomicity
- If any step of fabric insertion fails (parse, extraction, DB insert), the system SHALL log the error and NOT create a partial record.
- Transaction-level atomicity is currently not enforced; each step is individually committed (see §13 Known Issues).

#### NFR-033 Embedding Consistency
- Every fabric record that has sufficient text content SHALL have a non-null embedding.
- After any edit that changes embedding-relevant fields, the embedding SHALL be regenerated within the same request lifecycle.

#### NFR-034 Foreign Key Integrity
- `fabrics.location_id` → `mill_locations.id` (ON DELETE CASCADE)
- `mill_locations.mill_id` → `mills.id` (ON DELETE CASCADE)
- `project_messages.project_id` → `projects.id` (ON DELETE CASCADE)
- `project_fabrics.project_id` → `projects.id` (ON DELETE CASCADE)
- `project_fabrics.fabric_id` → `fabrics.id` (ON DELETE CASCADE)
- `knowledge_chunks.file_id` → `knowledge_files.id` (ON DELETE CASCADE)

### 5.5 Reliability (ISO/IEC 25010: Reliability)

#### NFR-040 Error Isolation
- An import error for one file SHALL NOT prevent processing of subsequent files in a bulk sync.
- Watcher errors SHALL be logged without crashing the watcher process.

#### NFR-041 Graceful Degradation
- If the Voyage AI API key is absent or the API is unavailable, fabric import SHALL proceed without embedding (null embedding stored).
- Keyword search fallback SHALL activate automatically when vector search is unavailable.
- If the Anthropic API is unavailable during chat, the system SHALL return an error to the user rather than returning empty/hallucinated responses.

#### NFR-042 Logging
- All import events SHALL be logged to console with `[watcher]` or `[sync]` prefixes.
- All Voyage API errors SHALL be logged as warnings (not fatal errors).
- All Anthropic API errors SHALL be logged as errors.

---

## 6. DATA MODEL

### 6.1 Entity-Relationship Overview

```
settings (key → value)

users ──────────────── projects ─────── project_messages
  id                     id               id
  email                  user_id ────┘    project_id ──┐
  password_hash          name             role          │
  subscription_plan      description      content       │
  created_at             created_at       matched_ids   │
                         updated_at       used_knowledge│
                                          created_at    │
                                                        │
              project_fabrics ────────────────────────── ┘
                  id
                  project_id ────────────────────── projects
                  fabric_id ──────────────────────── fabrics
                  notes
                  saved_at

mills ──────────── mill_locations ─────── fabrics
  id               id                      id
  company_name     mill_id ────────┘        location_id ──┘
  initials         coo                      article_no
  website          country_flag             fabric_type
  contact_email    lead_time_sms            content
  address          lead_time_bulk           weight_gsm
  city             moq_yards                width_inches
  country          price_from               construction
  phone            capabilities             finish
  contact_person   certifications           shrinkage
  contact_title    address                  dye_method
  created_at       city                     bulk_moq_yards
                   phone                    bulk_moq_order
                   contact_person           bulk_price_usd
                   contact_email            bulk_lead_time
                   additional_notes         sms_moq_yards
                   created_at               sms_price_usd
                                            sms_lead_time
                                            sms_upcharge
                                            certifications
                                            care_instructions
                                            additional_comments
                                            raw_text
                                            source_file
                                            source_file_hash
                                            embedding vector(1024)
                                            manually_edited_fields TEXT[]
                                            last_ai_sync
                                            imported_at

import_log                            knowledge_files ── knowledge_chunks
  id                                    id                id
  file_name                             original_filename file_id ──┘
  file_path                             md_filename       chunk_index
  file_hash (UNIQUE)                    md_path           content
  status                                file_hash (UNQ)   embedding vector(1024)
  error_message                         title             created_at
  fabric_id                             description
  action                                category
  manual_fields_kept                    chunk_count
  imported_at                           status
                                        uploaded_at

duplicate_candidates
  id
  type (fabric | mill)
  entity_a_id
  entity_b_id
  confidence REAL
  reason TEXT
  status (pending | merged | not_duplicate | ignored)
  resolution TEXT
  resolved_at
  created_at
```

### 6.2 Table Specifications

#### 6.2.1 `settings`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| key | TEXT | PRIMARY KEY | Setting identifier |
| value | TEXT | | Setting value |
| updated_at | TIMESTAMPTZ | DEFAULT NOW() | Last update time |

Known keys: `anthropic_api_key`, `voyage_api_key`, `watch_folder`

#### 6.2.2 `users`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | Auto-increment ID |
| email | TEXT | UNIQUE NOT NULL | Login identifier |
| password_hash | TEXT | NOT NULL | bcrypt hash |
| subscription_plan | TEXT | DEFAULT 'free' | Subscription tier |
| created_at | TIMESTAMPTZ | DEFAULT NOW() | Registration time |

#### 6.2.3 `mills`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| company_name | TEXT | NOT NULL | Full company name |
| initials | TEXT | | Short code (≤4 chars) |
| website | TEXT | | Company URL |
| contact_email | TEXT | | Primary email |
| address | TEXT | | Street address |
| city | TEXT | | City |
| country | TEXT | | Country |
| phone | TEXT | | Phone number |
| contact_person | TEXT | | Primary contact name |
| contact_title | TEXT | | Contact job title |
| created_at | TIMESTAMPTZ | DEFAULT NOW() | |

#### 6.2.4 `mill_locations`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| mill_id | INTEGER | FK→mills(id) CASCADE | Parent mill |
| coo | TEXT | NOT NULL | Country of origin |
| country_flag | TEXT | | Emoji flag |
| lead_time_sms | TEXT | | SMS sample lead time |
| lead_time_bulk | TEXT | | Bulk production lead time |
| moq_yards | TEXT | | Minimum order quantity (yards) |
| price_from | TEXT | | Starting price per yard |
| capabilities | TEXT | | Comma-separated capability tags |
| certifications | TEXT | | Comma-separated certifications |
| address | TEXT | | Factory address |
| city | TEXT | | Factory city |
| phone | TEXT | | Factory phone |
| contact_person | TEXT | | Location contact name |
| contact_email | TEXT | | Location contact email |
| additional_notes | TEXT | | Free-form notes (e.g. customers, category) |
| created_at | TIMESTAMPTZ | DEFAULT NOW() | |

#### 6.2.5 `fabrics`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| location_id | INTEGER | FK→mill_locations CASCADE | Associated mill location |
| article_no | TEXT | | Supplier article/style number |
| fabric_type | TEXT | | Type (e.g. "Warp Knit Mesh") |
| content | TEXT | | Fiber content (e.g. "82% Nylon 18% Spandex") |
| weight_gsm | TEXT | | Weight in GSM |
| width_inches | TEXT | | Fabric width in inches |
| construction | TEXT | | Weave/knit construction |
| finish | TEXT | | Surface finish treatment |
| shrinkage | TEXT | | Shrinkage specification |
| dye_method | TEXT | | Dyeing method |
| bulk_moq_yards | TEXT | | Bulk MOQ in yards |
| bulk_moq_order | TEXT | | Bulk MOQ by order value |
| bulk_price_usd | TEXT | | Bulk price per yard |
| bulk_lead_time | TEXT | | Bulk production lead time |
| sms_moq_yards | TEXT | | Sample MOQ in yards |
| sms_price_usd | TEXT | | Sample price per yard |
| sms_lead_time | TEXT | | Sample lead time |
| sms_upcharge | TEXT | | Sample price upcharge |
| certifications | TEXT | | Fabric certifications |
| care_instructions | TEXT | | Washing/care instructions |
| additional_comments | TEXT | | Miscellaneous notes |
| raw_text | TEXT | | Full extracted text from source file |
| source_file | TEXT | | Original filename |
| source_file_hash | TEXT | | MD5 hash of source file |
| embedding | vector(1024) | | Voyage AI embedding vector |
| manually_edited_fields | TEXT[] | DEFAULT '{}' | Fields with admin manual locks |
| last_ai_sync | TIMESTAMPTZ | | Timestamp of last AI extraction |
| imported_at | TIMESTAMPTZ | DEFAULT NOW() | Initial import timestamp |

**Index:** `fabrics_embedding_idx USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)`

#### 6.2.6 `import_log`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| file_name | TEXT | NOT NULL | Original filename |
| file_path | TEXT | | Full server path at import time |
| file_hash | TEXT | UNIQUE NOT NULL | MD5 content hash |
| status | TEXT | DEFAULT 'pending' | pending/processing/success/error/skipped |
| error_message | TEXT | | Error details if status=error |
| fabric_id | INTEGER | | Created/updated fabric ID |
| action | TEXT | | imported/updated/skipped |
| manual_fields_kept | INTEGER | | Count of locked fields preserved |
| imported_at | TIMESTAMPTZ | DEFAULT NOW() | |

#### 6.2.7 `duplicate_candidates`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| type | TEXT | NOT NULL | 'fabric' or 'mill' |
| entity_a_id | INTEGER | NOT NULL | First entity ID |
| entity_b_id | INTEGER | NOT NULL | Second entity ID |
| confidence | REAL | | 0.0–1.0 |
| reason | TEXT | | Human-readable explanation |
| status | TEXT | DEFAULT 'pending' | pending/merged/not_duplicate/ignored |
| resolution | TEXT | | How it was resolved |
| resolved_at | TIMESTAMPTZ | | When resolved |
| created_at | TIMESTAMPTZ | DEFAULT NOW() | |

#### 6.2.8 `knowledge_files`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| original_filename | TEXT | NOT NULL | Uploaded filename |
| md_filename | TEXT | NOT NULL | Stored markdown filename |
| md_path | TEXT | NOT NULL | Server filesystem path |
| file_hash | TEXT | UNIQUE NOT NULL | MD5 hash |
| title | TEXT | | Document title |
| description | TEXT | | Brief description |
| category | TEXT | | Document category tag |
| chunk_count | INTEGER | DEFAULT 0 | Number of embedded chunks |
| status | TEXT | DEFAULT 'processing' | processing/ready/error |
| uploaded_at | TIMESTAMPTZ | DEFAULT NOW() | |

#### 6.2.9 `knowledge_chunks`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| file_id | INTEGER | FK→knowledge_files CASCADE | Parent file |
| chunk_index | INTEGER | NOT NULL | Sequence position |
| content | TEXT | NOT NULL | Chunk text |
| embedding | vector(1024) | | Voyage AI embedding |
| created_at | TIMESTAMPTZ | DEFAULT NOW() | |

**Index:** `knowledge_chunks_embedding_idx USING ivfflat (embedding vector_cosine_ops) WITH (lists = 50)`

#### 6.2.10 `projects`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| user_id | INTEGER | FK→users CASCADE | Owner |
| name | TEXT | NOT NULL | Project name |
| description | TEXT | | Optional description |
| created_at | TIMESTAMPTZ | DEFAULT NOW() | |
| updated_at | TIMESTAMPTZ | DEFAULT NOW() | |

#### 6.2.11 `project_messages`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| project_id | INTEGER | FK→projects CASCADE | Parent project |
| role | TEXT | NOT NULL | 'user' or 'assistant' |
| content | TEXT | NOT NULL | Message text |
| matched_fabric_ids | INTEGER[] | | Fabric IDs used as context |
| used_knowledge | BOOLEAN | DEFAULT FALSE | Whether knowledge chunks used |
| created_at | TIMESTAMPTZ | DEFAULT NOW() | |

#### 6.2.12 `project_fabrics`
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | SERIAL | PRIMARY KEY | |
| project_id | INTEGER | FK→projects CASCADE | Parent project |
| fabric_id | INTEGER | FK→fabrics CASCADE | Saved fabric |
| notes | TEXT | | User notes on this fabric |
| saved_at | TIMESTAMPTZ | DEFAULT NOW() | |
| | | UNIQUE(project_id, fabric_id) | No duplicates per project |

### 6.3 Data Flow Diagrams

#### 6.3.1 Fabric Import Data Flow

```
[File Upload / Watcher Trigger]
         │
         ▼
[computeHash(filePath)] ─→ hash already in import_log? ─→ YES → [skip, return skipped:true]
         │ NO
         ▼
[file_name in import_log with different hash?]
         ├── YES → [UPDATED FILE PATH]
         │         │
         │         ▼
         │    [parseFile()] → [extractFabricData() via Claude]
         │         │
         │         ▼
         │    [findOrCreateMill()] → [findOrCreateLocation()]
         │         │
         │         ▼
         │    [findExistingFabric(article_no, location_id)]
         │         ├── FOUND → [mergeFields(existing, aiData)]
         │         │              → [UPDATE fabrics]
         │         │              → EMBED_FIELDS changed? → [createEmbedding] → [UPDATE embedding]
         │         │              → [insertImportLog(action:'updated')]
         │         └── NOT FOUND → fall through to INSERT PATH
         │
         └── NO  → [NEW FILE PATH]
                   │
                   ▼
              [logImport(status:'processing')]
                   │
                   ▼
              [parseFile()] → [extractFabricData() via Claude]
                   │
                   ▼
              [findOrCreateMill()] → [findOrCreateLocation()]
                   │
                   ▼
              [INSERT INTO fabrics (all fields + source_file_hash + last_ai_sync)]
                   │
                   ▼
              [createEmbedding(rawText)] → [UPDATE fabrics SET embedding]
                   │
                   ▼
              [logImport(status:'success', action:'imported')]
```

#### 6.3.2 RAG Chat Data Flow

```
[User sends message to /api/search/chat or /api/projects/:id/messages]
         │
         ▼
[createEmbedding(userQuery)] → 1024-dim query vector
         │
         ▼
[SELECT fabrics ORDER BY embedding <=> query_vector LIMIT 20]
         │
         ├── [SELECT knowledge_chunks ORDER BY embedding <=> query_vector LIMIT 5]
         │
         ▼
[Assemble Claude prompt:]
  SYSTEM: "You are a specialist textile sourcing assistant..."
  FABRIC CONTEXT: top 20 fabrics formatted as structured text
  KNOWLEDGE CONTEXT: (if chunks found) top 5 chunk texts
  HISTORY: prior project_messages for this project
  USER: current message
         │
         ▼
[Anthropic API: claude-sonnet-4-6]
         │
         ▼
[Store: user message + assistant response → project_messages]
         │
         ▼
[Return: { reply, matchedFabrics[] }]
```

---

## 7. API SPECIFICATION

### 7.1 Base Configuration

- **Base URL (development):** `http://localhost:3001/api`
- **Base URL (production):** `https://<domain>/api`
- **Content-Type:** `application/json` (except file uploads: `multipart/form-data`)
- **Authentication:** `Authorization: Bearer <jwt>` header required on all endpoints except `/auth/login` and `/auth/register`

### 7.2 Authentication Endpoints

#### POST /auth/register
**Description:** Register a new user account.  
**Auth:** None  
**Request body:**
```json
{ "email": "user@company.com", "password": "securepassword" }
```
**Response 201:**
```json
{ "token": "<jwt>", "user": { "id": 1, "email": "user@company.com" } }
```
**Error 400:** `{ "error": "Use your company email address" }` (consumer domain)  
**Error 400:** `{ "error": "Email already registered" }`

---

#### POST /auth/login
**Description:** Authenticate and receive JWT.  
**Auth:** None  
**Request body:**
```json
{ "email": "user@company.com", "password": "securepassword" }
```
**Response 200:**
```json
{ "token": "<jwt>", "user": { "id": 1, "email": "user@company.com" } }
```
**Error 401:** `{ "error": "Invalid credentials" }`

---

### 7.3 Search Endpoints

#### GET /search?q=&millId=&coo=&fabric_type=&...
**Description:** Semantic or keyword fabric search with optional filters.  
**Auth:** Required  
**Query params:**
| Param | Type | Description |
|-------|------|-------------|
| q | string | Search query (required for semantic search) |
| millId | integer | Filter by mill ID |
| coo | string | Filter by country of origin |
| fabric_type | string | Filter by fabric type |
| content | string | Filter by fiber content |
| weight_gsm | string | Filter by GSM |
| certifications | string | Filter by certification |
| finish | string | Filter by finish |

**Response 200:**
```json
[
  {
    "id": 42,
    "article_no": "K1289",
    "fabric_type": "WARP KNIT(MESH)",
    "content": "82% NYLON 18% SPANDEX",
    "weight_gsm": "156",
    "width_inches": "42",
    "bulk_price_usd": "3.10",
    "bulk_lead_time": "4 weeks",
    "sms_moq_yards": "120",
    "manually_edited_fields": ["bulk_price_usd"],
    "mill_name": "DAE KYUNG TEXTILE CO., LTD.",
    "mill_initials": "DK",
    "coo": "South Korea",
    "country_flag": "🇰🇷"
  }
]
```

---

#### GET /search/filters
**Description:** Get all distinct filter values for populating dropdowns.  
**Auth:** Required  
**Response 200:**
```json
{
  "mills": [{ "id": 1, "company_name": "DAE KYUNG", "initials": "DK" }],
  "coos": ["South Korea", "China"],
  "fabric_types": ["WARP KNIT(MESH)", "WOVEN SOFTSHELL"],
  "contents": ["82% NYLON 18% SPANDEX"],
  "weights": ["156", "305-310"],
  "certifications": ["OEKO-TEX"],
  "finishes": ["DWR", "Anti-bacterial"]
}
```

---

#### POST /search/chat
**Description:** Single-turn RAG chat (stateless; no project).  
**Auth:** Required  
**Request body:**
```json
{ "message": "Find lightweight moisture-wicking fabrics under $4/yard" }
```
**Response 200:**
```json
{
  "reply": "Based on the available fabrics...",
  "matchedFabrics": [{ "id": 42, ... }]
}
```

---

### 7.4 Project Endpoints

#### GET /projects
**Description:** List current user's projects.  
**Auth:** Required  
**Response 200:** `[{ "id": 1, "name": "Summer 2025", "description": "", "created_at": "...", "updated_at": "..." }]`

---

#### POST /projects
**Description:** Create a new project.  
**Auth:** Required  
**Request:** `{ "name": "Summer 2025", "description": "Optional" }`  
**Response 201:** `{ "id": 5, "name": "Summer 2025", ... }`

---

#### GET /projects/:id
**Description:** Get project with messages and saved fabrics.  
**Auth:** Required (must be owner)  
**Response 200:**
```json
{
  "id": 5,
  "name": "Summer 2025",
  "messages": [{ "role": "user", "content": "...", "created_at": "..." }],
  "savedFabrics": [{ "fabric_id": 42, "notes": "Check MOQ", ... }]
}
```
**Error 404:** `{ "error": "Project not found" }`

---

#### PUT /projects/:id
**Description:** Update project name/description.  
**Auth:** Required (must be owner)  
**Request:** `{ "name": "Updated Name", "description": "..." }`  
**Response 200:** Updated project object.

---

#### DELETE /projects/:id
**Description:** Delete project and all associated data.  
**Auth:** Required (must be owner)  
**Response 200:** `{ "success": true }`

---

#### POST /projects/:id/messages
**Description:** Send message in project context (RAG chat).  
**Auth:** Required (must be owner)  
**Request:** `{ "content": "Find recycled polyester options" }`  
**Response 200:**
```json
{
  "reply": "I found several recycled polyester options...",
  "matchedFabrics": [...]
}
```

---

#### POST /projects/:id/fabrics
**Description:** Save a fabric to the project.  
**Auth:** Required (must be owner)  
**Request:** `{ "fabricId": 42, "notes": "Good price point" }`  
**Response 201:** `{ "success": true }`  
**Error 409:** `{ "error": "Already saved" }`

---

#### DELETE /projects/:id/fabrics/:fabricId
**Description:** Remove a saved fabric from the project.  
**Auth:** Required (must be owner)  
**Response 200:** `{ "success": true }`

---

### 7.5 Mills Endpoints

#### GET /mills
**Description:** Get all mills with locations.  
**Auth:** Required  
**Response 200:**
```json
[
  {
    "id": 1,
    "company_name": "DAE KYUNG TEXTILE CO., LTD.",
    "initials": "DK",
    "website": null,
    "contact_email": null,
    "locations": [
      {
        "id": 1,
        "coo": "South Korea",
        "country_flag": "🇰🇷",
        "capabilities": "Warp Knit,Mesh,Nylon,Spandex",
        "certifications": null,
        "additional_notes": null
      }
    ]
  }
]
```

---

### 7.6 Admin Endpoints

All admin endpoints require authentication. Admin authorization is checked server-side.

#### POST /admin/upload
**Description:** Upload a fabric document for AI extraction and import.  
**Auth:** Required (admin)  
**Content-Type:** `multipart/form-data`  
**Body:** `file` (PDF, DOCX, or XLSX, max 50 MB)  
**Response 200 (new):**
```json
{ "success": true, "action": "imported", "fabric": { "id": 43, ... } }
```
**Response 200 (skipped):**
```json
{ "skipped": true, "reason": "duplicate" }
```
**Response 200 (updated):**
```json
{ "success": true, "action": "updated", "keptCount": 2, "fabric": { "id": 43, ... } }
```
**Error 400:** `{ "error": "No file uploaded" }` or `{ "error": "Anthropic API key not configured" }`

---

#### GET /admin/fabrics/list
**Description:** List all fabrics for admin management.  
**Auth:** Required (admin)  
**Query params:** `search` (optional, searches article_no and fabric_type)  
**Response 200:**
```json
[
  {
    "id": 42,
    "article_no": "K1289",
    "fabric_type": "WARP KNIT(MESH)",
    "manually_edited_fields": ["bulk_price_usd"],
    "source_file": "DK_catalog.pdf",
    "last_ai_sync": "2026-05-10T14:23:00Z",
    "mill_name": "DAE KYUNG",
    "coo": "South Korea"
  }
]
```

---

#### PUT /admin/fabrics/:id
**Description:** Update a fabric record with lock tracking.  
**Auth:** Required (admin)  
**Request body:** Any subset of FABRIC_FIELDS plus `manually_edited_fields`.  
**Response 200:** Full updated fabric row.  
**Error 404:** `{ "error": "Fabric not found" }`

---

#### DELETE /admin/fabrics/:id
**Description:** Delete a fabric record.  
**Auth:** Required (admin)  
**Response 200:** `{ "success": true }`

---

#### GET /admin/mills
**Description:** List mills for admin management (same as public `/mills`).  
**Auth:** Required (admin)

---

#### POST /admin/mills
**Description:** Create a new mill.  
**Auth:** Required (admin)  
**Request:** `{ "company_name": "New Mill Inc.", "initials": "NM", ... }`  
**Response 201:** Created mill object.

---

#### PUT /admin/mills/:id
**Description:** Update a mill.  
**Auth:** Required (admin)  
**Response 200:** Updated mill object.

---

#### DELETE /admin/mills/:id
**Description:** Delete a mill (CASCADE).  
**Auth:** Required (admin)  
**Response 200:** `{ "success": true }`

---

#### POST /admin/mills/:id/merge
**Description:** Merge source mill into target mill.  
**Auth:** Required (admin)  
**Request:** `{ "targetMillId": 3 }`  
**Response 200:** `{ "success": true, "transferred": { "locations": 2, "fabrics": 8 } }`

---

#### POST /admin/mills/:id/locations
**Description:** Add a location to a mill.  
**Auth:** Required (admin)  
**Request:** `{ "coo": "Vietnam", "country_flag": "🇻🇳", ... }`  
**Response 201:** Created location object.

---

#### PUT /admin/mills/:millId/locations/:locationId
**Description:** Update a mill location.  
**Auth:** Required (admin)  
**Response 200:** Updated location object.

---

#### DELETE /admin/mills/:millId/locations/:locationId
**Description:** Delete a mill location (CASCADE deletes fabrics).  
**Auth:** Required (admin)  
**Response 200:** `{ "success": true }`

---

#### POST /admin/duplicates/scan
**Description:** Run the duplicate detection scan.  
**Auth:** Required (admin)  
**Response 200:** `{ "fabricPairs": 5, "millPairs": 1 }`

---

#### GET /admin/duplicates
**Description:** List all duplicate candidates.  
**Auth:** Required (admin)  
**Response 200:**
```json
[
  {
    "id": 1,
    "type": "fabric",
    "entity_a_id": 10,
    "entity_b_id": 15,
    "confidence": 0.85,
    "reason": "Likely duplicate: Identical article no, Matching fabric type, Matching fiber content, Matching GSM (±5%)",
    "status": "pending",
    "created_at": "..."
  }
]
```

---

#### PATCH /admin/duplicates/:id
**Description:** Resolve a duplicate candidate.  
**Auth:** Required (admin)  
**Request:** `{ "status": "not_duplicate", "resolution": "Different COO, same article number is reused" }`  
**Response 200:** Updated duplicate_candidate row.

---

#### POST /admin/knowledge/upload
**Description:** Upload a knowledge base document.  
**Auth:** Required (admin)  
**Content-Type:** `multipart/form-data`  
**Body:** `file` (PDF, DOCX, or MD), `title`, `description`, `category`  
**Response 201:** `{ "success": true, "fileId": 7, "chunkCount": 12 }`

---

#### GET /admin/knowledge
**Description:** List knowledge files.  
**Auth:** Required (admin)  
**Response 200:** Array of knowledge_files rows.

---

#### DELETE /admin/knowledge/:id
**Description:** Delete a knowledge file and its chunks.  
**Auth:** Required (admin)  
**Response 200:** `{ "success": true }`

---

#### GET /admin/import-log
**Description:** Get all import log entries ordered by date descending.  
**Auth:** Required (admin)  
**Response 200:**
```json
[
  {
    "id": 101,
    "file_name": "DK_catalog_v2.pdf",
    "status": "success",
    "action": "updated",
    "manual_fields_kept": 2,
    "fabric_id": 42,
    "imported_at": "2026-05-11T09:12:00Z"
  }
]
```

---

#### GET /admin/settings
**Description:** Get all system settings.  
**Auth:** Required (admin)  
**Response 200:**
```json
{
  "anthropic_api_key": "sk-ant-***...***",
  "voyage_api_key": "pa-***...***",
  "watch_folder": "/data/watch"
}
```
**Note:** API keys SHALL be masked in responses (first 6 chars + asterisks + last 3 chars).

---

#### POST /admin/settings
**Description:** Update a system setting.  
**Auth:** Required (admin)  
**Request:** `{ "key": "anthropic_api_key", "value": "sk-ant-api03..." }`  
**Response 200:** `{ "success": true }`

---

#### GET /admin/settings/watcher/status
**Description:** Get watcher status.  
**Auth:** Required (admin)  
**Response 200:** `{ "active": true, "folder": "/data/watch" }`

---

#### POST /admin/settings/watcher/start
**Description:** Start the folder watcher.  
**Auth:** Required (admin)  
**Response 200:** `{ "success": true }` or `{ "alreadyRunning": true }`

---

#### POST /admin/settings/watcher/stop
**Description:** Stop the folder watcher.  
**Auth:** Required (admin)  
**Response 200:** `{ "success": true }`

---

#### POST /admin/settings/sync
**Description:** Start background bulk sync of the watch folder.  
**Auth:** Required (admin)  
**Response 200 (started):** `{ "started": true }`  
**Response 200 (already running):** `{ "alreadyRunning": true }`  
**Error 400:** `{ "error": "Watch folder not configured" }`

---

#### GET /admin/settings/sync/status
**Description:** Get current sync progress.  
**Auth:** Required (admin)  
**Response 200:**
```json
{
  "running": true,
  "done": false,
  "total": 561,
  "processed": 45,
  "skipped": 380,
  "currentFile": "catalog_2025_v3.pdf",
  "errors": [],
  "startedAt": "2026-05-11T09:00:00Z",
  "finishedAt": null
}
```

---

## 8. EXTERNAL INTEGRATIONS

### 8.1 Anthropic Claude API

**Purpose:** AI data extraction from fabric documents and RAG chat response generation.

**Model:** `claude-sonnet-4-6`  
**API Version:** Anthropic API v1 (`https://api.anthropic.com/v1/messages`)  
**Beta Feature:** `output-128k-2025-02-19` (extended output window)

#### 8.1.1 Extraction Call

**Parameters:**
```json
{
  "model": "claude-sonnet-4-6",
  "max_tokens": 1024,
  "betas": ["output-128k-2025-02-19"],
  "messages": [
    {
      "role": "user",
      "content": "Extract fabric data from the following text and return JSON:\n\n{rawText}\n\nReturn ONLY valid JSON with fields: company_name, coo, article_no, fabric_type, content, weight_gsm, width_inches, construction, finish, shrinkage, dye_method, bulk_moq_yards, bulk_moq_order, bulk_price_usd, bulk_lead_time, sms_moq_yards, sms_price_usd, sms_lead_time, sms_upcharge, certifications, care_instructions, additional_comments"
    }
  ]
}
```

**Response handling:**
- Extract `response.content[0].text`
- Parse as JSON
- If JSON parse fails: log error, throw

**Rate limiting:** No explicit backoff implemented; 30s per-call timeout applies.

#### 8.1.2 RAG Chat Call

**Parameters:**
```json
{
  "model": "claude-sonnet-4-6",
  "max_tokens": 2048,
  "system": "You are a specialist textile sourcing assistant...",
  "messages": [
    { "role": "user", "content": "FABRIC CONTEXT:\n[top 20 fabrics]\n\nKNOWLEDGE:\n[top 5 chunks]\n\nQuestion: {userMessage}" },
    { "role": "assistant", "content": "[prior response]" },
    ...
  ]
}
```

**API key storage:** Retrieved per-call from `settings` table (`key = 'anthropic_api_key'`). Not cached in memory to allow live updates.

### 8.2 Voyage AI Embedding API

**Purpose:** Generate 1024-dimensional text embeddings for semantic search.

**Model:** `voyage-3`  
**API Endpoint:** `https://api.voyageai.com/v1/embeddings`  
**Dimensions:** 1024

#### 8.2.1 Embedding Call

**Request:**
```json
{
  "model": "voyage-3",
  "input": ["<text truncated to 4000 chars>"]
}
```

**Response:** `data.data[0].embedding` — array of 1024 floats.

**Error handling:** Non-200 responses are logged as warnings; `null` is returned; import continues without embedding.

**Rate limiting:** 100ms delay before each call (`delay(100)`).

**API key storage:** Retrieved per-call from `settings` table (`key = 'voyage_api_key'`).

### 8.3 Neon PostgreSQL

**Connection:** `pg.Pool` with `connectionString` from `DATABASE_URL` environment variable. SSL enabled with `rejectUnauthorized: false` (Neon uses self-signed certs).

**Cold start:** Neon serverless instances may take 10–30 seconds to wake from idle. The `setup()` function connects at startup; if the connection fails during cold start, the server process should be restarted.

**pgvector extension:** Loaded via `CREATE EXTENSION IF NOT EXISTS vector` in `setup()`. Requires Neon tier that supports pgvector (currently all paid tiers).

---

## 9. SECURITY ARCHITECTURE

### 9.1 Authentication Flow

```
[Client] → POST /auth/login { email, password }
               │
               ▼
[Server] → SELECT user WHERE email = $1
               │
               ▼
[Server] → bcrypt.compare(password, hash)
               │ pass
               ▼
[Server] → jwt.sign({ id, email }, JWT_SECRET, { expiresIn: '7d' })
               │
               ▼
[Client] ← { token, user }
               │
[Client stores token in localStorage or memory]
               │
[Client] → GET /api/search?q=... { Authorization: Bearer <token> }
               │
               ▼
[auth middleware] → jwt.verify(token, JWT_SECRET)
               │ valid
               ▼
[req.user = { id, email }] → next()
```

### 9.2 Admin Authorization

The `requireAdmin` middleware checks `req.user.email` against a hard-coded set or environment-variable-defined allowlist. If the user's email is not in the admin list, the middleware returns HTTP 403.

### 9.3 File Upload Security

- Files are stored with multer-generated random filenames in the `backend/uploads/` directory.
- Original filenames are preserved only in `import_log.file_name` and `fabrics.source_file` for display purposes.
- The uploads directory is not served statically; files are accessed only via the import pipeline.
- After processing, uploaded files are deleted via `cleanupUpload(filePath)`.

### 9.4 SQL Injection Prevention

All database interactions use the `pg` library's parameterized query syntax:
```javascript
pool.query('SELECT * FROM fabrics WHERE id = $1', [req.params.id])
```
No string interpolation of user input into SQL is permitted.

### 9.5 Environment Variables

The following environment variables MUST be set in production. None have defaults suitable for production:

| Variable | Required | Description |
|----------|----------|-------------|
| DATABASE_URL | YES | PostgreSQL connection string with credentials |
| JWT_SECRET | YES | Minimum 256-bit random string for JWT signing |
| PORT | NO | HTTP listen port (default 3001) |

API keys (Anthropic, Voyage) are stored in the database `settings` table rather than as environment variables, allowing runtime updates without server restarts.

---

## 10. MIGRATION & UPGRADE PATH

### 10.1 Schema Migration Strategy

The system uses an imperative migration approach within `backend/database.js` `setup()`. All `CREATE TABLE IF NOT EXISTS` and `ALTER TABLE ADD COLUMN IF NOT EXISTS` statements are idempotent and run on every server start.

**Adding a new column:** Add an `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` statement to the `setup()` function. It will run on next deploy.

**Removing a column:** Manual database operation required (not automated). Update application code to stop referencing the column first, then drop it manually.

**Changing a column type:** Manual database operation required. Cannot be automated safely.

### 10.2 v1.x → v2.0.0 Migration

The following columns were added in v2.0.0 and are applied automatically by `setup()`:

```sql
ALTER TABLE fabrics ADD COLUMN IF NOT EXISTS manually_edited_fields TEXT[] DEFAULT '{}';
ALTER TABLE fabrics ADD COLUMN IF NOT EXISTS source_file_hash TEXT;
ALTER TABLE fabrics ADD COLUMN IF NOT EXISTS last_ai_sync TIMESTAMPTZ;
ALTER TABLE import_log ADD COLUMN IF NOT EXISTS action TEXT;
ALTER TABLE import_log ADD COLUMN IF NOT EXISTS manual_fields_kept INTEGER;
```

**Existing fabric records** will have `manually_edited_fields = '{}'` (empty array), meaning all fields are unlocked and eligible for AI re-sync. This is the correct behavior: no manual edits have been tracked for pre-2.0 records.

**Existing import_log records** will have `action = NULL`. These appear as "—" in the admin UI Action column.

### 10.3 Roadmap

**Phase 1 (v2.1, near-term):**
- Password reset via email (requires SMTP integration)
- Subscription plan enforcement (rate limiting, feature gating)
- Multi-file batch upload

**Phase 2 (v2.2):**
- Fabric comparison view (side-by-side)
- Export to Excel/PDF
- Webhook notifications for watcher imports

**Phase 3 (v3.0):**
- Multi-tenant SaaS architecture
- Supplier self-service portal
- ERP integration (SAP, NetSuite) via webhook
- Mobile app (React Native)

---

## 11. TESTING REQUIREMENTS

### 11.1 Unit Tests

The following functions SHALL have unit tests:

| Function | Test cases |
|----------|-----------|
| `levenshtein(a, b)` | empty strings, identical strings, single-char diff, multi-char diff |
| `articleMatch(a, b)` | identical, dist=1, dist=2, one null |
| `fabricTypeMatch(a, b)` | exact match, parenthetical variants, filler words, mismatched |
| `contentMatch(a, b)` | slash/space variants, percentage formats, mismatched |
| `gsmMatch(a, b)` | within 5%, exactly 5%, outside 5%, null values |
| `mergeFields(existing, ai)` | locked field kept, unlocked field overwritten, AI null fallback |
| `detectChangedFields(existing, incoming, list)` | no changes, one change, multiple changes, field not in list |
| `buildFabricDescription(fabric)` | full fabric, sparse fabric, null fields |
| `computeHash(filePath)` | consistent MD5 for same file |

### 11.2 Integration Tests

| Scenario | Expected behavior |
|----------|-----------------|
| POST /auth/register with gmail.com | Returns 400 "Use your company email" |
| POST /auth/login with wrong password | Returns 401 "Invalid credentials" |
| GET /search without JWT | Returns 401 |
| POST /admin/upload with PDF | Returns `{ success: true, action: 'imported' }` |
| POST /admin/upload with same file again | Returns `{ skipped: true, reason: 'duplicate' }` |
| POST /admin/upload with same filename, new content | Returns `{ success: true, action: 'updated' }` |
| PUT /admin/fabrics/:id changing a locked field | Field is preserved in subsequent re-sync |
| PUT /admin/fabrics/:id changing bulk_price_usd | bulk_price_usd added to manually_edited_fields |
| POST /admin/duplicates/scan with known duplicates | Returns fabricPairs > 0 |
| POST /admin/settings/sync twice | Second returns `{ alreadyRunning: true }` |

### 11.3 End-to-End QA Checklist

#### Auth
- [ ] Register with company email → receive JWT → access search
- [ ] Register with gmail.com → rejected
- [ ] Login with wrong password → 401
- [ ] Expired JWT → 401 on next request

#### Search
- [ ] Natural language query returns relevant fabrics sorted by similarity
- [ ] Filter by COO reduces results correctly
- [ ] Filter by mill returns only that mill's fabrics
- [ ] Search with no Voyage key falls back to keyword search

#### Chat
- [ ] Send message in new project → receives response with fabric context
- [ ] Follow-up message in same project → previous messages included in context
- [ ] Response uses knowledge base when relevant chunks found

#### Import
- [ ] Upload PDF → fabric appears in fabric list
- [ ] Upload same file → skipped notification shown
- [ ] Upload updated file → "updated" action shown, manual locks preserved
- [ ] Lock a field in FabricEditModal → upload updated file → locked field NOT overwritten
- [ ] Unlock a field in FabricEditModal → upload updated file → field IS overwritten

#### Admin UI
- [ ] Import log shows Action column with colored badges
- [ ] "updated" rows show ℹ tooltip with "X fields kept from manual edits"
- [ ] Fabrics with manual edits show purple "✏ N edits" badge
- [ ] FabricEditModal shows 🔒 on locked fields, 🔓 on unlocked
- [ ] "Clear all locks" button removes all locks
- [ ] Sync progress bar shows real-time updates

#### Mills
- [ ] List view and grid view both render correctly
- [ ] Search/filter reduces mill count
- [ ] MillDetailModal shows contact info (falls back to location contact if mill contact missing)

#### Duplicates
- [ ] Scan detects known duplicate fabric pairs
- [ ] Resolve as "not_duplicate" → removed from pending list
- [ ] Resolve as "merged" → opens merge flow (if applicable)

---

## 12. DEPLOYMENT

### 12.1 Prerequisites

- Node.js 20.x LTS
- npm 10.x
- PostgreSQL 16+ with pgvector extension (via Neon or self-hosted)
- Access to Anthropic API (claude-sonnet-4-6)
- Access to Voyage AI API (voyage-3)

### 12.2 Environment Variables

Create `.env` in the repository root (never commit this file):

```env
# Required
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
JWT_SECRET=<256-bit random hex string>

# Optional
PORT=3001
NODE_ENV=production
```

API keys for Anthropic and Voyage are configured at runtime via the Admin Settings UI (stored in the `settings` DB table), not as environment variables.

### 12.3 Local Development Setup

```bash
# 1. Clone the repository
git clone <repo-url>
cd fabric-ai-v2

# 2. Install backend dependencies
cd backend
npm install

# 3. Install frontend dependencies
cd ../frontend
npm install

# 4. Create .env file at repo root
cp .env.example .env
# Edit .env with your DATABASE_URL and JWT_SECRET

# 5. Start the backend (auto-runs DB migrations)
cd ../backend
node server.js
# Expected: "All tables created/verified." then "Server running on port 3001"

# 6. Start the frontend (separate terminal)
cd ../frontend
npm run dev
# Expected: Vite dev server at http://localhost:5173

# 7. Configure API keys
# Open http://localhost:5173 → Login → Admin → Settings
# Enter Anthropic API key and Voyage AI API key
```

### 12.4 Production Deployment

```bash
# Build frontend
cd frontend
npm run build
# Output: frontend/dist/

# Option A: Serve frontend from backend
# Copy dist/ to backend/public/ and add Express static middleware

# Option B: Deploy frontend to CDN
# Upload dist/ to S3/GCS/Cloudflare Pages
# Set CORS on backend to allow CDN domain

# Start backend
cd backend
NODE_ENV=production node server.js
```

**Recommended production setup:**
- Backend: Google Cloud Run (containerized) or AWS ECS
- Frontend: Cloudflare Pages or Vercel
- Database: Neon Pro tier (pgvector enabled)
- Process manager: Cloud Run handles scaling; for VM: use PM2

### 12.5 Docker (Optional)

```dockerfile
# Dockerfile (backend)
FROM node:20-alpine
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --production
COPY backend/ .
EXPOSE 3001
CMD ["node", "server.js"]
```

### 12.6 Health Check

```
GET /api/health
Response: { "status": "ok", "timestamp": "2026-05-11T..." }
```

This endpoint is unauthenticated and suitable for load balancer health checks.

### 12.7 Directory Structure

```
fabric-ai-v2/
├── .env                      # Environment variables (not committed)
├── .env.example              # Template
├── docs/
│   └── SPEC.md               # This document
├── backend/
│   ├── server.js             # Express app entry point
│   ├── database.js           # DB connection + schema setup + seed
│   ├── middleware/
│   │   └── auth.js           # JWT verification middleware
│   ├── routes/
│   │   ├── admin.js          # All /api/admin/* routes
│   │   ├── auth.js           # /api/auth/login + /api/auth/register
│   │   ├── mills.js          # /api/mills
│   │   ├── projects.js       # /api/projects/*
│   │   └── search.js         # /api/search
│   ├── services/
│   │   ├── anthropic.js      # Claude API client
│   │   ├── fabricHelpers.js  # Merge logic, field lists, helpers
│   │   ├── fileHasher.js     # MD5 hash + import_log operations
│   │   ├── fileParser.js     # PDF/DOCX/XLSX text extraction
│   │   ├── folderWatcher.js  # chokidar auto-import service
│   │   ├── knowledgeProcessor.js # Knowledge base chunking + embedding
│   │   └── voyage.js         # Voyage AI embedding client
│   └── uploads/              # Temporary file storage (gitignored)
└── frontend/
    ├── index.html
    ├── vite.config.js
    ├── package.json
    └── src/
        ├── main.jsx
        ├── App.jsx           # Router, auth context
        ├── api.js            # Fetch wrapper with JWT injection
        └── pages/
            ├── LoginPage.jsx
            ├── RegisterPage.jsx
            ├── SearchPage.jsx   # Main search + RAG chat
            ├── MillsPage.jsx    # Mills directory
            ├── FabricsPage.jsx  # Public fabric browsing
            └── AdminPage.jsx    # 8-tab admin panel
```

---

## 13. KNOWN ISSUES & TECHNICAL DEBT

### 13.1 Import Atomicity (HIGH)

**Issue:** The fabric import pipeline is not wrapped in a database transaction. If `INSERT INTO fabrics` succeeds but the subsequent embedding UPDATE fails, the fabric record exists with a NULL embedding (not searchable via vector similarity).

**Impact:** Fabric records created during network/API interruptions may be invisible in semantic search until the next re-sync.

**Mitigation:** The bulk sync re-processes files not found in import_log; however, files with status='success' but null embeddings would be skipped.

**Recommended fix:** Wrap all import steps (parse → extract → INSERT → UPDATE embedding → logImport) in a single DB transaction. Rollback on any step failure.

### 13.2 IVFFlat Reindexing (MEDIUM)

**Issue:** The IVFFlat index is created once with `lists = 100` (fabrics) and `lists = 50` (knowledge_chunks). As the data volume grows, the optimal `lists` value should be approximately `sqrt(row_count)`. The index is not automatically re-created as the dataset grows.

**Impact:** Query accuracy degrades gradually as the fabric catalog grows beyond ~10,000 records.

**Recommended fix:** Add a scheduled task or admin trigger to run `REINDEX INDEX fabrics_embedding_idx` with updated parameters when the fabric count crosses thresholds (10k, 50k).

### 13.3 No Password Reset (MEDIUM)

**Issue:** There is no password reset or "forgot password" flow. If a user forgets their password, an admin must reset it manually via a database operation.

**Recommended fix:** Integrate an email provider (SendGrid, Resend) and implement a time-limited reset token flow.

### 13.4 syncState Memory Loss (MEDIUM)

**Issue:** The `syncState` singleton is module-level memory. If the server process restarts during a sync, the state is lost. Frontend polling will continue to show "Syncing..." until the poll timeout or page refresh.

**Recommended fix:** Persist `syncState` to the `settings` table (serialized as JSON) and restore on startup.

### 13.5 No Streaming for Chat (LOW)

**Issue:** The chat endpoint waits for the full Claude response before returning. For long responses, this creates a perceived delay.

**Recommended fix:** Implement Server-Sent Events (SSE) or WebSocket streaming to deliver tokens incrementally.

### 13.6 Admin Authorization Hardcoding (LOW)

**Issue:** Admin email allowlist is hardcoded in the source or a static environment variable. Adding new admins requires code changes or server restart.

**Recommended fix:** Add a `role` column to the `users` table (`role TEXT DEFAULT 'user'`); admin access controlled via `role = 'admin'` rather than email matching.

### 13.7 File Storage (LOW)

**Issue:** Uploaded files and knowledge documents are stored on the local server filesystem. In a multi-instance or serverless deployment, files uploaded to one instance would not be accessible to others.

**Recommended fix:** Integrate cloud object storage (Google Cloud Storage, AWS S3) for all file storage.

### 13.9 Stop Button — Needs Verification (BUG-006, MEDIUM)

**Issue:** The Stop button mechanism (`POST /settings/sync/stop` + `syncState.running` flag check in the for-loop) has been implemented but has not been fully verified under live sync conditions.

**Current state:** The stop endpoint exists and immediately sets `syncState.running = false`. The sync loop checks this flag at the top of each iteration and before each inter-file delay. In theory, the sync halts within at most one in-flight file. Full end-to-end verification (start sync → click Stop → confirm halt within 1–2 files) is pending.

**Recommended action:** Run a sync over a large folder, click Stop within 5 seconds, and confirm that the import log stops updating within ~2 files.

### 13.10 Watch Folder Path Change During Sync (BUG-007, LOW)

**Issue:** If an admin changes the watch folder path while a bulk sync is in progress, the running sync continues scanning the old folder while the watcher restarts on the new path. There is no handoff or cancellation mechanism.

**Impact:** Low — an admin would rarely change the watch folder during an active sync. No data corruption occurs; the sync completes normally on the old path.

**Recommended fix:** Check `syncState.running` before applying the watch folder change, and either block the change (return 409 Conflict) or stop the current sync before restarting the watcher.

### 13.8 Neon Cold Start (INFO)

**Issue:** Neon serverless PostgreSQL has a cold start delay of 10–30 seconds after a period of inactivity. The first request after a cold start may fail or be slow.

**Mitigation (current):** The `setup()` call at server start wakes the database before the first user request.

**Recommended fix for production:** Enable Neon's "always-on" mode (paid feature) or implement a lightweight ping cron job to prevent cold starts.

---

## APPENDIX A — GLOSSARY

| Term | Definition |
|------|-----------|
| API | Application Programming Interface — a set of defined endpoints for software communication |
| bcrypt | A password hashing function designed to be slow to resist brute-force attacks |
| CASCADE | SQL foreign key behavior: deleting a parent record automatically deletes all child records |
| chokidar | A cross-platform Node.js file watching library |
| Claude | Anthropic's family of large language models; this system uses claude-sonnet-4-6 |
| COO | Country of Origin — where a fabric is manufactured |
| Cosine Similarity | A measure of similarity between two vectors based on the angle between them; used for embedding-based search |
| DWR | Durable Water Repellent — a type of fabric finish |
| Embedding | A numeric vector representation of text that captures semantic meaning |
| Express | A minimal Node.js web application framework |
| GSM | Grams per Square Metre — the weight measurement standard for fabrics |
| IVFFlat | Inverted File with Flat Compression — an approximate nearest-neighbour index algorithm for pgvector |
| JWT | JSON Web Token — a signed token format for stateless authentication |
| Markdown | A lightweight markup language used for knowledge base document storage |
| MD5 | Message Digest 5 — a hash function used here for file deduplication |
| Mill | A textile manufacturing company |
| MOQ | Minimum Order Quantity — the smallest quantity a supplier will sell |
| Neon | A serverless PostgreSQL hosting platform with branching and auto-scaling |
| pgvector | A PostgreSQL extension that adds vector data types and similarity search operators |
| RAG | Retrieval-Augmented Generation — AI answer generation enhanced with retrieved relevant documents |
| React | A JavaScript library for building user interfaces via components |
| SMS | Sample Meterage Service — the purchasing of small fabric samples (not text messaging) |
| SSL | Secure Sockets Layer (technically TLS) — encrypted database connections |
| Vite | A fast frontend build tool and development server |
| Voyage AI | An AI company providing the voyage-3 embedding model used for semantic search |
| WSL | Windows Subsystem for Linux — a compatibility layer for running Linux on Windows |

---

## APPENDIX B — CHANGELOG

### v2.2.0 (2026-05-12)

**Fix: Anthropic document API restricted to PDF only (BUG-009 follow-up)**
- The Anthropic document API only accepts `application/pdf` — DOCX is not supported.
- `useDocumentApi` condition in `anthropic.js` corrected from `(pdf || docx)` to `pdf` only.
- DOCX files continue using the mammoth + `extractDocxTables()` text path as intended.

**Fix: Stop button now immediately halts sync loop (BUG-006)**
- Added `POST /settings/sync/stop` endpoint — sets `syncState.running = false` instantly.
- `runSync()` for-loop now checks `syncState.running` at the top of each iteration.
- Inter-file 1300ms delays are skipped when `running = false`, allowing near-instant halt.

### v2.1.0 (2026-05-11)

**Fix: Direct Anthropic API file parsing — root cause fix for all PDF/DOCX parsing bugs (BUG-009)**
- PDF files are now sent directly to Claude as base64 document blocks (native layout/table preservation).
- Added `readFileAsBase64()` to `fileParser.js`.
- `extractFabricData()` updated with `filePath` parameter; switches to document API path for PDFs.
- All callers updated: `admin.js` (upload route + runSync loop) and `folderWatcher.js`.
- Supersedes BUG-003, BUG-004, BUG-005, BUG-008 for PDF parsing.

**Fix: Exponential backoff + rate limiting for Anthropic API (BUG-002)**
- `callWithRetry()` added to `anthropic.js`: wraps all Claude calls with 429 retry (2s/4s/8s backoff, 3 retries).
- 1300ms inter-file delay in `runSync()` loop (~46 req/min, under Anthropic's 50/min limit).
- Skipped files bypass delay via `continue`. `rateLimitHits` counter exposed in sync status.
- `isAlreadyImported()` now returns `true` only for `status = 'success'`; errors/stuck-processing rows are retried.
- Reset-errors endpoint now clears both `status = 'error'` and `status = 'processing'` rows.

**Fix: Multi-format XLSX parsing (BUG-003, BUG-005)**
- 3-way format detection: `houdini` (indexed KV), `vertical-kv` (label/sub/value), `default`.
- Dedicated parsers for Houdini and vertical-kv formats.

**Fix: DOCX table extraction (BUG-004, BUG-008)**
- `extractDocxTables()` added — reads `word/document.xml` via JSZip.
- Handles 4-column FDS standard layout, 2-column pairs, merged-cell headers.
- `cleanCell()` strips boilerplate; `normalizeLabel()` maps common FDS label variants.

**Fix: Fabrics page loading forever (BUG-001)**
- `GET /admin/fabrics` changed from `SELECT f.*` to explicit column list excluding `embedding`.
- Frontend `FabricsPage` now shows error banner on failed fetch.

### v2.0.0 (2026-05-11)

**Feature: Manual Edit Tracking (Data Integrity Fix 1)**
- Added `manually_edited_fields TEXT[] DEFAULT '{}'` column to `fabrics` table
- `PUT /admin/fabrics/:id` now tracks which fields changed and auto-locks them
- Frontend `FabricEditModal` shows 🔒/🔓 toggles per field
- "Clear all locks" button available in modal
- Purple "✏ N edits" badge shown on fabrics list items with locked fields

**Feature: Smart Merge on Re-Sync (Data Integrity Fix 2)**
- New `backend/services/fabricHelpers.js` service with `mergeFields()`, `detectChangedFields()`, `buildFabricDescription()`, `findExistingFabric()`
- AI extraction never overwrites manually locked fields
- Applied consistently in: `PUT /admin/fabrics/:id`, `POST /admin/upload`, `POST /admin/settings/sync`, and the folder watcher

**Feature: Updated File Detection (Data Integrity Fix 3)**
- Files with the same filename but new content (updated hash) are now detected
- Detected via `import_log WHERE file_name = $1 AND file_hash != $2`
- Updated files run the merge path rather than creating a duplicate record
- `insertImportLog()` added to `fileHasher.js` for new-hash rows (plain INSERT, no ON CONFLICT)

**Feature: Import Log Action Column (Data Integrity Fix 4)**
- `import_log` table: added `action TEXT` and `manual_fields_kept INTEGER` columns
- Admin import log UI: new "Action" column with colored badges (imported=green, updated=blue, skipped=gray, error=red)
- Updated rows show ℹ tooltip: "X fields kept from manual edits"

**Feature: Re-embed on Edit (Data Integrity Fix 5)**
- `PUT /admin/fabrics/:id` detects changes to EMBED_FIELDS and triggers Voyage AI re-embedding
- Folder watcher and sync also re-embed when EMBED_FIELDS change during updated-file merge

**Feature: Background Sync with Progress Polling**
- `POST /admin/settings/sync` returns `{ started: true }` immediately (non-blocking)
- `GET /admin/settings/sync/status` polling endpoint for progress tracking
- Frontend polls every 2s; shows "⏳ Syncing N/total…" progress
- 30-second per-file timeout for parse, extraction, and embedding steps
- `syncState` singleton tracks: running, total, processed, skipped, currentFile, errors[]

**Bug fixes:**
- Fixed `mill_locations.additional_notes` not being returned by `GET /mills` API
- Fixed `contact_person` showing address data in pre-fix mill imports

### v1.8.0 (2025-02-01)
- Projects system: create, manage, share fabrics within project workspace
- Project-scoped RAG chat with persistent message history
- User authentication (JWT), registration with email domain validation

### v1.5.0 (2024-11-01)
- Knowledge base: upload documents, auto-chunk, embed, integrate into RAG
- Duplicate detection: rule-based fabric and mill deduplication with confidence scoring
- Duplicate resolution workflow in admin UI

### v1.2.0 (2024-09-15)
- Mills directory with List and Grid view modes
- MillDetailModal with location details, contact information, capabilities
- Vietnamese supplier Excel import format support
- Country flag emoji display

### v1.0.0 (2024-06-01)
- General availability release
- Semantic fabric search using Voyage AI embeddings
- RAG-based chat using Anthropic Claude
- File import pipeline: PDF, DOCX, XLSX
- Admin panel: import, fabrics management, mill management, settings
- Folder watcher for automated import

### v0.5.0 (2024-03-01)
- MVP: basic fabric search and chat prototype
- Manual data entry only (no file import)
- PostgreSQL + pgvector proof of concept

### v0.1.0 (2024-01-15)
- Initial concept and architecture design
- Technology stack selected: React, Node.js/Express, PostgreSQL/pgvector, Anthropic, Voyage AI

---

*End of Document*

**Document:** FAB-SRS-2024-001  
**Version:** 2.2.0  
**Date:** 2026-05-12  
**Pages:** This document  
**Classification:** Internal — Confidential
