const router = require('express').Router();
const { pool } = require('../database');
const auth = require('../middleware/auth');
const { createEmbedding } = require('../services/voyage');
const { searchWithRAG, getAnthropicKey } = require('../services/anthropic');

router.use(auth);

// Helper: verify project ownership
async function getProject(projectId, userId) {
  const { rows } = await pool.query(
    'SELECT * FROM projects WHERE id = $1 AND user_id = $2',
    [projectId, userId]
  );
  return rows[0] || null;
}

// GET /api/projects
router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT p.*,
        (SELECT COUNT(*)::int FROM project_messages pm WHERE pm.project_id = p.id) AS message_count,
        (SELECT COUNT(*)::int FROM project_fabrics pf WHERE pf.project_id = p.id) AS fabric_count
      FROM projects p
      WHERE p.user_id = $1
      ORDER BY p.updated_at DESC
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/projects
router.post('/', async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'name required' });
    const { rows } = await pool.query(
      'INSERT INTO projects (user_id, name, description) VALUES ($1, $2, $3) RETURNING *',
      [req.user.id, name.trim(), description || null]
    );
    res.json({ ...rows[0], message_count: 0, fabric_count: 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/projects/:id
router.put('/:id', async (req, res) => {
  try {
    const project = await getProject(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: 'Not found' });
    const { name, description } = req.body;
    const { rows } = await pool.query(
      'UPDATE projects SET name=$1, description=$2, updated_at=NOW() WHERE id=$3 RETURNING *',
      [name ?? project.name, description ?? project.description, project.id]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/projects/:id
router.delete('/:id', async (req, res) => {
  try {
    const project = await getProject(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM projects WHERE id = $1', [project.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/projects/:id
router.get('/:id', async (req, res) => {
  try {
    const project = await getProject(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: 'Not found' });
    const [msgRes, fabRes] = await Promise.all([
      pool.query('SELECT COUNT(*)::int AS count FROM project_messages WHERE project_id = $1', [project.id]),
      pool.query('SELECT COUNT(*)::int AS count FROM project_fabrics WHERE project_id = $1', [project.id]),
    ]);
    res.json({ ...project, message_count: msgRes.rows[0].count, fabric_count: fabRes.rows[0].count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/projects/:id/messages
router.get('/:id/messages', async (req, res) => {
  try {
    const project = await getProject(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: 'Not found' });
    const { rows } = await pool.query(
      'SELECT * FROM project_messages WHERE project_id = $1 ORDER BY created_at ASC',
      [project.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/projects/:id/messages
router.post('/:id/messages', async (req, res) => {
  try {
    const project = await getProject(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: 'Not found' });

    const { message, context = '' } = req.body;
    if (!message) return res.status(400).json({ error: 'message required' });

    // Load history from project_messages
    const { rows: histRows } = await pool.query(
      'SELECT role, content FROM project_messages WHERE project_id = $1 ORDER BY created_at ASC',
      [project.id]
    );
    const history = histRows.map(r => ({
      role: r.role === 'ai' ? 'assistant' : r.role,
      content: r.content,
    }));

    // Run RAG (same logic as /api/search)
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
    let reply, matchedFabricIds, usedKnowledge;

    if (!anthropicKey) {
      reply = 'The AI assistant requires an Anthropic API key. Please add your key in Admin → API Keys.';
      matchedFabricIds = fabrics.slice(0, 5).map(f => f.id);
      usedKnowledge = false;
    } else {
      const result = await searchWithRAG(message, history, context, fabrics, chunks);
      reply = result.reply;
      matchedFabricIds = result.matchedFabricIds || [];
      usedKnowledge = result.usedKnowledge || false;
    }

    // Save user message then AI response
    await pool.query(
      'INSERT INTO project_messages (project_id, role, content, matched_fabric_ids, used_knowledge) VALUES ($1,$2,$3,$4,$5)',
      [project.id, 'user', message, [], false]
    );
    await pool.query(
      'INSERT INTO project_messages (project_id, role, content, matched_fabric_ids, used_knowledge) VALUES ($1,$2,$3,$4,$5)',
      [project.id, 'ai', reply, matchedFabricIds, usedKnowledge]
    );

    // Bump project updated_at
    await pool.query('UPDATE projects SET updated_at=NOW() WHERE id=$1', [project.id]);

    res.json({ reply, matchedFabricIds, usedKnowledge });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/projects/:id/fabrics
router.get('/:id/fabrics', async (req, res) => {
  try {
    const project = await getProject(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: 'Not found' });
    const { rows } = await pool.query(`
      SELECT pf.id AS pf_id, pf.notes, pf.saved_at,
             f.*, ml.coo, ml.country_flag, m.company_name, m.initials
      FROM project_fabrics pf
      JOIN fabrics f ON pf.fabric_id = f.id
      JOIN mill_locations ml ON f.location_id = ml.id
      JOIN mills m ON ml.mill_id = m.id
      WHERE pf.project_id = $1
      ORDER BY pf.saved_at DESC
    `, [project.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/projects/:id/fabrics
router.post('/:id/fabrics', async (req, res) => {
  try {
    const project = await getProject(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: 'Not found' });
    const { fabricId, notes } = req.body;
    if (!fabricId) return res.status(400).json({ error: 'fabricId required' });
    await pool.query(
      `INSERT INTO project_fabrics (project_id, fabric_id, notes) VALUES ($1,$2,$3)
       ON CONFLICT (project_id, fabric_id) DO UPDATE SET notes=EXCLUDED.notes`,
      [project.id, fabricId, notes || null]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/projects/:id/fabrics/:fabricId
router.delete('/:id/fabrics/:fabricId', async (req, res) => {
  try {
    const project = await getProject(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: 'Not found' });
    await pool.query(
      'DELETE FROM project_fabrics WHERE project_id=$1 AND fabric_id=$2',
      [project.id, req.params.fabricId]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
