const fs = require('fs');
const path = require('path');
const mammoth = require('mammoth');
const pdfParse = require('pdf-parse');
const XLSX = require('xlsx');

// ── XLSX format detection ─────────────────────────────────────────────────────
//
// Three recognized layouts:
//   'houdini'     — col A = sequential integers (1,2,3…), col B = field label, col C/D = value
//   'vertical-kv' — col A = text label, col B = optional sub-label, col C = value
//   'default'     — any other layout (regular table or mixed)

function detectXlsxFormat(rows) {
  const nonEmpty = rows.filter(r => r.some(c => String(c ?? '').trim() !== ''));
  if (nonEmpty.length < 3) return 'default';

  // ── Houdini: look for a run of ≥3 sequential integers in col A ───────────
  let seqCount = 0;
  let expected = 1;
  for (const row of nonEmpty) {
    const a = String(row[0] ?? '').trim();
    const n = parseInt(a, 10);
    if (!isNaN(n) && String(n) === a && n === expected) {
      seqCount++;
      expected++;
    } else if (a !== '' && seqCount < 3) {
      // Non-numeric, non-empty value resets the run only if we haven't
      // hit the threshold yet (handles header rows before the index block).
      seqCount = 0;
      expected = 1;
    }
  }
  if (seqCount >= 3) return 'houdini';

  // ── Guard: if the first non-empty row has ≥4 populated cells it's
  // probably a regular multi-column table, not a 2-3 col KV form. ──────────
  const firstRowCells = nonEmpty[0].filter(c => String(c ?? '').trim() !== '').length;
  if (firstRowCells >= 4) return 'default';

  // ── Vertical KV: col A = text label, col B or C has a value ─────────────
  let kvCount = 0;
  for (const row of nonEmpty) {
    const a = String(row[0] ?? '').trim();
    const hasValue =
      String(row[1] ?? '').trim() !== '' ||
      String(row[2] ?? '').trim() !== '';
    // Col A must be non-empty text (not a bare number).
    if (a !== '' && isNaN(parseFloat(a)) && hasValue) kvCount++;
  }
  if (kvCount / nonEmpty.length >= 0.30) return 'vertical-kv';

  return 'default';
}

// ── Houdini XLSX parser ───────────────────────────────────────────────────────
// [index, fieldLabel, value, ...]  →  "fieldLabel: value"
function parseHoudiniFormat(rows) {
  const lines = [];
  let inData = false;

  for (const row of rows) {
    const a = String(row[0] ?? '').trim();
    const label = String(row[1] ?? '').trim();
    const val1 = String(row[2] ?? '').trim();
    const val2 = String(row[3] ?? '').trim();

    // Begin reading once we encounter the first integer index.
    const n = parseInt(a, 10);
    if (!isNaN(n) && n > 0) inData = true;
    if (!inData) continue;

    const value = val1 || val2;
    if (label && value) lines.push(`${label}: ${value}`);
  }
  return lines.join('\n');
}

// ── Vertical key-value XLSX parser ───────────────────────────────────────────
// col A = label, col B = sub-label (optional), col C = value
// Handles 2-col variant: col A = label, col B = value (no col C)
function parseVerticalKvFormat(rows) {
  const lines = [];

  for (const row of rows) {
    const label = String(row[0] ?? '').trim();
    const sub   = String(row[1] ?? '').trim();
    const val   = String(row[2] ?? '').trim();

    if (!label && !sub) continue;

    // Primary value is col C; if absent, col B is used (2-column form).
    const value = val !== '' ? val : (sub !== '' && label !== '' ? sub : '');
    if (!value) continue;

    // Include sub-label in the key only when col C carries the actual value
    // (otherwise sub IS the value and shouldn't be duplicated in the key).
    const key = (val !== '' && sub !== '')
      ? `${label} ${sub}`.trim()
      : label;

    if (key && value) lines.push(`${key}: ${value}`);
  }
  return lines.join('\n');
}

// ── Default XLSX → flat text ──────────────────────────────────────────────────
function parseDefaultXlsx(rows) {
  const lines = [];
  for (const row of rows) {
    const line = row.map(c => String(c ?? '')).filter(Boolean).join('\t');
    if (line.trim()) lines.push(line);
  }
  return lines.join('\n');
}

