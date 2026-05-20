# BUG LOG — Fabric AI v2

## BUG-001
- **FR:** FR-031 (Fabric Library Browse)
- **Severity:** High
- **Status:** Fixed
- **Description:** FabricsPage stuck on "Loading..." forever, fabrics never load
- **Symptoms:** Table shows headers but no data, loading spinner never stops
- **Root Cause:** Backend `SELECT f.*` included the `embedding vector(1024)` column — 500+ fabrics × 1024 floats ≈ 4 MB of unused vector data per request. The pgvector type can cause JSON serialization issues or response body failures that prevent the browser's `res.json()` from resolving, leaving the loading state permanently `true`. Secondary issue: no error state in the frontend — a failed fetch silently showed nothing instead of an error message.
- **Fix:**
  - `backend/routes/fabrics.js`: Changed `SELECT f.*` to an explicit column list that excludes `embedding`. Response is now small and clean JSON.
  - `frontend/src/pages/FabricsPage.jsx`: Added `error` state with visible error banner. Added `console.log` diagnostics. Made catch block set `error` message in addition to clearing `fabrics`. `setLoading(false)` still in `finally` block (belt-and-suspenders confirmed correct).
- **Files changed:** `backend/routes/fabrics.js`, `frontend/src/pages/FabricsPage.jsx`
- **Fixed:** 2026-05-11

---

## BUG-002
- **FR:** FR-011 (FTP Watch Folder / Background Sync)
- **Severity:** High
- **Status:** Fixed
- **Description:** FTP Sync stuck on "Syncing..." forever, never completes — and previously-failed files were silently skipped on every subsequent sync attempt
- **Symptoms:** Button stays "Syncing..." indefinitely; 498 files logged as errors were never retried on any subsequent sync; 4 stuck "processing" rows also permanently blocked their files
- **Root Cause 1 (original):** Sync process runs concurrently with no inter-request delay or concurrency cap, hammering the Anthropic API at far above the 50 req/min limit. ~640 of 643 import errors in the first bulk run were 429 rate-limit responses. The progress polling and frontend state also had issues.
- **Root Cause 2 (confirmed 2026-05-11):** `isAlreadyImported(hash)` in `fileHasher.js` checked `WHERE file_hash = $1` with no status filter — it returned `true` for ANY status including `'error'` and `'processing'`. This meant every file that failed a 429 was permanently locked out of retry. On every subsequent sync the file was silently skipped. The entire 498-file error backlog could never be cleared by re-syncing alone.
- **Root Cause 3 (confirmed 2026-05-11):** `POST /import-log/reset-errors` endpoint only deleted `status = 'error'` rows, leaving 4 stuck `'processing'` rows in place. Those 4 files were also permanently blocked from retry.
- **Root Cause 4 (confirmed 2026-05-11):** No retry on 429 responses from Anthropic API — a single rate-limit hit permanently failed a file with no backoff.
- **Fixes applied (2026-05-11):**
  - `backend/services/fileHasher.js`: `isAlreadyImported()` now returns `true` only when `status = 'success'`. Errors and stuck-processing rows are retried on next sync.
  - `backend/routes/admin.js`: `reset-errors` endpoint now deletes `status IN ('error', 'processing')`.
  - `frontend/src/pages/AdminPage.jsx`: `errorCount` now counts both error and processing rows; button label updated to `🗑 Clear Failed & Stuck (N)`.
- **Fixes applied (2026-05-11) — rate limiting:**
  - `backend/services/anthropic.js`: Added `callWithRetry()` helper — wraps any async fn with exponential backoff on 429 (delays: 2 s, 4 s, 8 s, up to 3 retries). All `claudeRequest()` calls in `extractFabricData()` and `searchWithRAG()` are now wrapped. Module-level `_rateLimitHits` counter incremented per retry; exposed via `getRateLimitHits()` / `resetRateLimitHits()`.
  - `backend/routes/admin.js`: 1300 ms inter-file delay added to `runSync()` loop after every file that reaches the API call stage (~46 req/min, safely under the 50/min limit). Skipped files (`isAlreadyImported` = true) bypass the delay via `continue`. `syncState.rateLimitHits` exposed in status endpoint. Frontend displays "⚠ N rate limit retries" when hits > 0.
- **Files changed:** `backend/services/fileHasher.js`, `backend/routes/admin.js`, `backend/services/anthropic.js`, `frontend/src/pages/AdminPage.jsx`
- **Fixed:** 2026-05-11

---

