const router = require('express').Router();
const { pool } = require('../database');
const auth = require('../middleware/auth');

router.use(auth);

// GET /api/mills — full mill list with locations + contact info
router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        m.id, m.company_name, m.initials, m.contact_email, m.website, m.created_at,
        m.address, m.city, m.country, m.phone, m.contact_person, m.contact_title,
        ml.id          AS location_id,
        ml.coo,
        ml.country_flag,
        ml.lead_time_sms,
        ml.lead_time_bulk,
        ml.moq_yards,
        ml.price_from,
        ml.capabilities,
        ml.certifications,
        ml.address     AS loc_address,
        ml.city        AS loc_city,
        ml.phone       AS loc_phone,
        ml.contact_person AS loc_contact_person,
        ml.contact_email  AS loc_contact_email,
        ml.additional_notes AS loc_additional_notes,
        COUNT(f.id)::int AS fabric_count
      FROM mills m
      LEFT JOIN mill_locations ml ON ml.mill_id = m.id
      LEFT JOIN fabrics f ON f.location_id = ml.id
      GROUP BY m.id, ml.id
      ORDER BY m.company_name, ml.coo
    `);

    const millMap = new Map();
    for (const row of rows) {
      if (!millMap.has(row.id)) {
        millMap.set(row.id, {
          id:            row.id,
          company_name:  row.company_name,
          initials:      row.initials,
          contact_email: row.contact_email,
          website:       row.website,
          created_at:    row.created_at,
          address:       row.address,
          city:          row.city,
          country:       row.country,
          phone:         row.phone,
          contact_person: row.contact_person,
          contact_title:  row.contact_title,
          total_fabrics: 0,
          locations: [],
        });
      }
      const mill = millMap.get(row.id);
      if (row.location_id) {
        const count = row.fabric_count || 0;
        mill.total_fabrics += count;
        mill.locations.push({
          id:             row.location_id,
          coo:            row.coo,
          country_flag:   row.country_flag,
          lead_time_sms:  row.lead_time_sms,
          lead_time_bulk: row.lead_time_bulk,
          moq_yards:      row.moq_yards,
          price_from:     row.price_from,
          capabilities:   row.capabilities,
          certifications: row.certifications,
          address:        row.loc_address,
          city:           row.loc_city,
          phone:          row.loc_phone,
          contact_person:   row.loc_contact_person,
          contact_email:    row.loc_contact_email,
          additional_notes: row.loc_additional_notes,
          fabric_count:     count,
        });
      }
    }

    res.json(Array.from(millMap.values()));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/mills/:id/all-fabrics — all fabrics for a mill across all locations
router.get('/:id/all-fabrics', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT f.*, ml.coo, ml.country_flag
      FROM fabrics f
      JOIN mill_locations ml ON f.location_id = ml.id
      WHERE ml.mill_id = $1
      ORDER BY ml.coo, f.article_no
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/mills/:locationId/fabrics — fabrics for a single location (existing)
router.get('/:locationId/fabrics', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM fabrics WHERE location_id = $1 ORDER BY imported_at DESC',
      [req.params.locationId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
