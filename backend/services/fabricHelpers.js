const { pool } = require('../database');

// All AI-writable fabric fields (same whitelist as PUT /fabrics/:id)
const FABRIC_FIELDS = [
  'article_no', 'fabric_type', 'content', 'weight_gsm', 'width_inches', 'construction',
  'finish', 'shrinkage', 'dye_method', 'bulk_moq_yards', 'bulk_moq_order', 'bulk_price_usd',
  'bulk_lead_time', 'sms_moq_yards', 'sms_price_usd', 'sms_lead_time', 'sms_upcharge',
  'certifications', 'care_instructions', 'additional_comments',
];

// Fields whose change warrants a new embedding
const EMBED_FIELDS = [
  'content', 'fabric_type', 'weight_gsm', 'finish', 'construction', 'certifications',
];

/**
 * Build a text description of a fabric for embedding.
 * Uses all key fields in a consistent order.
 */
function buildFabricDescription(fabric) {
  return [
    fabric.article_no,
    fabric.fabric_type,
    fabric.content,
    fabric.weight_gsm ? `${fabric.weight_gsm} GSM` : null,
    fabric.width_inches ? `${fabric.width_inches} inches wide` : null,
    fabric.construction,
    fabric.finish,
    fabric.shrinkage,
    fabric.dye_method,
    fabric.certifications,
    fabric.care_instructions,
    fabric.additional_comments,
  ].filter(Boolean).join(' | ');
}

/**
 * Compare existing DB row vs incoming values.
 * Returns list of field names where the values actually differ.
 * Only checks fields present in fieldList.
 */
function detectChangedFields(existing, incoming, fieldList) {
  return fieldList.filter(field => {
    if (!(field in incoming)) return false;
    const existingVal = String(existing[field] ?? '').trim();
    const incomingVal = String(incoming[field] ?? '').trim();
    return existingVal !== incomingVal;
  });
}

/**
 * Smart merge: for each fabric field, decide whether to use the AI-extracted
 * value or preserve the existing manually-edited value.
 *
 * Rules per field:
 *  1. If the field is in manually_edited_fields AND existing value is non-empty → keep existing
 *  2. Else if AI value is non-empty → use AI value
 *  3. Else keep existing (even if empty)
 *
 * Returns { merged: { ...fields }, keptCount: number of fields kept from manual edits }
 */
function mergeFields(existing, aiData) {
  const locks = new Set(existing.manually_edited_fields || []);
  const merged = {};
  let keptCount = 0;

  for (const field of FABRIC_FIELDS) {
    const existingVal = existing[field] ?? null;
    const aiVal = aiData[field] ?? null;
    const hasExisting = existingVal !== null && existingVal !== '';
    const hasAI = aiVal !== null && aiVal !== '';

    if (locks.has(field) && hasExisting) {
      merged[field] = existingVal; // keep manual edit
      keptCount++;
    } else if (hasAI) {
      merged[field] = aiVal; // use new AI value
    } else {
      merged[field] = existingVal; // keep existing when AI has nothing
    }
  }

  return { merged, keptCount };
}

/**
 * Find an existing fabric by article_no + location_id.
 * Returns the full fabric row or null.
 */
async function findExistingFabric(articleNo, locationId) {
  if (!articleNo) return null;
  const { rows } = await pool.query(
    'SELECT * FROM fabrics WHERE LOWER(article_no) = LOWER($1) AND location_id = $2 LIMIT 1',
    [articleNo, locationId]
  );
  return rows[0] || null;
}

module.exports = {
  FABRIC_FIELDS,
  EMBED_FIELDS,
  buildFabricDescription,
  detectChangedFields,
  mergeFields,
  findExistingFabric,
};
