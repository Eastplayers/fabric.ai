const crypto = require('crypto');
const fs = require('fs');
const { pool } = require('../database');

function computeHash(filePath) {
  const buffer = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(buffer).digest('hex');
}

async function isAlreadyImported(hash) {
  const { rows } = await pool.query(
    'SELECT id, status FROM import_log WHERE file_hash = $1',
    [hash]
  );
  if (rows.length === 0) return false;
  // Only skip files that were previously imported successfully.
  // Error and stuck-processing rows must be retried on the next sync.
  return rows[0].status === 'success';
}

async function isKnowledgeFileImported(hash) {
  const { rows } = await pool.query(
    'SELECT id FROM knowledge_files WHERE file_hash = $1',
    [hash]
  );
  return rows.length > 0;
}

/**
 * Upsert an import_log row (ON CONFLICT file_hash).
 * Used to update 'processing' → final status within the same import run.
 *
 * fabricIdOrOpts: number (backward-compat) OR object { fabricId, errorMsg, action, manualFieldsKept }
 */
async function logImport(fileName, filePath, hash, status, fabricIdOrOpts = null, errorMsg = null) {
  let fabricId = null, action = null, manualFieldsKept = null, errMsg = errorMsg;

  if (fabricIdOrOpts !== null && typeof fabricIdOrOpts === 'object') {
    fabricId = fabricIdOrOpts.fabricId ?? null;
    errMsg = fabricIdOrOpts.errorMsg ?? errorMsg;
    action = fabricIdOrOpts.action ?? null;
    manualFieldsKept = fabricIdOrOpts.manualFieldsKept ?? null;
  } else {
    fabricId = fabricIdOrOpts;
  }

  await pool.query(
    `INSERT INTO import_log (file_name, file_path, file_hash, status, fabric_id, error_message, action, manual_fields_kept)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (file_hash) DO UPDATE SET
       status = EXCLUDED.status,
       fabric_id = EXCLUDED.fabric_id,
       error_message = EXCLUDED.error_message,
       action = COALESCE(EXCLUDED.action, import_log.action),
       manual_fields_kept = COALESCE(EXCLUDED.manual_fields_kept, import_log.manual_fields_kept)`,
    [fileName, filePath, hash, status, fabricId, errMsg, action, manualFieldsKept]
  );
}

/**
 * Insert a brand-new import_log row without conflict handling.
 * Used for updated-file imports (new hash, same file name) — there is no
 * existing row with this hash, so a plain INSERT is correct.
 */
async function insertImportLog(fileName, filePath, hash, status, opts = {}) {
  const { fabricId = null, errorMsg = null, action = null, manualFieldsKept = null } = opts;
  await pool.query(
    `INSERT INTO import_log (file_name, file_path, file_hash, status, fabric_id, error_message, action, manual_fields_kept)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [fileName, filePath, hash, status, fabricId, errorMsg, action, manualFieldsKept]
  );
}

module.exports = { computeHash, isAlreadyImported, isKnowledgeFileImported, logImport, insertImportLog };
