const path = require('path');
const fs = require('fs');
const router = require('express').Router();
const multer = require('multer');
const { pool } = require('../database');
const { computeHash, isAlreadyImported, isKnowledgeFileImported, logImport, insertImportLog } = require('../services/fileHasher');
const { FABRIC_FIELDS, EMBED_FIELDS, buildFabricDescription, detectChangedFields, mergeFields, findExistingFabric } = require('../services/fabricHelpers');
const { parseFile } = require('../services/fileParser');
const { extractFabricData, getAnthropicKey, getRateLimitHits, resetRateLimitHits } = require('../services/anthropic');
const { createEmbedding, getVoyageKey } = require('../services/voyage');
const { processKnowledgeFile, chunkMarkdown } = require('../services/knowledgeProcessor');
const { startWatcher, stopWatcher, isWatcherActive } = require('../services/folderWatcher');

const UPLOADS_DIR = path.resolve(__dirname, '../uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const upload = multer({
  dest: UPLOADS_DIR,
  limits: { fileSize: 50 * 1024 * 1024 },
});

// ── Shared helpers ────────────────────────────────────────────────────────

async function findOrCreateMill(companyName) {
  if (!companyName) companyName = 'Unknown Mill';
  const { rows } = await pool.query(
    'SELECT id, company_name, initials FROM mills WHERE LOWER(company_name) = LOWER($1)',
    [companyName]
  );
  if (rows.length) return rows[0];

  const initials = companyName
    .split(/\s+/).map(w => w[0]).filter(Boolean).join('').toUpperCase().slice(0, 4);

  const { rows: [mill] } = await pool.query(
    'INSERT INTO mills (company_name, initials) VALUES ($1, $2) RETURNING id, company_name, initials',
    [companyName, initials]
  );
  return mill;
}

async function findOrCreateLocation(millId, coo) {
  if (!coo) coo = 'Unknown';
  const { rows } = await pool.query(
    'SELECT * FROM mill_locations WHERE mill_id = $1 AND LOWER(coo) = LOWER($2)',
    [millId, coo]
  );
  if (rows.length) return rows[0];

  const { rows: [loc] } = await pool.query(
    'INSERT INTO mill_locations (mill_id, coo) VALUES ($1, $2) RETURNING *',
    [millId, coo]
  );
  return loc;
}

function cleanupUpload(filePath) {
  try { fs.unlinkSync(filePath); } catch {}
}

function listFilesRecursive(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, exts));
    } else if (exts.includes(path.extname(entry.name).toLowerCase())) {
      results.push(full);
    }
  }
  return results;
}

// ── Duplicate detection helpers ───────────────────────────────────────────

/** Levenshtein edit distance */
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => i || j)
  );
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
  return dp[m][n];
}

