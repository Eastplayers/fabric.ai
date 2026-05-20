const path = require('path');
const chokidar = require('chokidar');
const { pool } = require('../database');
const { computeHash, isAlreadyImported, logImport, insertImportLog } = require('./fileHasher');
const { parseFile } = require('./fileParser');
const { extractFabricData } = require('./anthropic');
const { createEmbedding } = require('./voyage');
const {
  FABRIC_FIELDS, EMBED_FIELDS,
  buildFabricDescription, detectChangedFields, mergeFields, findExistingFabric,
} = require('./fabricHelpers');

let watcher = null;

async function findOrCreateMill(companyName) {
  if (!companyName) companyName = 'Unknown Mill';
  const { rows } = await pool.query(
    'SELECT id FROM mills WHERE LOWER(company_name) = LOWER($1)',
    [companyName]
  );
  if (rows.length) return rows[0].id;

  const initials = companyName
    .split(/\s+/)
    .map(w => w[0])
    .filter(Boolean)
    .join('')
    .toUpperCase()
    .slice(0, 4);

  const { rows: [mill] } = await pool.query(
    'INSERT INTO mills (company_name, initials) VALUES ($1, $2) RETURNING id',
    [companyName, initials]
  );
  return mill.id;
}

async function findOrCreateLocation(millId, coo) {
  if (!coo) coo = 'Unknown';
  const { rows } = await pool.query(
    'SELECT id FROM mill_locations WHERE mill_id = $1 AND LOWER(coo) = LOWER($2)',
    [millId, coo]
  );
  if (rows.length) return rows[0].id;

  const { rows: [loc] } = await pool.query(
    'INSERT INTO mill_locations (mill_id, coo) VALUES ($1, $2) RETURNING id',
    [millId, coo]
  );
  return loc.id;
}

async function processFile(filePath) {
  const fileName = path.basename(filePath);

  let hash;
  try {
    hash = computeHash(filePath);
  } catch (err) {
    console.error(`[watcher] Failed to hash ${fileName}:`, err.message);
    return;
  }

  // Skip identical files (exact same content)
  const already = await isAlreadyImported(hash);
  if (already) {
    console.log(`[watcher] Already imported, skipping: ${fileName}`);
    return;
  }

  // Detect if this is an updated version of a previously-seen file
  const { rows: prevLogRows } = await pool.query(
    `SELECT id FROM import_log WHERE file_name = $1 AND file_hash != $2 LIMIT 1`,
    [fileName, hash]
  );
  const isUpdatedFile = prevLogRows.length > 0;

  console.log(`[watcher] Processing: ${fileName} (${isUpdatedFile ? 'updated file' : 'new file'})`);

  try {
    const rawText = await parseFile(filePath, fileName);
    const fabricData = await extractFabricData(rawText, fileName, filePath);

    const millId = await findOrCreateMill(fabricData.company_name);
    const locationId = await findOrCreateLocation(millId, fabricData.coo);

    if (isUpdatedFile) {
      // ── MERGE PATH ──
      const existingFabric = await findExistingFabric(fabricData.article_no, locationId);
      if (existingFabric) {
        const { merged, keptCount } = mergeFields(existingFabric, fabricData);

        const sets = FABRIC_FIELDS.map((f, i) => `${f}=$${i + 1}`);
        const vals = FABRIC_FIELDS.map(f => merged[f] ?? null);
        const p = vals.length;

        const { rows: [updatedFabric] } = await pool.query(
          `UPDATE fabrics
           SET ${sets.join(', ')},
               raw_text=$${p + 1},
               source_file=$${p + 2},
               source_file_hash=$${p + 3},
               last_ai_sync=NOW()
           WHERE id=$${p + 4}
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
        console.log(`[watcher] Updated fabric id=${updatedFabric.id} — AI provided ${FABRIC_FIELDS.length - keptCount} fields, kept ${keptCount} manual edits from: ${fileName}`);
        return;
      }
      // No existing fabric by article_no+location → fall through to INSERT
    }

    // ── INSERT PATH ──
    await logImport(fileName, filePath, hash, 'processing');

    const { rows: [fabric] } = await pool.query(
      `INSERT INTO fabrics (
        location_id, article_no, fabric_type, content, weight_gsm, width_inches,
        construction, finish, shrinkage, dye_method,
        bulk_moq_yards, bulk_moq_order, bulk_price_usd, bulk_lead_time,
        sms_moq_yards, sms_price_usd, sms_lead_time, sms_upcharge,
        certifications, care_instructions, additional_comments,
        raw_text, source_file, source_file_hash, last_ai_sync
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,NOW()
      ) RETURNING id`,
      [
        locationId,
        fabricData.article_no, fabricData.fabric_type, fabricData.content,
        fabricData.weight_gsm, fabricData.width_inches, fabricData.construction,
        fabricData.finish, fabricData.shrinkage, fabricData.dye_method,
        fabricData.bulk_moq_yards, fabricData.bulk_moq_order, fabricData.bulk_price_usd,
        fabricData.bulk_lead_time, fabricData.sms_moq_yards, fabricData.sms_price_usd,
        fabricData.sms_lead_time, fabricData.sms_upcharge, fabricData.certifications,
        fabricData.care_instructions, fabricData.additional_comments,
        rawText, fileName, hash,
      ]
    );

    const embedding = await createEmbedding(rawText);
    if (embedding) {
      await pool.query(
        'UPDATE fabrics SET embedding = $1 WHERE id = $2',
        [JSON.stringify(embedding), fabric.id]
      );
    }

    await logImport(fileName, filePath, hash, 'success', { fabricId: fabric.id, action: 'imported' });
    console.log(`[watcher] Imported fabric id=${fabric.id} from: ${fileName}`);
  } catch (err) {
    console.error(`[watcher] Failed to import ${fileName}:`, err.message);
    await logImport(fileName, filePath, hash, 'error', null, err.message);
  }
}

function startWatcher(folderPath) {
  if (watcher) {
    console.warn('[watcher] Already running');
    return;
  }

  watcher = chokidar.watch(folderPath, {
    persistent: true,
    ignoreInitial: false,
    awaitWriteFinish: { stabilityThreshold: 1000, pollInterval: 200 },
  });

  watcher.on('add', (filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (['.pdf', '.docx', '.xlsx'].includes(ext)) {
      processFile(filePath).catch(err =>
        console.error('[watcher] Unhandled error:', err.message)
      );
    }
  });

  watcher.on('error', err => console.error('[watcher] Error:', err));
  console.log(`[watcher] Watching: ${folderPath}`);
}

function stopWatcher() {
  if (watcher) {
    watcher.close();
    watcher = null;
    console.log('[watcher] Stopped');
  }
}

function isWatcherActive() {
  return watcher !== null;
}

module.exports = { startWatcher, stopWatcher, isWatcherActive };