// ── DOCX table extractor (via JSZip + word/document.xml) ─────────────────────
// mammoth.extractRawText strips table structure; this supplements it.
//
// Handles the standard FDS (Fabric Data Sheet) multi-column format:
//   4-col rows  →  two separate label:value pairs (FDS standard)
//   2-col rows  →  single label:value pair
//   1-col rows  →  section header (### prefix)
//   3/5+col     →  first label:value pair, rest dropped or joined
function extractDocxTables(xml) {

  // ── Inner helpers ─────────────────────────────────────────────────────────

  /** Clean up raw cell text: strip boilerplate, collapse whitespace. */
  function cleanCell(raw) {
    return raw
      .replace(/Click here to enter text\./gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Normalise a field label:
   *  - Strip trailing asterisks and colon (e.g. "MILL NAME: *" → "MILL NAME")
   *  - Add schema-mapping hints for common FDS labels Claude might not recognise
   */
  function normalizeLabel(label) {
    const l = label.replace(/\*+/g, '').replace(/:+\s*$/, '').trim();
    if (/raw\s*material/i.test(l)) return 'Article No / Raw Material';
    if (/mill\s*name/i.test(l))    return 'Mill Name / Supplier';
    return l;
  }

  /**
   * Convert a deduped cell array into formatted text lines.
   *
   * FDS row types:
   *   length 1  →  section header  ("### VALUE")
   *   length 2  →  label: value
   *   length 4  →  two side-by-side pairs (most common FDS layout)
   *   length 3  →  label: value  (trailing cell is usually a stray label)
   *   length 5+ →  fallback join
   *
   * Returns null when the row carries no useful information.
   */
  function formatTableRow(cells) {
    if (cells.length === 0) return null;

    if (cells.length === 1) {
      return '### ' + cells[0];
    }

    if (cells.length === 2) {
      const label = normalizeLabel(cells[0]);
      const value = cells[1];
      if (!value || value === '/') return null;
      return label + ': ' + value;
    }

    if (cells.length === 4) {
      // Two label:value pairs side by side (FDS standard 4-column layout).
      const pairs = [];
      for (let i = 0; i < 4; i += 2) {
        const label = normalizeLabel(cells[i]);
        const value = cells[i + 1];
        if (label && value && value !== '/') pairs.push(label + ': ' + value);
      }
      return pairs.length ? pairs.join('\n') : null;
    }

    if (cells.length === 3) {
      // Usually label (col 0) + value (col 1) + trailing label/header (col 2).
      const label = normalizeLabel(cells[0]);
      const value = cells[1];
      if (!value || value === '/') return null;
      return label + ': ' + value;
    }

    // 5+ columns: join all non-trivial cells with pipe separator.
    const meaningful = cells.filter(c => c && c !== '/');
    return meaningful.length ? meaningful.join(' | ') : null;
  }

  // ── Main extraction ───────────────────────────────────────────────────────

  const results = [];

  // Split by table-start markers — avoids regex backtracking on large XML.
  const tableParts = xml.split(/<w:tbl[\s>]/);
  for (let t = 1; t < tableParts.length; t++) {
    const endIdx = tableParts[t].indexOf('</w:tbl>');
    const tableXml = endIdx !== -1 ? tableParts[t].slice(0, endIdx) : tableParts[t];

    const rowLines = [];
    const rowParts = tableXml.split(/<w:tr[\s>]/);

    for (let r = 1; r < rowParts.length; r++) {
      const rowEnd = rowParts[r].indexOf('</w:tr>');
      const rowXml = rowEnd !== -1 ? rowParts[r].slice(0, rowEnd) : rowParts[r];

      const cellTexts = [];
      const cellParts = rowXml.split(/<w:tc[\s>]/);

      for (let c = 1; c < cellParts.length; c++) {
        const cellEnd = cellParts[c].indexOf('</w:tc>');
        const cellXml = cellEnd !== -1 ? cellParts[c].slice(0, cellEnd) : cellParts[c];

        // Extract every <w:t> text run, concatenate with space.
        const raw = cellXml
          .replace(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g, (_, t) => t + ' ')
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        const text = cleanCell(raw);
        if (text) cellTexts.push(text);
      }

      // Deduplicate consecutive identical cells — merged cells repeat their text.
      const deduped = [];
      for (const cell of cellTexts) {
        if (cell !== deduped[deduped.length - 1]) deduped.push(cell);
      }

      // Skip entirely empty rows.
      if (deduped.length === 0) continue;

      const line = formatTableRow(deduped);
      if (line) rowLines.push(line);
    }

    if (rowLines.length) results.push(rowLines.join('\n'));
  }

  return results.join('\n\n');
}

// ── PPTX parser (unchanged) ───────────────────────────────────────────────────
async function parsePptx(filePath) {
  const JSZip = require('jszip');
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort();

  const texts = [];
  for (const slideFile of slideFiles) {
    const xml = await zip.files[slideFile].async('string');
    const text = xml
      .replace(/<a:r[^>]*>[\s\S]*?<a:t>([\s\S]*?)<\/a:t>[\s\S]*?<\/a:r>/g, (_, t) => t + ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) texts.push(text);
  }
  return texts.join('\n\n');
}

// ── Main parser ───────────────────────────────────────────────────────────────

async function parseFile(filePath, originalName) {
  const ext = path.extname(originalName || filePath).toLowerCase();

  // ── DOCX ─────────────────────────────────────────────────────────────────
  if (ext === '.docx') {
    // Extract body text via mammoth (paragraphs, headings, inline text).
    const mammothResult = await mammoth.extractRawText({ path: filePath });
    const bodyText = mammothResult.value || '';

    // Additionally extract table content from the raw XML so that
    // structured key-value tables (common in LANGAN and similar formats)
    // are preserved as "label: value" pairs that Claude can parse.
    try {
      const JSZip = require('jszip');
      const buffer = fs.readFileSync(filePath);
      const zip = await JSZip.loadAsync(buffer);
      const docFile = zip.files['word/document.xml'];
      if (docFile) {
        const xml = await docFile.async('string');
        const tableText = extractDocxTables(xml);
        if (tableText.trim()) {
          return `${bodyText}\n\n--- TABLES ---\n${tableText}`.trim();
        }
      }
    } catch (tableErr) {
      // Non-fatal — fall back to body text only.
      console.warn('[fileParser] DOCX table extraction failed:', tableErr.message);
    }
    return bodyText;
  }

  // ── PDF ───────────────────────────────────────────────────────────────────
  if (ext === '.pdf') {
    const buffer = fs.readFileSync(filePath);
    const result = await pdfParse(buffer);
    return result.text;
  }

  // ── XLSX / XLS ────────────────────────────────────────────────────────────
  if (ext === '.xlsx' || ext === '.xls') {
    const workbook = XLSX.readFile(filePath);
    const sheetTexts = [];

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

      const format = detectXlsxFormat(rows);
      let sheetText;

      if (format === 'houdini') {
        console.log(`[fileParser] XLSX sheet "${sheetName}": Houdini indexed-KV format`);
        sheetText = parseHoudiniFormat(rows);
      } else if (format === 'vertical-kv') {
        console.log(`[fileParser] XLSX sheet "${sheetName}": vertical key-value format`);
        sheetText = parseVerticalKvFormat(rows);
      } else {
        sheetText = parseDefaultXlsx(rows);
      }

      if (sheetText.trim()) sheetTexts.push(sheetText);
    }
    return sheetTexts.join('\n\n---\n\n');
  }

  // ── PPTX ──────────────────────────────────────────────────────────────────
  if (ext === '.pptx') {
    return await parsePptx(filePath);
  }

  throw new Error(`Unsupported file type: ${ext}`);
}

// ── File → base64 helper ──────────────────────────────────────────────────────
// Used by extractFabricData() to send files directly to the Anthropic API
// as native document blocks, bypassing local text extraction for PDF/DOCX.
function readFileAsBase64(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mimeTypes = {
    '.pdf':  'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  const mimeType = mimeTypes[ext] || 'application/octet-stream';
  const buffer = fs.readFileSync(filePath);
  return { base64: buffer.toString('base64'), mimeType, extension: ext };
}

module.exports = { parseFile, readFileAsBase64 };
