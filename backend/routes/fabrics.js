const router = require('express').Router();
const { pool } = require('../database');
const auth = require('../middleware/auth');

router.use(auth);

router.get('/', async (req, res) => {
  try {
    const { type, fiber, coo, finish, cert, maxMoq, minGsm, maxGsm } = req.query;

    const conditions = [];
    const params = [];
    let i = 1;

    if (type) {
      const vals = type.split(',').map(v => v.trim()).filter(Boolean);
      const clauses = vals.map(v => { params.push(`%${v.toLowerCase()}%`); return `LOWER(f.fabric_type) LIKE $${i++}`; });
      conditions.push(`(${clauses.join(' OR ')})`);
    }
    if (fiber) {
      const vals = fiber.split(',').map(v => v.trim()).filter(Boolean);
      const clauses = vals.map(v => { params.push(`%${v.toLowerCase()}%`); return `LOWER(f.content) LIKE $${i++}`; });
      conditions.push(`(${clauses.join(' OR ')})`);
    }
    if (coo)    { conditions.push(`LOWER(ml.coo) LIKE $${i++}`);           params.push(`%${coo.toLowerCase()}%`); }
    if (finish) { conditions.push(`LOWER(f.finish) LIKE $${i++}`);         params.push(`%${finish.toLowerCase()}%`); }
    if (cert)   { conditions.push(`LOWER(f.certifications) LIKE $${i++}`); params.push(`%${cert.toLowerCase()}%`); }

    if (maxMoq) {
      conditions.push(`f.bulk_moq_yards ~ '^[0-9]+(\\.[0-9]+)?$' AND f.bulk_moq_yards::numeric <= $${i++}`);
      params.push(parseFloat(maxMoq));
    }
    if (minGsm) {
      conditions.push(`f.weight_gsm ~ '^[0-9]+(\\.[0-9]+)?$' AND f.weight_gsm::numeric >= $${i++}`);
      params.push(parseFloat(minGsm));
    }
    if (maxGsm) {
      conditions.push(`f.weight_gsm ~ '^[0-9]+(\\.[0-9]+)?$' AND f.weight_gsm::numeric <= $${i++}`);
      params.push(parseFloat(maxGsm));
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await pool.query(`
      SELECT
        f.id, f.location_id, f.article_no, f.fabric_type, f.content,
        f.weight_gsm, f.width_inches, f.construction, f.finish, f.shrinkage,
        f.dye_method, f.bulk_moq_yards, f.bulk_moq_order, f.bulk_price_usd,
        f.bulk_lead_time, f.sms_moq_yards, f.sms_price_usd, f.sms_lead_time,
        f.sms_upcharge, f.certifications, f.care_instructions,
        f.additional_comments, f.source_file, f.source_file_hash,
        f.manually_edited_fields, f.last_ai_sync, f.imported_at,
        ml.coo, ml.country_flag, ml.lead_time_sms, ml.lead_time_bulk,
        ml.moq_yards, ml.price_from, ml.capabilities,
        m.id AS mill_id, m.company_name, m.initials
      FROM fabrics f
      JOIN mill_locations ml ON f.location_id = ml.id
      JOIN mills m ON ml.mill_id = m.id
      ${where}
      ORDER BY f.imported_at DESC
    `, params);

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
