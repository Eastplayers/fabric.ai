const fs = require('fs');
const path = require('path');
const { pool } = require('../database');
const { computeHash, isKnowledgeFileImported } = require('./fileHasher');
const { parseFile } = require('./fileParser');
const { createEmbedding } = require('./voyage');

const KNOWLEDGE_DIR = path.resolve(__dirname, '../../knowledge');

function convertToMarkdown(rawText, filename) {
  const title = path.basename(filename, path.extname(filename))
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());

  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const lines = cleaned.split('\n');
  const structured = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (trimmed.length < 80 && trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed)) {
      return `\n## ${trimmed}\n`;
    }
    return trimmed;
  });

  return `# ${title}\n\n${structured.join('\n').replace(/\n{3,}/g, '\n\n').trim()}`;
}

function chunkMarkdown(md, chunkSize = 500, overlap = 50) {
  const paragraphs = md.split(/\n\n+/);
  const chunks = [];
  let current = '';

  for (const para of paragraphs) {
    if ((current + '\n\n' + para).length > chunkSize && current) {
      chunks.push(current.trim());
      const words = current.split(/\s+/);
      current = words.slice(-overlap).join(' ') + '\n\n' + para;
    } else {
      current = current ? current + '\n\n' + para : para;
    }
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

async function processKnowledgeFile(filePath, filename, category = '') {
  const hash = computeHash(filePath);

  const alreadyDone = await isKnowledgeFileImported(hash);
  if (alreadyDone) {
    console.log(`[knowledge] Skipping already imported: ${filename}`);
    return null;
  }

  const rawText = await parseFile(filePath);
  const md = convertToMarkdown(rawText, filename);

  if (!fs.existsSync(KNOWLEDGE_DIR)) {
    fs.mkdirSync(KNOWLEDGE_DIR, { recursive: true });
  }

  const mdFilename = path.basename(filename, path.extname(filename)) + '.md';
  const mdPath = path.join(KNOWLEDGE_DIR, mdFilename);
  fs.writeFileSync(mdPath, md, 'utf8');

  const { rows: [fileRow] } = await pool.query(
    `INSERT INTO knowledge_files
       (original_filename, md_filename, md_path, file_hash, category, status)
     VALUES ($1, $2, $3, $4, $5, 'processing')
     RETURNING id`,
    [filename, mdFilename, mdPath, hash, category]
  );

  const chunks = chunkMarkdown(md);
  let inserted = 0;

  for (let i = 0; i < chunks.length; i++) {
    const embedding = await createEmbedding(chunks[i]);
    await pool.query(
      `INSERT INTO knowledge_chunks (file_id, chunk_index, content, embedding)
       VALUES ($1, $2, $3, $4)`,
      [fileRow.id, i, chunks[i], embedding ? JSON.stringify(embedding) : null]
    );
    inserted++;
  }

  await pool.query(
    `UPDATE knowledge_files SET chunk_count = $1, status = 'ready' WHERE id = $2`,
    [inserted, fileRow.id]
  );

  console.log(`[knowledge] Processed "${filename}" → ${inserted} chunks`);
  return { file: fileRow, chunkCount: inserted };
}

module.exports = { convertToMarkdown, chunkMarkdown, processKnowledgeFile };
