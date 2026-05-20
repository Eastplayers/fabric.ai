const { pool } = require('../database');

async function getVoyageKey() {
  const { rows } = await pool.query(
    "SELECT value FROM settings WHERE key = 'voyage_api_key'"
  );
  return rows[0]?.value || null;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function createEmbedding(text) {
  const apiKey = await getVoyageKey();
  if (!apiKey) return null;

  await delay(100);

  const response = await fetch('https://api.voyageai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'voyage-3',
      input: [text.slice(0, 4000)],
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    console.warn(`[voyage] Embedding skipped (${response.status}): ${err.slice(0, 120)}`);
    return null;
  }

  const data = await response.json();
  return data.data[0].embedding;
}

module.exports = { getVoyageKey, createEmbedding };