## BUG-003
- **FR:** FR-014, FR-016 (File Import — XLSX parsing)
- **Severity:** High
- **Status:** Fixed
- **Description:** Houdini Technical Data Sheet XLSX files not parsed correctly
- **Symptoms:** Fabric imported with no data — article_no, supplier, weight all blank
- **Root Cause:** Default XLSX parser joins cells with tabs treating every row as a flat record. Houdini format uses col A = sequential index number, col B = field label, col C/D = value — a vertical indexed table the default parser cannot interpret.
- **Fix:** Added Houdini format detection (`detectXlsxFormat`) and dedicated `parseHoudiniFormat` parser. Detection: if ≥ 3 rows have sequential integers (1, 2, 3…) in col A → Houdini format. Parser: extract `"fieldLabel: value"` pairs from col B + col C/D.
- **Files changed:** `backend/services/fileParser.js`
- **Fixed:** 2026-05-11
- **Note:** XLSX parser remains active. PDF/DOCX parsing superseded by BUG-009 (Anthropic document API).

---

## BUG-004
- **FR:** FR-014, FR-016 (File Import — DOCX parsing)
- **Severity:** High
- **Status:** Fixed
- **Description:** LANGAN DOCX files import with blank fields — table content not extracted
- **Symptoms:** Fabric imported with no data even though DOCX clearly contains structured table data
- **Root Cause:** mammoth's `extractRawText` strips table structure, returning cells as undelimited text runs. Field-value pairs in tables are lost.
- **Fix:** Added `extractDocxTables()` which reads `word/document.xml` via JSZip, splits by `<w:tbl>` / `<w:tr>` / `<w:tc>` elements, deduplicates merged cells (same text in adjacent cells), and formats each row as `"label: value"` pairs. Table text is appended to the mammoth body text with a `--- TABLES ---` separator.
- **Files changed:** `backend/services/fileParser.js`
- **Fixed:** 2026-05-11
- **Note:** DOCX parsing superseded by BUG-009 (Anthropic document API handles DOCX natively).

---

## BUG-005
- **FR:** FR-014, FR-016 (File Import — multi-format parsing)
- **Severity:** High
- **Status:** Fixed
- **Description:** Multiple datasheet formats not parsed correctly — 5 patterns identified from real supplier files
- **Symptoms:**
  - DTP041/TEAM10 XLSX (vertical key-value, col A = label, col B = sub-label, col C = value) → blank import
  - PERTEX PDFs (mill name only as logo image; `Item Number` = article_no) → blank company, blank article_no
  - LANGAN empty template → imports as empty record polluting the database
- **Root Cause (XLSX vertical KV):** Default parser joins all cells with tabs, destroying the label–value relationship. Claude receives a wall of tab-separated text with no structure.
- **Root Cause (PERTEX PDF):** Claude prompt had no guidance on alternative field names (`Item Number` → article_no, `Composition(%)` → content, width in cm → convert to inches, `rNY` = Recycled Nylon, etc.). Also no guidance on deriving company name from branding text when no explicit "Mill Name" field exists.
- **Root Cause (empty template):** No detection of unfilled templates — a file with <2 key fields filled would be imported as a junk record.
- **Fix:**
  - `fileParser.js`: Added `detectXlsxFormat` (3-way: houdini / vertical-kv / default) and `parseVerticalKvFormat` for col A=label, col B=sub-label, col C=value sheets.
  - `anthropic.js`: Massively expanded extraction prompt with field mapping aliases, unit conversion hints (cm→inches, composition abbreviations), filename-based company name fallback, logo-only mill name guidance.
  - `anthropic.js`: Added empty template detection — if <2 of 5 key fields (article_no, content, weight_gsm, fabric_type, company_name) are filled after extraction, throws `EMPTY_TEMPLATE` error to prevent junk record insertion.
- **Files changed:** `backend/services/fileParser.js`, `backend/services/anthropic.js`
- **Fixed:** 2026-05-11
- **Note:** XLSX vertical-kv parser remains active. PDF/DOCX parsing and prompt field-hints superseded by BUG-009 (Anthropic document API + document-path prompt).

---

## BUG-006
- **FR:** FR-011 (FTP Watch Folder / Background Sync)
- **Severity:** High
- **Status:** Partially fixed — stop signal implemented, end-to-end verification pending
- **Description:** Stop button has no effect — sync continues until all files are processed
- **Symptoms:** Clicking Stop during a bulk sync does nothing; sync continues to completion; no way to abort a long-running import
- **Root Cause 1:** No stop endpoint existed. There was no `POST /settings/sync/stop` route — the frontend had nowhere to send the stop signal.
- **Root Cause 2:** Even if `syncState.running` were set to `false` externally, the `runSync()` for-loop never checked it. `syncState.running = false` only happened in the `finally` block after all files completed. The loop had zero early-exit checks.
- **Fix:**
  - `backend/routes/admin.js`: Added `POST /settings/sync/stop` endpoint — sets `syncState.running = false` immediately and returns `{ success: true }`.
  - `backend/routes/admin.js`: Added `if (!syncState.running) break` check at the **top** of the for-loop (before any file processing) so each iteration checks the flag first.
  - `backend/routes/admin.js`: Changed both 1300ms inter-file delays to `if (syncState.running) await new Promise(...)` so a stop signal skips the delay and the next loop iteration's top-of-loop check fires immediately, halting within ≤1 file.