function norm(s) {
  return (s || '').toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * HARD RULE 1: article numbers must be identical OR edit distance < 2.
 * Returns { pass, exact } where exact=true means identical.
 */
function articleMatch(a, b) {
  if (!a || !b) return { pass: false, exact: false };
  const na = norm(a);
  const nb = norm(b);
  const dist = levenshtein(na, nb);
  return { pass: dist < 2, exact: dist === 0 };
}

/**
 * HARD RULE 2: fabric type must match after normalization.
 * Strips parenthetical suffixes, filler words, and punctuation so
 * "WARP KNIT(MESH)" == "Warp Knit (Mesh) Fabric".
 */
function fabricTypeMatch(a, b) {
  if (!a || !b) return false;
  const clean = s => norm(s)
    .replace(/\([^)]*\)/g, '')               // remove (parenthetical)
    .replace(/\b(fabric|fiber|material|with|and|or)\b/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean(a) === clean(b);
}

/**
 * HARD RULE 3: fiber content must match after normalization.
 * Strips punctuation/separators so "82% NYLON / 18% SPANDEX" == "82% NYLON 18% SPANDEX".
 */
function contentMatch(a, b) {
  if (!a || !b) return false;
  const clean = s => norm(s)
    .replace(/[^a-z0-9% ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean(a) === clean(b);
}

/** Parse the first numeric value from a GSM string like "305-310 GSM" → 305 */
function parseGsm(s) {
  if (!s) return null;
  const m = String(s).match(/[\d.]+/);
  return m ? parseFloat(m[0]) : null;
}

/**
 * HARD RULE 4: weights within ±5% of each other.
 */
function gsmMatch(a, b) {
  const ga = parseGsm(a);
  const gb = parseGsm(b);
  if (ga === null || gb === null || ga === 0 || gb === 0) return false;
  return Math.abs(ga - gb) / Math.max(ga, gb) <= 0.05;
}

/** Parse first number from a price string */
function parsePrice(s) {
  const m = String(s || '').match(/[\d.]+/);
  return m ? parseFloat(m[0]) : null;
}

function priceClose(a, b) {
  const pa = parsePrice(a);
  const pb = parsePrice(b);
  if (!pa || !pb) return false;
  return Math.abs(pa - pb) / Math.max(pa, pb) <= 0.10;
}

function finishClose(a, b) {
  const fa = norm(a);
  const fb = norm(b);
  return fa && fb && fa !== 'n/a' && fb !== 'n/a' && fa === fb;
}

/**
 * Confidence label per spec thresholds.
 */
function confidenceLabel(c) {
  if (c >= 0.91) return 'Near-certain duplicate';
  if (c >= 0.80) return 'Likely duplicate';
  return 'Possible duplicate';
}

// ── Duplicate scan ────────────────────────────────────────────────────────

async function runDuplicateScan() {
  let fabricPairs = 0;
  let millPairs   = 0;

  // Pull all fabrics with mill/location context
  const { rows: fabrics } = await pool.query(`
    SELECT f.id, f.article_no, f.fabric_type, f.content, f.weight_gsm,
           f.finish, f.bulk_price_usd,
           ml.coo, m.company_name
    FROM fabrics f
    JOIN mill_locations ml ON f.location_id = ml.id
    JOIN mills m ON ml.mill_id = m.id
  `);

  for (let i = 0; i < fabrics.length; i++) {
    for (let j = i + 1; j < fabrics.length; j++) {
      const a = fabrics[i];
      const b = fabrics[j];

      // ── Hard rules — ALL four must pass ──────────────────────────────
      const article = articleMatch(a.article_no, b.article_no);
      if (!article.pass)                                    continue;
      if (!fabricTypeMatch(a.fabric_type, b.fabric_type))  continue;
      if (!contentMatch(a.content, b.content))              continue;
      if (!gsmMatch(a.weight_gsm, b.weight_gsm))           continue;

      // ── Base confidence (60%) + boosters ─────────────────────────────
      let confidence = 0.60;
      const signals  = [
        'Similar article no',
        'Matching fabric type',
        'Matching fiber content',
        'Matching GSM (±5%)',
      ];

      if (article.exact) {
        confidence += 0.20;
        signals[0] = 'Identical article no';
      }
      if (norm(a.company_name) === norm(b.company_name)) {
        confidence += 0.10; signals.push('Same mill');
      }
      if (norm(a.coo) === norm(b.coo)) {
        confidence += 0.05; signals.push('Same COO');
      }
      if (priceClose(a.bulk_price_usd, b.bulk_price_usd)) {
        confidence += 0.10; signals.push('Similar price');
      }
      if (finishClose(a.finish, b.finish)) {
        confidence += 0.10; signals.push('Same finish');
      }

      confidence = Math.min(confidence, 1.0);
      if (confidence < 0.60) continue; // below threshold — ignore

      // Skip if already recorded
      const { rows: existing } = await pool.query(
        `SELECT id FROM duplicate_candidates WHERE type='fabric'
         AND ((entity_a_id=$1 AND entity_b_id=$2) OR (entity_a_id=$2 AND entity_b_id=$1))`,
        [a.id, b.id]
      );
      if (existing.length) continue;

      const label  = confidenceLabel(confidence);
      const reason = `${label}: ${signals.join(', ')}`;

      await pool.query(
        `INSERT INTO duplicate_candidates (type, entity_a_id, entity_b_id, confidence, reason)
         VALUES ('fabric', $1, $2, $3, $4)`,
        [a.id, b.id, confidence, reason]
      );
      fabricPairs++;
    }
  }

  // ── Mill dedup: same company name ─────────────────────────────────────
  const { rows: sameName } = await pool.query(`
    SELECT a.id AS a_id, b.id AS b_id
    FROM mills a JOIN mills b ON a.id < b.id
    WHERE LOWER(a.company_name) = LOWER(b.company_name)
  `);

  for (const { a_id, b_id } of sameName) {
    const { rows: existing } = await pool.query(
      `SELECT id FROM duplicate_candidates WHERE type='mill'
       AND ((entity_a_id=$1 AND entity_b_id=$2) OR (entity_a_id=$2 AND entity_b_id=$1))`,
      [a_id, b_id]
    );
    if (existing.length) continue;
    await pool.query(
      `INSERT INTO duplicate_candidates (type, entity_a_id, entity_b_id, confidence, reason)
       VALUES ('mill', $1, $2, 0.99, 'Near-certain duplicate: Same company name')`,
      [a_id, b_id]
    );
    millPairs++;
  }

  return { fabricPairs, millPairs };
}

// ── Fabric upload ─────────────────────────────────────────────────────────

router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const filePath = req.file.path;
  const fileName = req.file.originalname;

  try {
    const hash = computeHash(filePath);
    const already = await isAlreadyImported(hash);
    if (already) {
      cleanupUpload(filePath);
      return res.json({ skipped: true, reason: 'duplicate' });
    }

    const anthropicKey = await getAnthropicKey();
    if (!anthropicKey) {
      cleanupUpload(filePath);
      return res.status(400).json({ error: 'Anthropic API key not configured. Add it in Admin → API Keys before uploading fabrics.' });
    }

    // Check if this is an updated version of a previously imported file (same name, new hash)
    const { rows: prevLogRows } = await pool.query(
      `SELECT id FROM import_log WHERE file_name = $1 AND file_hash != $2 LIMIT 1`,
      [fileName, hash]
    );
    const isUpdatedFile = prevLogRows.length > 0;

    const rawText = await parseFile(filePath, fileName);
    const fabricData = await extractFabricData(rawText, fileName, filePath);
    const mill = await findOrCreateMill(fabricData.company_name);
    const location = await findOrCreateLocation(mill.id, fabricData.coo);

    if (isUpdatedFile) {
      // ── MERGE PATH: same filename, different content ──
      const existingFabric = await findExistingFabric(fabricData.article_no, location.id);
      if (existingFabric) {
        const { merged, keptCount } = mergeFields(existingFabric, fabricData);

        // Build SET clause for all merged fields
        const sets = FABRIC_FIELDS.map((f, i) => `${f}=$${i + 1}`);
        const vals = FABRIC_FIELDS.map(f => merged[f] ?? null);
        const paramIdx = vals.length;

        const { rows: [updatedFabric] } = await pool.query(
          `UPDATE fabrics
           SET ${sets.join(', ')},
               raw_text=$${paramIdx + 1},
               source_file=$${paramIdx + 2},
               source_file_hash=$${paramIdx + 3},
               last_ai_sync=NOW()
           WHERE id=$${paramIdx + 4}
           RETURNING *`,
          [...vals, rawText, fileName, hash, existingFabric.id]
        );

        // Re-embed if content-relevant fields changed
        const changedInMerge = detectChangedFields(existingFabric, merged, EMBED_FIELDS);
        if (changedInMerge.length) {
          const desc = buildFabricDescription(updatedFabric);
          const embedding = await createEmbedding(desc);
          if (embedding) {
            await pool.query('UPDATE fabrics SET embedding=$1 WHERE id=$2',
              [JSON.stringify(embedding), updatedFabric.id]);
          }
        }

        await insertImportLog(fileName, filePath, hash, 'success', {
          fabricId: updatedFabric.id, action: 'updated', manualFieldsKept: keptCount,
        });
        cleanupUpload(filePath);
        runDuplicateScan().catch(err => console.error('[dup-scan]', err.message));
        console.log(`[upload] Updated fabric id=${updatedFabric.id} — AI provided ${FABRIC_FIELDS.length - keptCount} fields, kept ${keptCount} manual edits`);
        return res.json({ success: true, action: 'updated', keptCount, fabric: updatedFabric, mill, location });
      }
      // No matching fabric by article_no+location → fall through to INSERT as new
    }

    // ── INSERT PATH: new file ──
    await logImport(fileName, filePath, hash, 'processing');

    const embedding = await createEmbedding(rawText);

    const { rows: [fabric] } = await pool.query(
      `INSERT INTO fabrics (
        location_id, article_no, fabric_type, content, weight_gsm, width_inches,
        construction, finish, shrinkage, dye_method,
        bulk_moq_yards, bulk_moq_order, bulk_price_usd, bulk_lead_time,
        sms_moq_yards, sms_price_usd, sms_lead_time, sms_upcharge,
        certifications, care_instructions, additional_comments,
        raw_text, source_file, source_file_hash, last_ai_sync, embedding
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,NOW(),$25
      ) RETURNING *`,
      [
        location.id,
        fabricData.article_no, fabricData.fabric_type, fabricData.content,
        fabricData.weight_gsm, fabricData.width_inches, fabricData.construction,
        fabricData.finish, fabricData.shrinkage, fabricData.dye_method,
        fabricData.bulk_moq_yards, fabricData.bulk_moq_order, fabricData.bulk_price_usd,
        fabricData.bulk_lead_time, fabricData.sms_moq_yards, fabricData.sms_price_usd,
        fabricData.sms_lead_time, fabricData.sms_upcharge, fabricData.certifications,
        fabricData.care_instructions, fabricData.additional_comments,
        rawText, fileName, hash,
        embedding ? JSON.stringify(embedding) : null,
      ]
    );

    await logImport(fileName, filePath, hash, 'success', { fabricId: fabric.id, action: 'imported' });
    cleanupUpload(filePath);

    runDuplicateScan().catch(err => console.error('[dup-scan]', err.message));

    res.json({ success: true, action: 'imported', fabric, mill, location });
  } catch (err) {
    cleanupUpload(filePath);
    res.status(500).json({ error: err.message });
  }
});

// ── Knowledge upload ──────────────────────────────────────────────────────

router.post('/knowledge/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const filePath = req.file.path;
  const fileName = req.file.originalname;
  const { category = '', description = '' } = req.body;

  try {
    const hash = computeHash(filePath);
    const already = await isKnowledgeFileImported(hash);
    if (already) {
      cleanupUpload(filePath);
      return res.json({ skipped: true });
    }

    const result = await processKnowledgeFile(filePath, fileName, category);
    cleanupUpload(filePath);

    if (!result) return res.json({ skipped: true });

    if (description) {
      await pool.query('UPDATE knowledge_files SET description=$1 WHERE id=$2', [description, result.file.id]);
    }

    res.json({ success: true, file: result.file, chunkCount: result.chunkCount });
  } catch (err) {
    cleanupUpload(filePath);
    res.status(500).json({ error: err.message });
  }
});

// ── Knowledge management ──────────────────────────────────────────────────

