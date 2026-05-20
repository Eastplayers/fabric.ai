const router = require('express').Router();
const { pool } = require('../database');
const auth = require('../middleware/auth');
const { createEmbedding } = require('../services/voyage');
const { searchWithRAG, getAnthropicKey } = require('../services/anthropic');

router.use(auth);

router.post('/', async (req, res) => {
  try {
    const { message, history = [], context = '' } = req.body;
    if (!message) return res.status(400).json({ error: 'message required' });

    const embedding = await createEmbedding(message);

    let fabrics = [];
    let chunks = [];

    if (embedding) {
      const embStr = JSON.stringify(embedding);

      const { rows: fabricRows } = await pool.query(`
        SELECT f.*, ml.coo, ml.country_flag, ml.lead_time_sms, ml.lead_time_bulk,
               m.company_name, m.initials
        FROM fabrics f
        JOIN mill_locations ml ON f.location_id = ml.id
        JOIN mills m ON ml.mill_id = m.id
        WHERE f.embedding IS NOT NULL
        ORDER BY f.embedding <=> $1
        LIMIT 20
      `, [embStr]);
      fabrics = fabricRows;

      const { rows: chunkRows } = await pool.query(`
        SELECT kc.content, kf.title, kf.category
        FROM knowledge_chunks kc
        JOIN knowledge_files kf ON kc.file_id = kf.id
        WHERE kc.embedding IS NOT NULL AND kf.status = 'ready'
        ORDER BY kc.embedding <=> $1
        LIMIT 5
      `, [embStr]);
      chunks = chunkRows;
    } else {
      const { rows } = await pool.query(`
        SELECT f.*, ml.coo, ml.country_flag, ml.lead_time_sms, ml.lead_time_bulk,
               m.company_name, m.initials
        FROM fabrics f
        JOIN mill_locations ml ON f.location_id = ml.id
        JOIN mills m ON ml.mill_id = m.id
        ORDER BY f.imported_at DESC
      `);
      fabrics = rows;
    }

    const anthropicKey = await getAnthropicKey();
    if (!anthropicKey) {
      return res.json({
        reply: "The AI assistant requires an Anthropic API key to respond. Please add your key in the Admin panel → API Keys tab. Your fabric database is ready — once configured I can search and recommend fabrics for you.",
        matchedFabricIds: fabrics.slice(0, 5).map(f => f.id),
        usedKnowledge: false,
      });
    }

    const result = await searchWithRAG(message, history, context, fabrics, chunks);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