- **Files changed:** `backend/routes/admin.js`
- **Fixed:** 2026-05-11 (backend only; full verification pending)
- **Remaining:** Frontend Stop button must call `POST /api/admin/settings/sync/stop`, then poll `/status` until `running=false`. Verify end-to-end: start sync → click Stop → confirm halt within 1–2 files.

---

## BUG-007
- **FR:** FR-060, FR-065 (Watch Folder + Background Sync)
- **Severity:** Low
- **Status:** Known issue — no fix applied
- **Description:** Changing the watch folder path while a bulk sync is running causes the active sync to continue scanning the old folder while the watcher restarts on the new path.
- **Symptoms:** If admin changes the watch folder mid-sync, the two operations run in parallel on different paths. No data corruption; sync completes normally on the old path.
- **Root Cause:** No guard in the watch folder update endpoint checks `syncState.running` before applying the change. The watcher restarts immediately regardless of sync state.
- **Recommended fix:** Check `syncState.running` in the watch folder update handler; either return 409 Conflict (blocking the change) or call the stop signal first before restarting the watcher.
- **Files to change:** `backend/routes/admin.js` (watch folder PUT/POST endpoint)

---

## BUG-008
- **FR:** FR-014 (Multi-format Parsing)
- **Severity:** Critical
- **Status:** Fixed
- **Description:** Standard FDS DOCX format (4-6 column tables) not parsed correctly — affects the MAJORITY of supplier datasheets
- **Symptoms:** Fabrics imported with blank fields despite DOCX containing full FDS tables
- **Format:**
  - Multi-column table: Col 0 = field label, Col 1 = value, Col 2 = field label, Col 3 = value
  - e.g. `['RAW MATERIAL #:', 'W9760', 'DATE:', '2024/12/24']`
  - e.g. `['MILL NAME:', 'Shanghai Jiuyu', 'COO:', 'China']`
  - Some rows = merged-cell section headers (single unique value)
  - Some rows = label in col 0, value spanning cols 1-3
- **Root Cause:** `extractDocxTables()` treats first cell as label and all remaining cells as one joined value (`deduped.slice(1).join(' | ')`). For 4-col FDS rows this produces `RAW MATERIAL #:: W9760 | DATE: | 2024/12/24` instead of two separate `label: value` pairs. Claude cannot parse the garbled output and leaves fields blank.
- **Fix:**
  - `backend/services/fileParser.js`: Rewrote `extractDocxTables()` with a `formatTableRow(cells)` helper that handles FDS row types by cell count:
    - 1 cell → `### section header`
    - 2 cells → `label: value`
    - 4 cells → two separate `label: value` pairs (FDS standard layout)
    - 3 cells → `label: value` from first two (trailing cell dropped)
    - 5+ cells → pipe-joined fallback
  - Added `cleanCell()`: strips `"Click here to enter text."` boilerplate, collapses whitespace
  - Added `normalizeLabel()`: strips asterisks/trailing colons; maps `RAW MATERIAL` → `Article No / Raw Material`, `MILL NAME` → `Mill Name / Supplier`
  - Empty rows (all cells empty after cleanup) and `/`-only values are skipped
- **Verified against:**
  - `1.FDS_Shanghai Jiuyu_S26_W9760_JP2204015_241224.docx` → company=Shanghai Jiuyu Textile Technology Co., Ltd., article=JP2204015, coo=China, weight=104 G/M2, width=56 ✓
  - `1.Formosa W2231 M1161-3012KCCU S26.DOCX` → company=FORMOSA TAFFETA(ZHONG SHAN)CO.,LTD., article=M1161-3012KCCU, weight=75 g/M2, width=56, price=1.69 usd/yd ✓
- **Note:** Superseded by BUG-009 fix for PDF/DOCX; XLSX formatTableRow improvements remain active.
- **Files changed:** `backend/services/fileParser.js`
- **Fixed:** 2026-05-11

---

