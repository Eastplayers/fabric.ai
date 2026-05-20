# PLAN — Data Integrity Fixes (5 Features)

## Summary
Add smart re-import protection so manual admin edits are never overwritten by AI,
detect file updates (same name, new hash), refresh embeddings after edits, and
surface import action badges + lock icons in the UI.

## Phases

- [x] Phase 1 — DB Migrations (`database.js`) ✓ already present
  - Add `manually_edited_fields TEXT[]`, `source_file_hash TEXT`, `last_ai_sync TIMESTAMPTZ` to `fabrics`
  - Add `action TEXT`, `manual_fields_kept INTEGER` to `import_log`

- [x] Phase 2 — New service `backend/services/fabricHelpers.js` ✓ already complete
  - `FABRIC_FIELDS`, `EMBED_FIELDS`, `buildFabricDescription`
  - `detectChangedFields`, `mergeFields`, `findExistingFabric`

- [x] Phase 3 — `backend/services/fileHasher.js` ✓ complete
  - `logImport` accepts opts object `{ fabricId, errorMsg, action, manualFieldsKept }`
  - `insertImportLog` plain INSERT for updated-file rows (no ON CONFLICT)

- [x] Phase 4 — `PUT /fabrics/:id` in `backend/routes/admin.js` ✓ complete
  - Track `manually_edited_fields`, re-embed when EMBED_FIELDS change

- [x] Phase 5 — `POST /upload` in `backend/routes/admin.js` ✓ complete
  - Detect updated files (same name, new hash); merge + re-embed; `insertImportLog`

- [x] Phase 6 — `runSync()` in `backend/routes/admin.js` ✓ complete
  - Mirror Phase 5 detect-updated-file logic (inline in runSync loop)

- [x] Phase 7 — Frontend `AdminPage.jsx` ✓ complete
  - Import Log: Action column with colored badges (imported=green, updated=blue, error=red)
  - FabricsManageTab: `✏ X edits` badge (purple) for locked rows
  - FabricEditModal: 🔒/🔓 per-field lock buttons + "Clear all locks"

## Execution Plan

### Step 1 (next): Commit existing fixes
- Commit all pending changes under `fix(FR-011/031): bug fixes 001-005`

### Step 2: Phase 1 — DB Migrations
- Edit `backend/database.js` setup() to add 5 new columns

### Step 3: Phase 2 — fabricHelpers.js
- Create new service file

### Step 4: Phase 4 — PUT /fabrics/:id
- Scope: `admin.js` only

### Step 5: Phase 5+6 — Upload + FolderWatcher
- Scope: `admin.js`, `folderWatcher.js`

### Step 6: Phase 7 — Frontend
- Scope: `AdminPage.jsx` only

### Step 7: Verify + commit