router.get('/knowledge', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM knowledge_files ORDER BY uploaded_at DESC'
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/knowledge/:id', async (req, res) => {
  try {
    const { rows: [file] } = await pool.query(
      'SELECT * FROM knowledge_files WHERE id = $1',
      [req.params.id]
    );
    if (!file) return res.status(404).json({ error: 'Not found' });

    await pool.query('DELETE FROM knowledge_chunks WHERE file_id = $1', [file.id]);
    await pool.query('DELETE FROM knowledge_files WHERE id = $1', [file.id]);

    try { fs.unlinkSync(file.md_path); } catch {}

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/knowledge/:id/preview', async (req, res) => {
  try {
    const { rows: [file] } = await pool.query(
      'SELECT * FROM knowledge_files WHERE id = $1',
      [req.params.id]
    );
    if (!file) return res.status(404).json({ error: 'Not found' });

    const content = fs.existsSync(file.md_path)
      ? fs.readFileSync(file.md_path, 'utf8')
      : '(file not found on disk)';

    res.json({ content });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/knowledge/:id/reprocess', async (req, res) => {
  try {
    const { rows: [file] } = await pool.query(
      'SELECT * FROM knowledge_files WHERE id = $1',
      [req.params.id]
    );
    if (!file) return res.status(404).json({ error: 'Not found' });
    if (!fs.existsSync(file.md_path)) {
      return res.status(400).json({ error: 'Markdown file not found on disk' });
    }

    await pool.query('DELETE FROM knowledge_chunks WHERE file_id = $1', [file.id]);
    await pool.query("UPDATE knowledge_files SET status='processing', chunk_count=0 WHERE id=$1", [file.id]);

    const md = fs.readFileSync(file.md_path, 'utf8');
    const chunks = chunkMarkdown(md);
    let inserted = 0;

    for (let i = 0; i < chunks.length; i++) {
      const embedding = await createEmbedding(chunks[i]);
      await pool.query(
        `INSERT INTO knowledge_chunks (file_id, chunk_index, content, embedding)
         VALUES ($1, $2, $3, $4)`,
        [file.id, i, chunks[i], embedding ? JSON.stringify(embedding) : null]
      );
      inserted++;
    }

    await pool.query(
      "UPDATE knowledge_files SET chunk_count=$1, status='ready' WHERE id=$2",
      [inserted, file.id]
    );

    res.json({ success: true, chunkCount: inserted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Fabrics ───────────────────────────────────────────────────────────────

router.get('/fabrics', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT f.*,
             ml.coo, ml.country_flag, ml.lead_time_sms, ml.lead_time_bulk,
             ml.moq_yards, ml.price_from,
             m.id AS mill_id, m.company_name, m.initials
      FROM fabrics f
      JOIN mill_locations ml ON f.location_id = ml.id
      JOIN mills m ON ml.mill_id = m.id
      ORDER BY f.imported_at DESC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/fabrics/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM fabrics WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Fabric list (paginated) ───────────────────────────────────────────────

router.get('/fabrics/list', async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(100, parseInt(req.query.limit) || 50);
    const offset = (page - 1) * limit;
    const { search, coo, type } = req.query;

    const conds = []; const params = []; let i = 1;
    if (search) {
      conds.push(`(LOWER(f.article_no) LIKE $${i} OR LOWER(f.content) LIKE $${i} OR LOWER(m.company_name) LIKE $${i})`);
      params.push(`%${search.toLowerCase()}%`); i++;
    }
    if (coo)  { conds.push(`LOWER(ml.coo)         LIKE $${i++}`); params.push(`%${coo.toLowerCase()}%`); }
    if (type) { conds.push(`LOWER(f.fabric_type)  LIKE $${i++}`); params.push(`%${type.toLowerCase()}%`); }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const { rows: [{ total }] } = await pool.query(
      `SELECT COUNT(*)::int AS total FROM fabrics f
       JOIN mill_locations ml ON f.location_id = ml.id
       JOIN mills m ON ml.mill_id = m.id ${where}`, params
    );

    const { rows: fabrics } = await pool.query(
      `SELECT f.*, ml.coo, ml.country_flag, ml.lead_time_sms, ml.lead_time_bulk,
              ml.moq_yards, ml.price_from,
              m.id AS mill_id, m.company_name, m.initials
       FROM fabrics f
       JOIN mill_locations ml ON f.location_id = ml.id
       JOIN mills m ON ml.mill_id = m.id
       ${where}
       ORDER BY f.imported_at DESC
       LIMIT $${i} OFFSET $${i+1}`,
      [...params, limit, offset]
    );

    const { rows: cooRows }  = await pool.query(
      `SELECT DISTINCT ml.coo FROM mill_locations ml JOIN fabrics f ON f.location_id=ml.id ORDER BY ml.coo`
    );
    const { rows: typeRows } = await pool.query(
      `SELECT DISTINCT fabric_type FROM fabrics WHERE fabric_type IS NOT NULL AND fabric_type!='' ORDER BY fabric_type`
    );

    res.json({
      fabrics, total, page,
      pages: Math.ceil(total / limit) || 1,
      allCoo:   cooRows.map(r => r.coo),
      allTypes: typeRows.map(r => r.fabric_type),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Fabric update ─────────────────────────────────────────────────────────

router.put('/fabrics/:id', async (req, res) => {
  try {
    // Pre-fetch existing row so we can detect changes and preserve lock list
    const { rows: [existing] } = await pool.query('SELECT * FROM fabrics WHERE id=$1', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    // Only update fields in the allowed list
    const updates = Object.entries(req.body).filter(([k]) => FABRIC_FIELDS.includes(k));
    if (!updates.length) return res.status(400).json({ error: 'No valid fields' });

    // Detect which incoming fields actually changed vs the existing row
    const incomingObj = Object.fromEntries(updates);
    const changedFields = detectChangedFields(existing, incomingObj, FABRIC_FIELDS);

    // Respect any locks the frontend sent (user may have cleared some); union with newly changed fields
    const sentLocks = Array.isArray(req.body.manually_edited_fields)
      ? req.body.manually_edited_fields
      : (existing.manually_edited_fields || []);
    const newLocks = [...new Set([...sentLocks, ...changedFields])];

    // Build parameterised UPDATE — field values first, then manually_edited_fields, then id
    const sets = [...updates.map(([k], i) => `${k}=$${i + 1}`),
                  `manually_edited_fields=$${updates.length + 1}`];
    const vals = [...updates.map(([, v]) => v), newLocks, req.params.id];

    const { rows: [fabric] } = await pool.query(
      `UPDATE fabrics SET ${sets.join(', ')} WHERE id=$${vals.length} RETURNING *`, vals
    );
    if (!fabric) return res.status(404).json({ error: 'Not found' });

    // Fix 5: Re-embed if any embedding-relevant field changed
    if (changedFields.some(f => EMBED_FIELDS.includes(f))) {
      const desc = buildFabricDescription(fabric);
      const embedding = await createEmbedding(desc);
      if (embedding) {
        await pool.query('UPDATE fabrics SET embedding=$1 WHERE id=$2',
          [JSON.stringify(embedding), fabric.id]);
        fabric.embedding = null; // don't send 1024-dim vector to client
      }
    }

    res.json(fabric);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Fabric re-embed ───────────────────────────────────────────────────────

router.post('/fabrics/:id/reembed', async (req, res) => {
  try {
    const { rows: [fabric] } = await pool.query('SELECT * FROM fabrics WHERE id=$1', [req.params.id]);
    if (!fabric) return res.status(404).json({ error: 'Not found' });
    const text = fabric.raw_text ||
      [fabric.article_no, fabric.fabric_type, fabric.content, fabric.weight_gsm,
       fabric.finish, fabric.certifications, fabric.additional_comments].filter(Boolean).join(' ');
    const embedding = await createEmbedding(text);
    if (!embedding) return res.status(400).json({ error: 'Embedding failed — check Voyage API key' });
    await pool.query('UPDATE fabrics SET embedding=$1 WHERE id=$2', [JSON.stringify(embedding), req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Import log ────────────────────────────────────────────────────────────

router.get('/import-log', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM import_log ORDER BY imported_at DESC LIMIT 100'
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/import-log/reset-errors', async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      "DELETE FROM import_log WHERE status IN ('error', 'processing')"
    );
    res.json({ deleted: rowCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Settings ──────────────────────────────────────────────────────────────

router.post('/settings/apikey', async (req, res) => {
  try {
    const { anthropicKey, voyageKey } = req.body;

    if (anthropicKey !== undefined) {
      await pool.query(
        `INSERT INTO settings (key, value, updated_at) VALUES ('anthropic_api_key', $1, NOW())
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=NOW()`,
        [anthropicKey]
      );
    }
    if (voyageKey !== undefined) {
      await pool.query(
        `INSERT INTO settings (key, value, updated_at) VALUES ('voyage_api_key', $1, NOW())
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=NOW()`,
        [voyageKey]
      );
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/settings/watchfolder', async (req, res) => {
  try {
    const { folderPath } = req.body;
    if (!folderPath) return res.status(400).json({ error: 'folderPath required' });
    if (!fs.existsSync(folderPath)) {
      return res.status(400).json({ error: 'Folder does not exist' });
    }

    await pool.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ('watch_folder', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=NOW()`,
      [folderPath]
    );

    startWatcher(folderPath);
    res.json({ success: true, folderPath });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Background sync state (single sync at a time) ────────────────────────

const syncState = {
  running: false, done: false,
  total: 0, processed: 0, skipped: 0,
  currentFile: null, errors: [],
  startedAt: null, finishedAt: null,
  rateLimitHits: 0,
};

/** Wrap a promise with a ms timeout — rejects with descriptive error on expiry. */
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout after ${ms / 1000}s — ${label}`)), ms)
    ),
  ]);
}

async function runSync(watchFolder) {
  resetRateLimitHits();
  Object.assign(syncState, {
    running: true, done: false, errors: [],
    total: 0, processed: 0, skipped: 0,
    currentFile: null, rateLimitHits: 0,
    startedAt: new Date().toISOString(), finishedAt: null,
  });

  try {
    // Log API key status before starting
    const [anthropicKey, voyageKey] = await Promise.all([getAnthropicKey(), getVoyageKey()]);
    console.log(`[sync] Anthropic key: ${anthropicKey ? 'present' : 'MISSING'}, Voyage key: ${voyageKey ? 'present' : 'MISSING'}`);

    const files = listFilesRecursive(watchFolder, ['.pdf', '.docx', '.xlsx']);
    syncState.total = files.length;
    console.log(`[sync] Starting — ${files.length} files in ${watchFolder}`);

    for (const filePath of files) {
      if (!syncState.running) {
        console.log('[sync] Stopped by user request');
        break;
      }
      const fileName = path.basename(filePath);
      syncState.currentFile = fileName;
      try {
        const hash = computeHash(filePath);
        const already = await isAlreadyImported(hash);
        if (already) { syncState.skipped++; continue; }

        if (!anthropicKey) {
          syncState.errors.push({ file: fileName, error: 'no_api_key' });
          await logImport(fileName, filePath, hash, 'error', { errorMsg: 'Anthropic API key not configured' });
          continue;
        }

        await logImport(fileName, filePath, hash, 'processing');

        const rawText = await withTimeout(
          parseFile(filePath, fileName), 30000, `parseFile(${fileName})`
        );

        // Detect updated file (same name, new hash)
        const { rows: prevLogRows } = await pool.query(
          `SELECT id FROM import_log WHERE file_name = $1 AND file_hash != $2 LIMIT 1`,
          [fileName, hash]
        );
        const isUpdatedFile = prevLogRows.length > 0;

        const fabricData = await withTimeout(
          extractFabricData(rawText, fileName, filePath), 30000, `extractFabricData(${fileName})`
        );

        const mill = await findOrCreateMill(fabricData.company_name);
        const location = await findOrCreateLocation(mill.id, fabricData.coo);

        if (isUpdatedFile) {
          const existingFabric = await findExistingFabric(fabricData.article_no, location.id);
          if (existingFabric) {
            // ── MERGE PATH ──
            const { merged, keptCount } = mergeFields(existingFabric, fabricData);
            const sets = FABRIC_FIELDS.map((f, i) => `${f}=$${i + 1}`);
            const vals = FABRIC_FIELDS.map(f => merged[f] ?? null);
            const p = vals.length;
            const { rows: [updatedFabric] } = await pool.query(
              `UPDATE fabrics
               SET ${sets.join(', ')},
                   raw_text=$${p+1}, source_file=$${p+2},
                   source_file_hash=$${p+3}, last_ai_sync=NOW()
               WHERE id=$${p+4} RETURNING *`,
              [...vals, rawText, fileName, hash, existingFabric.id]
            );
            const changed = detectChangedFields(existingFabric, merged, EMBED_FIELDS);
            if (changed.length) {
              const embedding = await withTimeout(
                createEmbedding(buildFabricDescription(updatedFabric)), 30000, `createEmbedding(${fileName})`
              );
              if (embedding) {
                await pool.query('UPDATE fabrics SET embedding=$1 WHERE id=$2',
                  [JSON.stringify(embedding), updatedFabric.id]);
              }
            }
            await insertImportLog(fileName, filePath, hash, 'success',
              { fabricId: updatedFabric.id, action: 'updated', manualFieldsKept: keptCount });
            syncState.processed++;
            syncState.rateLimitHits = getRateLimitHits();
            console.log(`[sync] Updated fabric id=${updatedFabric.id} (${keptCount} manual fields kept) from: ${fileName}`);
            // Rate limit delay before continuing to next file
            if (syncState.running) await new Promise(r => setTimeout(r, 1300));
            continue;
          }
        }

        // ── INSERT PATH ──
        const embedding = await withTimeout(
          createEmbedding(rawText), 30000, `createEmbedding(${fileName})`
        );

        const { rows: [fabric] } = await pool.query(
          `INSERT INTO fabrics (
            location_id, article_no, fabric_type, content, weight_gsm, width_inches,
            construction, finish, shrinkage, dye_method,
            bulk_moq_yards, bulk_moq_order, bulk_price_usd, bulk_lead_time,
            sms_moq_yards, sms_price_usd, sms_lead_time, sms_upcharge,
            certifications, care_instructions, additional_comments,
            raw_text, source_file, source_file_hash, last_ai_sync, embedding
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,NOW(),$25)
          RETURNING id`,
          [
            location.id, fabricData.article_no, fabricData.fabric_type, fabricData.content,
            fabricData.weight_gsm, fabricData.width_inches, fabricData.construction,
            fabricData.finish, fabricData.shrinkage, fabricData.dye_method,
            fabricData.bulk_moq_yards, fabricData.bulk_moq_order, fabricData.bulk_price_usd,
            fabricData.bulk_lead_time, fabricData.sms_moq_yards, fabricData.sms_price_usd,
            fabricData.sms_lead_time, fabricData.sms_upcharge, fabricData.certifications,
            fabricData.care_instructions, fabricData.additional_comments,
            rawText, fileName, hash,
            embedding ? JSON.stringify(embedding) : null,
          ]
        );

        await logImport(fileName, filePath, hash, 'success', { fabricId: fabric.id, action: 'imported' });
        syncState.processed++;
        console.log(`[sync] Imported fabric id=${fabric.id} from: ${fileName}`);
      } catch (err) {
        console.error(`[sync] Error on ${fileName}:`, err.message);
        syncState.errors.push({ file: fileName, error: err.message });
        try {
          const hash = computeHash(filePath);
          await logImport(fileName, filePath, hash, 'error', { errorMsg: err.message });
        } catch {}
      }
      // Rate limit: ~45 req/min — safe under Anthropic 50/min limit.
      // Skipped files hit `continue` before reaching here, so no delay wasted on them.
      syncState.rateLimitHits = getRateLimitHits();
      if (syncState.running) await new Promise(r => setTimeout(r, 1300));
    }
  } finally {
    syncState.running = false;
    syncState.done = true;
    syncState.currentFile = null;
    syncState.finishedAt = new Date().toISOString();
    console.log(`[sync] Done — ${syncState.processed} processed, ${syncState.skipped} skipped, ${syncState.errors.length} errors`);
    runDuplicateScan().catch(err => console.error('[dup-scan]', err.message));
  }
}

router.post('/settings/sync', async (req, res) => {
  try {
    if (syncState.running) {
      return res.json({ started: false, reason: 'already_running', ...syncState });
    }
    const { rows } = await pool.query(
      "SELECT value FROM settings WHERE key='watch_folder'"
    );
    const watchFolder = rows[0]?.value;
    if (!watchFolder || !fs.existsSync(watchFolder)) {
      return res.status(400).json({ error: 'No valid watch folder configured' });
    }
    // Fire and forget — response returns immediately
    runSync(watchFolder).catch(err => {
      console.error('[sync] Fatal error:', err.message);
      syncState.running = false;
      syncState.done = true;
      syncState.finishedAt = new Date().toISOString();
      syncState.errors.push({ file: '__fatal__', error: err.message });
    });
    res.json({ started: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/settings/sync/status', (req, res) => {
  res.json({
    running: syncState.running,
    done: syncState.done,
    total: syncState.total,
    processed: syncState.processed,
    skipped: syncState.skipped,
    currentFile: syncState.currentFile,
    errors: syncState.errors,
    startedAt: syncState.startedAt,
    finishedAt: syncState.finishedAt,
    rateLimitHits: getRateLimitHits(),
  });
});

router.post('/settings/sync/stop', (req, res) => {
  syncState.running = false;
  console.log('[sync] Stop requested via API');
  res.json({ success: true, message: 'Stop signal sent' });
});

router.delete('/settings/watchfolder', async (req, res) => {
  try {
    stopWatcher();
    await pool.query("DELETE FROM settings WHERE key='watch_folder'");
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/settings/status', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT key, value FROM settings');
    const settingsMap = Object.fromEntries(rows.map(r => [r.key, r.value]));

    res.json({
      hasAnthropicKey: !!settingsMap['anthropic_api_key'],
      hasVoyageKey: !!settingsMap['voyage_api_key'],
      watchFolder: settingsMap['watch_folder'] || null,
      watchActive: isWatcherActive(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Duplicates ────────────────────────────────────────────────────────────

router.post('/duplicates/scan', async (req, res) => {
  try {
    const result = await runDuplicateScan();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/duplicates', async (req, res) => {
  try {
    const { type = 'all', status = 'pending' } = req.query;

    const conditions = [];
    const params = [];
    let i = 1;
    if (type !== 'all')   { conditions.push(`dc.type = $${i++}`);   params.push(type); }
    if (status !== 'all') { conditions.push(`dc.status = $${i++}`); params.push(status); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows: candidates } = await pool.query(
      `SELECT * FROM duplicate_candidates dc ${where} ORDER BY created_at DESC`,
      params
    );

    const enriched = await Promise.all(candidates.map(async (c) => {
      let entity_a = null;
      let entity_b = null;

      if (c.type === 'fabric') {
        const q = `
          SELECT f.*, ml.coo, ml.country_flag, m.company_name, m.initials
          FROM fabrics f
          LEFT JOIN mill_locations ml ON f.location_id = ml.id
          LEFT JOIN mills m ON ml.mill_id = m.id
          WHERE f.id = $1`;
        const { rows: [a] } = await pool.query(q, [c.entity_a_id]);
        const { rows: [b] } = await pool.query(q, [c.entity_b_id]);
        entity_a = a;
        entity_b = b;
      } else {
        const { rows: [a] } = await pool.query('SELECT * FROM mills WHERE id=$1', [c.entity_a_id]);
        const { rows: [b] } = await pool.query('SELECT * FROM mills WHERE id=$1', [c.entity_b_id]);
        entity_a = a;
        entity_b = b;
      }

      return { ...c, entity_a, entity_b };
    }));

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/duplicates/:id/resolve', async (req, res) => {
  try {
    const { resolution } = req.body;
    const validResolutions = ['keep_a', 'keep_b', 'merge', 'keep_both'];
    if (!validResolutions.includes(resolution)) {
      return res.status(400).json({ error: 'Invalid resolution' });
    }

    const { rows: [candidate] } = await pool.query(
      'SELECT * FROM duplicate_candidates WHERE id = $1',
      [req.params.id]
    );
    if (!candidate) return res.status(404).json({ error: 'Not found' });

    const { type, entity_a_id, entity_b_id } = candidate;
    let message = '';

    if (resolution === 'keep_a') {
      if (type === 'fabric') {
        await pool.query('DELETE FROM fabrics WHERE id=$1', [entity_b_id]);
      } else {
        await pool.query('DELETE FROM mills WHERE id=$1', [entity_b_id]);
      }
      message = `Kept ${entity_a_id}, deleted ${entity_b_id}`;
    } else if (resolution === 'keep_b') {
      if (type === 'fabric') {
        await pool.query('DELETE FROM fabrics WHERE id=$1', [entity_a_id]);
      } else {
        await pool.query('DELETE FROM mills WHERE id=$1', [entity_a_id]);
      }
      message = `Kept ${entity_b_id}, deleted ${entity_a_id}`;
    } else if (resolution === 'merge') {
      if (type === 'fabric') {
        const { rows: [a] } = await pool.query('SELECT * FROM fabrics WHERE id=$1', [entity_a_id]);
        const { rows: [b] } = await pool.query('SELECT * FROM fabrics WHERE id=$1', [entity_b_id]);
        if (a && b) {
          const fields = [
            'fabric_type', 'content', 'weight_gsm', 'width_inches', 'construction',
            'finish', 'shrinkage', 'dye_method', 'bulk_moq_yards', 'bulk_moq_order',
            'bulk_price_usd', 'bulk_lead_time', 'sms_moq_yards', 'sms_price_usd',
            'sms_lead_time', 'sms_upcharge', 'certifications', 'care_instructions',
            'additional_comments',
          ];
          const setClauses = [];
          const vals = [];
          let idx = 1;
          for (const f of fields) {
            if (!a[f] && b[f]) { setClauses.push(`${f}=$${idx++}`); vals.push(b[f]); }
          }
          if (setClauses.length) {
            vals.push(entity_a_id);
            await pool.query(`UPDATE fabrics SET ${setClauses.join(',')} WHERE id=$${idx}`, vals);
          }
          await pool.query('DELETE FROM fabrics WHERE id=$1', [entity_b_id]);
        }
      } else {
        await pool.query('UPDATE mill_locations SET mill_id=$1 WHERE mill_id=$2', [entity_a_id, entity_b_id]);
        await pool.query('DELETE FROM mills WHERE id=$1', [entity_b_id]);
      }
      message = `Merged ${entity_b_id} into ${entity_a_id}`;
    } else {
      message = 'Kept both, marked resolved';
    }

    await pool.query(
      `UPDATE duplicate_candidates SET status='resolved', resolution=$1, resolved_at=NOW() WHERE id=$2`,
      [resolution, candidate.id]
    );

    res.json({ success: true, message });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Mills management ──────────────────────────────────────────────────────

// ── Mills import helpers ──────────────────────────────────────────────────

/** Country-of-origin → flag emoji */
const COO_FLAGS = {
  'korea': '🇰🇷', 'south korea': '🇰🇷',
  'china': '🇨🇳',
  'vietnam': '🇻🇳', 'viet nam': '🇻🇳', 'vn': '🇻🇳',
  'taiwan': '🇹🇼',
  'hong kong': '🇭🇰', 'hongkong': '🇭🇰',
  'italy': '🇮🇹',
  'japan': '🇯🇵',
  'sweden': '🇸🇪', 'thụy điển': '🇸🇪',
  'germany': '🇩🇪', 'đức': '🇩🇪',
  'usa': '🇺🇸', 'us': '🇺🇸', 'united states': '🇺🇸', 'america': '🇺🇸',
  'india': '🇮🇳',
  'france': '🇫🇷',
  'uk': '🇬🇧', 'england': '🇬🇧', 'united kingdom': '🇬🇧',
  'turkey': '🇹🇷', 'türkiye': '🇹🇷',
  'indonesia': '🇮🇩',
  'bangladesh': '🇧🇩',
  'cambodia': '🇰🇭',
  'thailand': '🇹🇭',
  'malaysia': '🇲🇾',
  'portugal': '🇵🇹',
  'spain': '🇪🇸',
  'netherlands': '🇳🇱',
  'pakistan': '🇵🇰',
  'sri lanka': '🇱🇰',
};

function parseCoo(raw) {
  const coo = raw.trim();
  const flag = COO_FLAGS[coo.toLowerCase()] || '';
  return { coo, flag };
}

/** Split "MAIL/SĐT" cell into emails and phones */
function parseContactInfo(raw) {
  const emails = [], phones = [];
  for (const line of raw.split(/[\n\r]+/).map(l => l.trim()).filter(Boolean)) {
    if (line.includes('@')) {
      emails.push(line.replace(/^[^a-zA-Z0-9._%+-]+/, '').trim());
    } else if (/[0-9]/.test(line) && line.replace(/\D/g, '').length >= 6) {
      phones.push(line);
    }
  }
  return { emails, phones };
}

/** Clean MOQ string: "MCQ=300" → "300", "MOQ 500yds" → "500yds", "0519 yds" → "519 yds" */
function parseMoq(raw) {
  if (!raw) return '';
  // Strip MCQ/MOQ prefix + optional separator (=, :, space)
  let s = raw.trim().replace(/^(mcq|moq)\s*[=:,]?\s*/i, '').trim();
  // Strip leading zeros from number part only
  s = s.replace(/^0+(\d)/, '$1');
  return s || raw.trim();
}

/** Detect if this workbook uses the Vietnamese supplier template */
function detectVietnameseFormat(rows) {
  if (!rows || rows.length < 2) return false;
  const check = rows.slice(0, 2).flatMap(r => r.map(c => String(c || '').toLowerCase()));
  return check.some(c =>
    c.includes('xuất xứ') || c.includes('tên liên hệ') ||
    c.includes('mail/sđ') || c.includes('loại hàng') ||
    c.includes('trong nước') || c.includes('nguyên liệu')
  );
}

const MILL_COL_ALIASES = {
  company_name:           ['company_name','company name','mill name','supplier','mill'],
  initials:               ['initials','abbr','abbreviation'],
  website:                ['website','url','web'],
  contact_email:          ['contact_email','email','contact email','mill email'],
  phone:                  ['phone','tel','telephone','contact phone'],
  address:                ['address','street'],
  city:                   ['city'],
  country:                ['country','hq country','headquarters'],
  contact_person:         ['contact_person','contact','contact name','representative'],
  contact_title:          ['contact_title','title','position','role'],
  coo:                    ['coo','country of origin','production country','origin'],
  country_flag:           ['country_flag','flag','flag emoji'],
  lead_time_sms:          ['lead_time_sms','sms lead time','sample lead time'],
  lead_time_bulk:         ['lead_time_bulk','bulk lead time','lead time','lead time bulk'],
  moq_yards:              ['moq_yards','moq','min order','minimum order','minimum order yards'],
  price_from:             ['price_from','price','price from','usd/yd','price per yard'],
  capabilities:           ['capabilities','fabric types','products','specialties'],
  certifications:         ['certifications','certs','certificates'],
  location_address:       ['location_address','factory address','plant address'],
  location_city:          ['location_city','factory city','plant city'],
  location_phone:         ['location_phone','factory phone','plant phone'],
  location_contact_person:['location_contact_person','factory contact','plant contact'],
  location_contact_email: ['location_contact_email','factory email','plant email'],
};

function mapColumns(headers) {
  const result = {};
  for (const [field, aliases] of Object.entries(MILL_COL_ALIASES)) {
    const idx = headers.findIndex(h => aliases.includes((h || '').toLowerCase().trim()));
    if (idx >= 0) result[field] = idx;
  }
  return result;
}

async function buildMillList(search) {
  const where = search
    ? `WHERE LOWER(m.company_name) LIKE $1 OR LOWER(m.country) LIKE $1 OR LOWER(ml.coo) LIKE $1`
    : '';
  const params = search ? [`%${search.toLowerCase()}%`] : [];
  const { rows } = await pool.query(`
    SELECT m.id, m.company_name, m.initials, m.website, m.contact_email,
           m.address, m.city, m.country, m.phone, m.contact_person, m.contact_title,
           m.created_at,
           ml.id AS location_id, ml.coo, ml.country_flag,
           ml.lead_time_sms, ml.lead_time_bulk, ml.moq_yards, ml.price_from,
           ml.capabilities, ml.certifications,
           ml.address AS loc_address, ml.city AS loc_city, ml.phone AS loc_phone,
           ml.contact_person AS loc_contact_person, ml.contact_email AS loc_contact_email,
           COUNT(f.id)::int AS fabric_count
    FROM mills m
    LEFT JOIN mill_locations ml ON ml.mill_id = m.id
    LEFT JOIN fabrics f ON f.location_id = ml.id
    ${where}
    GROUP BY m.id, ml.id
    ORDER BY m.company_name, ml.coo
  `, params);

  const millMap = new Map();
  for (const row of rows) {
    if (!millMap.has(row.id)) {
      millMap.set(row.id, {
        id: row.id, company_name: row.company_name, initials: row.initials,
        website: row.website, contact_email: row.contact_email,
        address: row.address, city: row.city, country: row.country,
        phone: row.phone, contact_person: row.contact_person, contact_title: row.contact_title,
        created_at: row.created_at, total_fabrics: 0, locations: [],
      });
    }
    const mill = millMap.get(row.id);
    if (row.location_id) {
      const cnt = row.fabric_count || 0;
      mill.total_fabrics += cnt;
      mill.locations.push({
        id: row.location_id, coo: row.coo, country_flag: row.country_flag,
        lead_time_sms: row.lead_time_sms, lead_time_bulk: row.lead_time_bulk,
        moq_yards: row.moq_yards, price_from: row.price_from,
        capabilities: row.capabilities, certifications: row.certifications,
        address: row.loc_address, city: row.loc_city, phone: row.loc_phone,
        contact_person: row.loc_contact_person, contact_email: row.loc_contact_email,
        fabric_count: cnt,
      });
    }
  }
  return Array.from(millMap.values());
}

// GET /admin/mills/list  — must be before /:id routes
router.get('/mills/list', async (req, res) => {
  try { res.json(await buildMillList(req.query.search)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /admin/mills/import  — must be before /:id routes
router.post('/mills/import', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const XLSX = require('xlsx');
  try {
    const ext = path.extname(req.file.originalname).toLowerCase();
    const buf = fs.readFileSync(req.file.path);
    const wb  = ext === '.csv'
      ? XLSX.read(buf.toString(), { type: 'string' })
      : XLSX.read(buf, { type: 'buffer' });
    cleanupUpload(req.file.path);

    const sheet  = wb.Sheets[wb.SheetNames[0]];
    const allRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (allRows.length < 3) return res.json({ imported: 0, updated: 0, skipped: 0, errors: [] });

    const isVN = detectVietnameseFormat(allRows);

    // ── Vietnamese supplier format ─────────────────────────────────────────
    if (isVN) {
      // Row 0 = main headers, Row 1 = sub-headers, Data from Row 2
      // Fixed column indices (0-based) — do NOT change order:
      //  1  = company_name     (B: Supplier Name)
      //  2  = source_type      (C: TRONG NƯỚC/NƯỚC NGOÀI)
      //  3  = nomination       (D: Nomination/SOURCE)
      //  4  = customers        (E: KHÁCH HÀNG)
      //  5  = category         (F: NGUYÊN LIỆU/PHỤ LIỆU)
      //  6  = capabilities     (G: LOẠI HÀNG SX — fabric type)
      //  7  = coo              (H: XUẤT XỨ — country of origin)
      //  8  = address          (I: ĐỊA CHỈ)
      //  9  = contact_person   (J: TÊN LIÊN HỆ — names, \n-separated)
      //  10 = contact_info     (K: MAIL/SĐT — emails + phones, \n-separated)
      //  11 = moq_raw          (L: MCQ/MOQ)
      //  12 = sur              (M: SUR surcharge)
      //  13 = price_from       (N: Price)
      //  14 = lead_time_bulk   (O: Leadtime Sản xuất)
      //  15 = tolerance        (P: Dung sai)

      const dataRows = allRows.slice(2);

      if (req.query.preview === 'true') {
        const nonEmpty = dataRows.filter(r => String(r[1] || '').trim());
        const sample   = nonEmpty.slice(0, 5).map(r => String(r[1] || '').trim()).filter(Boolean);
        return res.json({
          format: 'vietnamese',
          detectedFields: ['company_name','coo','capabilities','address','contact_person',
                           'contact_email','phone','moq_yards','price_from','lead_time_bulk',
                           'source_type','customers','category','nomination','sur','tolerance'],
          rowCount: nonEmpty.length,
          hasRequired: true,
          sample,
        });
      }

      let imported = 0, updated = 0, skipped = 0;
      const errors = [];

      for (let i = 0; i < dataRows.length; i++) {
        const row    = dataRows[i];
        const rowNum = i + 3; // 1-indexed file row number
        const cell   = idx => String(row[idx] || '').trim();

        const companyName = cell(1);
        if (!companyName) { skipped++; continue; }

        try {
          // ── Parse all fields by fixed index ──
          const sourceType    = cell(2);                                           // C
          const nomination    = cell(3);                                           // D
          const customers     = cell(4);                                           // E
          const category      = cell(5);                                           // F
          const capabilities  = cell(6);                                           // G — LOẠI HÀNG SX (fabric type)
          const { coo, flag } = parseCoo(cell(7));                                 // H — XUẤT XỨ (country)
          const address       = cell(8);                                           // I — ĐỊA CHỈ
          const contactPerson = cell(9).split(/[\n\r]+/).map(s => s.trim()).filter(Boolean).join(', '); // J
          const { emails, phones } = parseContactInfo(cell(10));                   // K — MAIL/SĐT
          const moq           = parseMoq(cell(11));                               // L
          const sur           = cell(12);                                          // M
          const price         = cell(13);                                          // N
          const leadTime      = cell(14);                                          // O
          const tolerance     = cell(15);                                          // P

          const additionalNotes = JSON.stringify({
            source_type: sourceType  || null,
            customers:   customers   || null,
            category:    category    || null,
            nomination:  nomination  || null,
            sur:         sur         || null,
            tolerance:   tolerance   || null,
          });

          // ── Mill — full UPSERT (always overwrite contact fields) ──
          const { rows: existing } = await pool.query(
            'SELECT id FROM mills WHERE LOWER(company_name)=LOWER($1)', [companyName]
          );
          let millId;
          if (existing.length) {
            millId = existing[0].id;
            await pool.query(
              `UPDATE mills SET contact_person=$2, contact_email=$3, phone=$4, address=$5 WHERE id=$1`,
              [millId, contactPerson || null, emails[0] || null, phones[0] || null, address || null]
            );
            updated++;
          } else {
            const inits = companyName.split(/\s+/).map(w => w[0]).filter(Boolean).join('').toUpperCase().slice(0, 4);
            const { rows: [m] } = await pool.query(
              `INSERT INTO mills (company_name, initials, contact_person, contact_email, phone, address)
               VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
              [companyName, inits, contactPerson || null, emails[0] || null, phones[0] || null, address || null]
            );
            millId = m.id;
            imported++;
          }

          // ── Location — full UPSERT by mill_id + coo ──
          if (coo) {
            const { rows: locEx } = await pool.query(
              'SELECT id FROM mill_locations WHERE mill_id=$1 AND LOWER(coo)=LOWER($2)', [millId, coo]
            );
            if (locEx.length) {
              await pool.query(
                `UPDATE mill_locations
                 SET country_flag=$2, moq_yards=$3, price_from=$4, lead_time_bulk=$5,
                     capabilities=$6, address=$7, contact_person=$8,
                     contact_email=$9, phone=$10, additional_notes=$11
                 WHERE id=$1`,
                [locEx[0].id,
                 flag          || null, moq           || null, price         || null,
                 leadTime      || null, capabilities  || null, address       || null,
                 contactPerson || null, emails.join(', ') || null,
                 phones.join(', ') || null, additionalNotes]
              );
            } else {
              await pool.query(
                `INSERT INTO mill_locations
                 (mill_id, coo, country_flag, moq_yards, price_from, lead_time_bulk,
                  capabilities, address, contact_person, contact_email, phone, additional_notes)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
                [millId, coo,
                 flag          || null, moq           || null, price         || null,
                 leadTime      || null, capabilities  || null, address       || null,
                 contactPerson || null, emails.join(', ') || null,
                 phones.join(', ') || null, additionalNotes]
              );
            }
          }
        } catch (e) {
          errors.push({ row: rowNum, name: companyName, reason: e.message });
        }
      }

      return res.json({ imported, updated, skipped, errors });
    }

    // ── Generic format (column-name based) ────────────────────────────────
    const headers  = allRows[0].map(String);
    const colMap   = mapColumns(headers);
    const dataRows = allRows.slice(1).filter(r => r.some(c => c !== ''));

    if (req.query.preview === 'true') {
      return res.json({
        format: 'generic',
        detectedFields: Object.keys(colMap),
        columnMap: Object.fromEntries(Object.entries(colMap).map(([f, i]) => [f, headers[i]])),
        rowCount: dataRows.length,
        hasRequired: 'company_name' in colMap,
      });
    }

    if (!('company_name' in colMap)) {
      return res.status(400).json({ error: 'company_name column not found. Please check your file headers.' });
    }

    let imported = 0, updated = 0, skipped = 0;
    const errors = [];

    for (let i = 0; i < dataRows.length; i++) {
      const row = dataRows[i];
      const get = f => colMap[f] !== undefined ? String(row[colMap[f]] || '').trim() : '';
      const companyName = get('company_name');
      if (!companyName) { skipped++; continue; }
      try {
        const { rows: existing } = await pool.query(
          'SELECT id FROM mills WHERE LOWER(company_name)=LOWER($1)', [companyName]
        );
        let millId;
        if (existing.length) {
          millId = existing[0].id;
          const millFields = { initials:get('initials'), website:get('website'), contact_email:get('contact_email'),
            phone:get('phone'), address:get('address'), city:get('city'), country:get('country'),
            contact_person:get('contact_person'), contact_title:get('contact_title') };
          const sets = Object.entries(millFields).filter(([,v])=>v).map(([k],i)=>`${k}=$${i+2}`);
          if (sets.length) {
            await pool.query(`UPDATE mills SET ${sets.join(',')} WHERE id=$1`,
              [millId, ...Object.entries(millFields).filter(([,v])=>v).map(([,v])=>v)]);
          }
          updated++;
        } else {
          const inits = get('initials') ||
            companyName.split(/\s+/).map(w=>w[0]).filter(Boolean).join('').toUpperCase().slice(0,4);
          const { rows:[m] } = await pool.query(
            `INSERT INTO mills (company_name,initials,website,contact_email,phone,address,city,country,contact_person,contact_title)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
            [companyName, inits, get('website'), get('contact_email'), get('phone'),
             get('address'), get('city'), get('country'), get('contact_person'), get('contact_title')]
          );
          millId = m.id;
          imported++;
        }
        const coo = get('coo');
        if (coo) {
          const { coo: cooClean, flag } = parseCoo(coo);
          const { rows: locEx } = await pool.query(
            'SELECT id FROM mill_locations WHERE mill_id=$1 AND LOWER(coo)=LOWER($2)', [millId, cooClean]
          );
          if (locEx.length) {
            const locFields = { country_flag: get('country_flag') || flag, lead_time_sms:get('lead_time_sms'),
              lead_time_bulk:get('lead_time_bulk'), moq_yards:get('moq_yards'), price_from:get('price_from'),
              capabilities:get('capabilities'), certifications:get('certifications'),
              address:get('location_address'), city:get('location_city'), phone:get('location_phone'),
              contact_person:get('location_contact_person'), contact_email:get('location_contact_email') };
            const sets = Object.entries(locFields).filter(([,v])=>v).map(([k],i)=>`${k}=$${i+2}`);
            if (sets.length) {
              await pool.query(`UPDATE mill_locations SET ${sets.join(',')} WHERE id=$1`,
                [locEx[0].id, ...Object.entries(locFields).filter(([,v])=>v).map(([,v])=>v)]);
            }
          } else {
            const { coo: _cooClean, flag: autoFlag } = parseCoo(coo);
            await pool.query(
              `INSERT INTO mill_locations (mill_id,coo,country_flag,lead_time_sms,lead_time_bulk,moq_yards,price_from,capabilities,certifications,address,city,phone,contact_person,contact_email)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
              [millId, cooClean, get('country_flag') || autoFlag, get('lead_time_sms'), get('lead_time_bulk'),
               get('moq_yards'), get('price_from'), get('capabilities'), get('certifications'),
               get('location_address'), get('location_city'), get('location_phone'),
               get('location_contact_person'), get('location_contact_email')]
            );
          }
        }
      } catch (e) { errors.push({ row: i + 2, name: companyName, reason: e.message }); }
    }
    res.json({ imported, updated, skipped, errors });

  } catch (err) {
    cleanupUpload(req.file.path);
    res.status(500).json({ error: err.message });
  }
});

// PUT /admin/mills/locations/:locationId  — before /:id routes
router.put('/mills/locations/:locationId', async (req, res) => {
  try {
    const ALLOWED = ['coo','country_flag','lead_time_sms','lead_time_bulk','moq_yards','price_from',
      'capabilities','certifications','address','city','phone','contact_person','contact_email'];
    const updates = Object.entries(req.body).filter(([k]) => ALLOWED.includes(k));
    if (!updates.length) return res.status(400).json({ error: 'No valid fields' });
    const sets = updates.map(([k],i) => `${k}=$${i+1}`);
    const vals = [...updates.map(([,v])=>v), req.params.locationId];
    const { rows:[loc] } = await pool.query(
      `UPDATE mill_locations SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals
    );
    if (!loc) return res.status(404).json({ error: 'Not found' });
    res.json(loc);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /admin/mills/locations/:locationId  — before /:id routes
router.delete('/mills/locations/:locationId', async (req, res) => {
  try {
    await pool.query('DELETE FROM mill_locations WHERE id=$1', [req.params.locationId]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /admin/mills
router.post('/mills', async (req, res) => {
  try {
    const { company_name, initials, website, contact_email, phone, address, city,
            country, contact_person, contact_title } = req.body;
    if (!company_name) return res.status(400).json({ error: 'company_name required' });
    const auto_initials = initials ||
      company_name.split(/\s+/).map(w=>w[0]).filter(Boolean).join('').toUpperCase().slice(0,4);
    const { rows:[mill] } = await pool.query(
      `INSERT INTO mills (company_name,initials,website,contact_email,phone,address,city,country,contact_person,contact_title)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [company_name, auto_initials, website||null, contact_email||null, phone||null,
       address||null, city||null, country||null, contact_person||null, contact_title||null]
    );
    res.json({ ...mill, locations: [], total_fabrics: 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT /admin/mills/:id
router.put('/mills/:id', async (req, res) => {
  try {
    const ALLOWED = ['company_name','initials','website','contact_email','phone',
                     'address','city','country','contact_person','contact_title'];
    const updates = Object.entries(req.body).filter(([k]) => ALLOWED.includes(k));
    if (!updates.length) return res.status(400).json({ error: 'No valid fields' });
    const sets = updates.map(([k],i) => `${k}=$${i+1}`);
    const vals = [...updates.map(([,v])=>v), req.params.id];
    const { rows:[mill] } = await pool.query(
      `UPDATE mills SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals
    );
    if (!mill) return res.status(404).json({ error: 'Not found' });
    res.json(mill);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /admin/mills/:id
router.delete('/mills/:id', async (req, res) => {
  try {
    if (req.query.confirmed !== 'true') {
      const { rows:[m] } = await pool.query('SELECT company_name FROM mills WHERE id=$1', [req.params.id]);
      if (!m) return res.status(404).json({ error: 'Not found' });
      const { rows:[{fabric_count}] } = await pool.query(
        `SELECT COUNT(f.id)::int AS fabric_count FROM fabrics f
         JOIN mill_locations ml ON f.location_id=ml.id WHERE ml.mill_id=$1`, [req.params.id]
      );
      const { rows:[{loc_count}] } = await pool.query(
        'SELECT COUNT(*)::int AS loc_count FROM mill_locations WHERE mill_id=$1', [req.params.id]
      );
      return res.json({ requires_confirmation: true, company_name: m.company_name, fabric_count, loc_count });
    }
    await pool.query('DELETE FROM mills WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /admin/mills/:id/locations
router.post('/mills/:id/locations', async (req, res) => {
  try {
    const { coo, country_flag, lead_time_sms, lead_time_bulk, moq_yards, price_from,
            capabilities, certifications, address, city, phone, contact_person, contact_email } = req.body;
    if (!coo) return res.status(400).json({ error: 'coo required' });
    const { rows:[loc] } = await pool.query(
      `INSERT INTO mill_locations (mill_id,coo,country_flag,lead_time_sms,lead_time_bulk,moq_yards,price_from,capabilities,certifications,address,city,phone,contact_person,contact_email)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [req.params.id, coo, country_flag||null, lead_time_sms||null, lead_time_bulk||null,
       moq_yards||null, price_from||null, capabilities||null, certifications||null,
       address||null, city||null, phone||null, contact_person||null, contact_email||null]
    );
    res.json({ ...loc, fabric_count: 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