## BUG-009
- **FR:** FR-014 (Multi-format Parsing)
- **Severity:** Critical
- **Status:** Fixed
- **Description:** Root cause of ALL parsing bugs — local npm parsers (mammoth, pdf-parse, xlsx) lose table structure, layout, and semantic meaning. Every new file format requires manual parser fixes (BUG-003 through BUG-008 are all symptoms of this).
- **Fix:** Send PDF and DOCX files directly to the Anthropic API as base64 document blocks (native document API). Claude receives the original file with full layout, tables, and formatting intact — no information loss from local text extraction. XLSX/PPTX continue to use local parsers (already working well). Added `readFileAsBase64()` to `fileParser.js`; updated `extractFabricData()` in `anthropic.js` to accept `filePath` as 3rd param and switch to document API path for PDF/DOCX; updated both call sites in `admin.js` (upload route + runSync loop) and `folderWatcher.js` `processFile()` to pass `filePath`.
- **Files changed:** `backend/services/fileParser.js`, `backend/services/anthropic.js`, `backend/routes/admin.js`, `backend/services/folderWatcher.js`
- **Fixed:** 2026-05-11
- **Note:** This fix permanently supersedes BUG-003, BUG-004, BUG-005, and BUG-008 for PDF formats. XLSX format-specific parsers (BUG-003 Houdini, BUG-005 vertical-kv) remain active and are still used.
- **Regression fixed (2026-05-12):** Initial BUG-009 implementation also routed DOCX through the document API, which returned 400 errors ("Input should be 'application/pdf'"). Fixed by restricting `useDocumentApi` to `.pdf` only. DOCX uses the mammoth/JSZip text path. Commit: `fix(FR-014): restrict document API to PDF only`.

---

## BUG-010
- **FR:** FR-001 (Auth), FR-031 (Fabric Library), All DB-dependent features
- **Severity:** Critical
- **Status:** Fixed
- **Date discovered:** 2026-05-15
- **Description:** App completely non-functional after 2 days idle — register returns "Unexpected end of JSON input", fabrics stuck on "Loading...", health check returns `{"status":"error","db":""}`
- **Root Causes (3 compounding issues):**
  1. Neon free tier auto-suspends compute after 5 days idle. When suspended, all DB connections fail silently.
  2. Port 5432 (standard PostgreSQL) blocked by ISP/network. After switching to `@neondatabase/serverless` WebSocket driver (port 443), connections still failed because…
  3. dotenv path was wrong. `database.js` used a relative path that resolved correctly when Claude Code ran the server (from project root) but failed when server was started manually from `backend/` subfolder.
     - `__dirname` in `backend/database.js` = `C:\Ha\dloom\fabric-ai-v2\backend`
     - `.env` is at `C:\Ha\dloom\.env`
     - Wrong path: `require('dotenv').config()` → looks in `backend/` folder
     - Correct path: `require('dotenv').config({ path: path.resolve(__dirname, '../../.env') })`
     - Result: `DATABASE_URL` was `undefined` → pool connected to `localhost:5432` (default) → failed
- **Fix sequence:**
  1. Resumed Neon compute via dashboard (was suspended 2 days)
  2. Switched `pg` driver → `@neondatabase/serverless` + `ws` (bypasses port 5432 block): `npm install @neondatabase/serverless ws`
  3. Fixed dotenv path in `database.js`: `const path = require('path')` / `require('dotenv').config({ path: path.resolve(__dirname, '../../.env') })`
  4. Added keep-alive ping every 4 days to prevent future Neon suspension
- **Files changed:** `backend/database.js`, `backend/package.json`
- **Prevention:**
  - Keep-alive ping every 4 days prevents Neon suspension
  - Neon serverless driver works on any network (port 443)
  - dotenv path now uses `path.resolve(__dirname)` — works regardless of which directory `node server.js` is run from

---

## Summary Table

| Bug | FR | Severity | Status |
|-----|----|----------|--------|
| BUG-001 | FR-031 | High | ✅ Fixed |
| BUG-002 | FR-011 | High | ✅ Fixed |
| BUG-003 | FR-014 | High | ✅ Fixed (superseded by BUG-009 for PDF; XLSX parser active) |
| BUG-004 | FR-014 | High | ✅ Fixed (superseded by BUG-009; DOCX still uses text path) |
| BUG-005 | FR-014 | High | ✅ Fixed (superseded by BUG-009 for PDF; XLSX vertical-kv active) |
| BUG-006 | FR-011 | High | ⚠ Partially fixed — backend done, verification pending |
| BUG-007 | FR-060 | Low | 🔲 Known issue — no fix applied |
| BUG-008 | FR-014 | Critical | ✅ Fixed (superseded by BUG-009 for PDF; XLSX improvements active) |
| BUG-009 | FR-014 | Critical | ✅ Fixed (PDF document API + DOCX API restriction follow-up) |
| BUG-010 | FR-001, FR-031 | Critical | ✅ Fixed |
