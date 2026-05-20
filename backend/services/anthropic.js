const path = require('path');
const { pool } = require('../database');

// ── Rate limit tracking ────────────────────────────────────────────────────
// Module-level counter incremented every time a 429 is retried.
// reset by resetRateLimitHits() at the start of each bulk sync run.
let _rateLimitHits = 0;
function getRateLimitHits()  { return _rateLimitHits; }
function resetRateLimitHits() { _rateLimitHits = 0; }

// ── Retry helper ───────────────────────────────────────────────────────────
// Wraps any async fn() with exponential backoff on Anthropic 429 responses.
// Delays: 2 s, 4 s, 8 s (attempt 1, 2, 3).
async function callWithRetry(fn, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const is429 =
        err?.status === 429 ||
        err?.message?.includes('rate limit') ||
        err?.message?.includes('429');
      if (is429 && attempt < maxRetries) {
        _rateLimitHits++;
        const delay = Math.pow(2, attempt + 1) * 1000; // 2s, 4s, 8s
        console.log(`[Anthropic] 429 rate limit — retry ${attempt + 1}/${maxRetries} in ${delay}ms`);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
}

async function getAnthropicKey() {
  const { rows } = await pool.query(
    "SELECT value FROM settings WHERE key = 'anthropic_api_key'"
  );
  return rows[0]?.value || null;
}

async function claudeRequest(apiKey, body) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Anthropic API error ${response.status}: ${err}`);
  }

  return response.json();
}

// ── extractFabricData ─────────────────────────────────────────────────────────
//
// Extracts structured fabric data from a document using Claude.
//
// When filePath is provided AND the file is a PDF or DOCX, the raw file is
// sent directly to Claude as a base64 document block — preserving tables,
// layout, and formatting that local text parsers lose.
//
// For XLSX / PPTX (or when filePath is not provided), the pre-parsed rawText
// is used via the existing text prompt path.
//
// @param {string} rawText       - Text from fileParser (used for XLSX/fallback and raw_text storage)
// @param {string} [filename]    - Original filename (company name fallback)
// @param {string|null} [filePath] - Absolute path to original file (enables document API for PDF/DOCX)
// @returns {object}             - Fabric fields object
// @throws                       - EMPTY_TEMPLATE when <2 key fields are filled
//
async function extractFabricData(rawText, filename = '', filePath = null) {
  const apiKey = await getAnthropicKey();
  if (!apiKey) throw new Error('Anthropic API key not configured');

  const fields = [
    'company_name', 'coo', 'article_no', 'fabric_type', 'content',
    'weight_gsm', 'width_inches', 'construction', 'finish', 'shrinkage',
    'dye_method', 'bulk_moq_yards', 'bulk_moq_order', 'bulk_price_usd',
    'bulk_lead_time', 'sms_moq_yards', 'sms_price_usd', 'sms_lead_time',
    'sms_upcharge', 'certifications', 'care_instructions', 'additional_comments',
  ];

  // ── Filename hint (used in both paths) ────────────────────────────────────
  const filenameSection = filename ? `
Filename: ${filename}

If no Mill Name / Supplier Name field is found anywhere in the document:
- Try to extract company name from the filename (split on underscore/dash)
- If filename contains "PERTEX" → company_name = "PERTEX"
- If filename starts with "LANGAN" → company_name = "LANGAN"
- If filename contains "DRY-TEX" or "DRYTEX" → company_name = "DRY-TEX"
- If filename contains "HOUDINI" → company_name = "HOUDINI"
- Otherwise use the best available brand/supplier text found anywhere
` : '';

  // ── Shared field-mapping aliases (used in both paths) ────────────────────
  const fieldHints = `
FIELD MAPPING HINTS — these alternative names all map to the field shown:
  article_no        ← "Item Number", "Item No", "ARTICLE No.", "ARTICLE NUMBER", "Style No", "Ref", "Reference", "Code", "RAW MATERIAL #", "Article No / Raw Material"
  company_name      ← "SUPPLIER NAME", "Supplier", "Manufacturer", "Brand", "Mill", "Factory", "Mill Name / Supplier"
  coo               ← "Country of Origin", "Origin", "Made in", "COO", "Factory Country", "Country"
  fabric_type       ← "Structure", "FABRIC TECHNOLOGY", "Fabric Construction", "Product Type", "Product Category", "Fabric Description/Construction Type"
  content           ← "Composition(%)", "FABRIC COMPOSITION", "Fiber Content", "Material", "Composition"
                      Abbreviations: rNY/rPA = Recycled Nylon, NY/PA = Nylon/Polyamide, PES/PL = Polyester,
                      rPES/rPL = Recycled Polyester, EL/EA = Elastane/Spandex, CO = Cotton, WO = Wool,
                      CV = Viscose, LI = Linen. Example: "rNY100" = "100% Recycled Nylon"
  weight_gsm        ← "Weight (g/sqm)", "WEIGHT (g/m2)", "Weight (gsm)", "Grammage", "Weight (g/m²)", "Weight-before wash"
                      Return numeric value only (e.g. "104" not "104 G/M2")
  width_inches      ← "USEABLE WIDTH (cm)", "Width (cm)", "Fabric Width", "Usable Width", "Cuttable Width"
                      IMPORTANT: if width is in centimetres, convert to inches: value_cm / 2.54, round to 1 decimal
                      (e.g. "138 cm" → "54.3"). If already in inches return as-is.
  finish            ← "Finish", "FINISH CHEMICAL", "Surface Treatment", "DWR", "Treatment", "Coating", "Chemical Finish", "Mechanical Finish"
  certifications    ← "Certification", "Certificates", "Standard", "Eco Label", "BLUESIGN"
  bulk_price_usd    ← "FOB Price(USD/Yard)", "FOB PRICE", "Unit Price", "Price/Yard", "FOB (USD/YD)", "Fabric Price"
  bulk_moq_yards    ← "BULK MOQ", "Bulk Order Quantity", "Min Bulk Order", "MOQ (Bulk)", "BULK Minimum in YARDS"
  sms_moq_yards     ← "SMS MOQ", "Sample MOQ", "Min Sample", "MOQ (SMS)", "SMS Minimum in YARDS"
  bulk_lead_time    ← "Greige Lead Time", "Production Lead Time", "Bulk Lead Time", "BULK Lead-time"
  sms_lead_time     ← "Finish Lead Time", "Sample Lead Time", "SMS Lead Time", "SMS Lead-time"
  sms_upcharge      ← "SMS Up-charge", "SMS UNDER MCQ SURCHARGE", "Sample Surcharge", "SMS Up-charge"`;

  // ── Decide which API path to use ──────────────────────────────────────────
  const ext = filePath ? path.extname(filePath).toLowerCase() : '';
  // Anthropic document API only supports PDF — DOCX uses the text path (mammoth extraction).
  const useDocumentApi = filePath && ext === '.pdf';

  let data;

  if (useDocumentApi) {
    // ── Document API path: send raw PDF directly ───────────────────────────
    // Anthropic natively supports PDF — Claude receives the original file
    // with full layout, tables, and formatting intact.
    // DOCX is NOT supported by the document API; it uses the text path below.
    const { readFileAsBase64 } = require('./fileParser');
    const { base64, mimeType } = readFileAsBase64(filePath);

    const docPrompt = `Extract fabric specification data from this datasheet document.
Return ONLY a valid JSON object with these exact keys: ${fields.join(', ')}, is_datasheet, confidence.
Use empty string "" for any field not found. Do not include any explanation or markdown.
Set is_datasheet=false and confidence=0 if this is not a fabric/textile product datasheet.
${filenameSection}${fieldHints}

PDF DOCUMENTS WITH LOGO-ONLY MILL NAME:
- If the document has no explicit "Mill Name" or "Supplier" field, look for branding text anywhere
- Text like ":PERTEX:" or "PERTEX" appearing as a header or watermark → company_name = "PERTEX"
- "Item Number" or "Item No" in a title or header → use its value as article_no`;

    console.log(`[anthropic] Using document API for ${ext.toUpperCase()} file: ${filename}`);

    data = await callWithRetry(() => claudeRequest(apiKey, {
      model: 'claude-sonnet-4-6',
      max_tokens: 1500,
      messages: [{
        role: 'user',
        content: [
          {
            type: 'document',
            source: { type: 'base64', media_type: mimeType, data: base64 },
          },
          { type: 'text', text: docPrompt },
        ],
      }],
    }));
  } else {
    // ── Text prompt path: XLSX, PPTX, or when filePath not available ─────
    const prompt = `Extract fabric specification data from the following document text.
Return ONLY a valid JSON object with these exact keys: ${fields.join(', ')}.
Use empty string "" for any field not found. Do not include any explanation or markdown.
${filenameSection}${fieldHints}

PDF DOCUMENTS WITH LOGO-ONLY MILL NAME:
- If the document has no explicit "Mill Name" or "Supplier" field, look for branding text anywhere
- Text like ":PERTEX:" or "PERTEX" appearing as a header or watermark → company_name = "PERTEX"
- "Item Number" or "Item No" in a title or header → use its value as article_no
- Document may be a valid product datasheet even if it has no explicit company name field
- Extract whatever company/brand identity can be inferred from any text in the document

Document text:
${rawText.slice(0, 8000)}`;

    data = await callWithRetry(() => claudeRequest(apiKey, {
      model: 'claude-sonnet-4-6',
      max_tokens: 1500,
      messages: [{ role: 'user', content: prompt }],
    }));
  }

  // ── Parse response ────────────────────────────────────────────────────────
  const content = data.content[0].text.trim();
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('Claude did not return valid JSON');

  const parsed = JSON.parse(jsonMatch[0]);

  // ── Document-type rejection (document API path only) ──────────────────
  if (parsed.is_datasheet === false) {
    const reason = parsed.rejection_reason || 'not identified as a fabric datasheet';
    console.warn(`[anthropic] Not a datasheet (confidence=${parsed.confidence}): ${reason} — ${filename}`);
    const err = new Error(`EMPTY_TEMPLATE: ${reason}`);
    err.code = 'EMPTY_TEMPLATE';
    throw err;
  }

  const result = {};
  for (const field of fields) {
    result[field] = parsed[field] ?? '';
  }

  // ── Empty template detection ──────────────────────────────────────────────
  const KEY_FIELDS = ['article_no', 'content', 'weight_gsm', 'fabric_type', 'company_name'];
  const filledCount = KEY_FIELDS.filter(f => result[f] && result[f].trim() !== '').length;

  if (filledCount < 2) {
    console.warn(
      `[anthropic] Empty template detected — only ${filledCount}/5 key fields filled ` +
      `(article_no="${result.article_no}", company="${result.company_name}", ` +
      `weight="${result.weight_gsm}", type="${result.fabric_type}", content="${result.content}")`
    );
    const err = new Error(
      `EMPTY_TEMPLATE: only ${filledCount}/5 key fields found — ` +
      `file appears to be an unfilled template, import skipped`
    );
    err.code = 'EMPTY_TEMPLATE';
    throw err;
  }

  return result;
}

async function searchWithRAG(message, history = [], context = '', topFabrics = [], knowledgeChunks = []) {
  const apiKey = await getAnthropicKey();
  if (!apiKey) throw new Error('Anthropic API key not configured');

  const fabricContext = topFabrics.length
    ? topFabrics.map(f =>
        `Article: ${f.article_no} | Type: ${f.fabric_type} | Content: ${f.content} | ` +
        `Weight: ${f.weight_gsm}gsm | Width: ${f.width_inches}" | Mill: ${f.company_name} | ` +
        `COO: ${f.coo} | Bulk MOQ: ${f.bulk_moq_yards}yds @ $${f.bulk_price_usd} | ` +
        `Bulk Lead Time: ${f.bulk_lead_time} | SMS MOQ: ${f.sms_moq_yards}yds | ` +
        `SMS Lead Time: ${f.sms_lead_time} | Certs: ${f.certifications}`
      ).join('\n')
    : 'No fabric matches found.';

  const knowledgeContext = knowledgeChunks.length
    ? knowledgeChunks.map(c => c.content).join('\n\n')
    : '';

  const systemPrompt = `You are an expert fabric sourcing assistant. Answer in the same language as the user's message.

When recommending fabrics, always cite article numbers and include: mill name, country of origin, fabric specs (content, weight, width), MOQ, price, and lead time.

${context ? `User context / preferences:\n${context}\n\n` : ''}${fabricContext ? `Available fabrics from database:\n${fabricContext}\n\n` : ''}${knowledgeContext ? `Knowledge base:\n${knowledgeContext}` : ''}`.trim();

  const messages = [
    ...history,
    { role: 'user', content: message },
  ];

  const data = await callWithRetry(() => claudeRequest(apiKey, {
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    system: systemPrompt,
    messages,
  }));

  const reply = data.content[0].text;

  const matchedFabricIds = topFabrics
    .filter(f => f.article_no && reply.includes(f.article_no))
    .map(f => f.id);

  return {
    reply,
    matchedFabricIds,
    usedKnowledge: knowledgeChunks.length > 0,
  };
}

module.exports = { getAnthropicKey, extractFabricData, searchWithRAG, getRateLimitHits, resetRateLimitHits };
