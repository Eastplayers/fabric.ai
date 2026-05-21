const path = require('path');
require('dotenv').config({
  path: path.resolve(__dirname, '.env'),
});
console.log('[DB] DATABASE_URL loaded:', process.env.DATABASE_URL ? 'YES' : 'NO - CHECK .env PATH');
const { Pool } = require('pg');

function normalizeDatabaseUrl(databaseUrl) {
  if (!databaseUrl) return databaseUrl;
  const parsed = new URL(databaseUrl);
  const sslMode = parsed.searchParams.get('sslmode');
  if (sslMode === 'require' && !parsed.searchParams.has('uselibpqcompat')) {
    parsed.searchParams.set('uselibpqcompat', 'true');
  }
  return parsed.toString();
}

const pool = new Pool({ connectionString: normalizeDatabaseUrl(process.env.DATABASE_URL) });

pool.on('error', (err) => {
  console.error('[DB] Unexpected pool error:', err.message);
});

// The sandbox database may take a moment to accept connections after startup.
async function waitForDb(maxAttempts = 10, delayMs = 3000) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await pool.query('SELECT 1');
      console.log('[DB] Connection: OK');
      return;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      console.log(`[DB] Not ready (attempt ${attempt}/${maxAttempts}): ${err.message} — retrying in ${delayMs}ms`);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
}

// Reconnect-safe query wrapper. Use this instead of pool.query() in all routes.
async function query(text, params) {
  try {
    return await pool.query(text, params);
  } catch (err) {
    const isConnErr =
      err.code === 'ECONNRESET' ||
      err.code === 'ECONNREFUSED' ||
      err.code === 'ETIMEDOUT' ||
      (err.message && err.message.includes('Connection terminated'));
    if (isConnErr) {
      console.log('[DB] Connection lost, reconnecting...');
      await new Promise(r => setTimeout(r, 2000));
      return await pool.query(text, params);
    }
    throw err;
  }
}

async function setup() {
  await waitForDb();
  const client = await pool.connect();
  try {
    await client.query('CREATE EXTENSION IF NOT EXISTS vector');

    await client.query(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        subscription_plan TEXT DEFAULT 'free',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS mills (
        id SERIAL PRIMARY KEY,
        company_name TEXT NOT NULL,
        initials TEXT,
        website TEXT,
        contact_email TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS mill_locations (
        id SERIAL PRIMARY KEY,
        mill_id INTEGER REFERENCES mills(id) ON DELETE CASCADE,
        coo TEXT NOT NULL,
        country_flag TEXT,
        lead_time_sms TEXT,
        lead_time_bulk TEXT,
        moq_yards TEXT,
        price_from TEXT,
        capabilities TEXT,
        certifications TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS fabrics (
        id SERIAL PRIMARY KEY,
        location_id INTEGER REFERENCES mill_locations(id) ON DELETE CASCADE,
        article_no TEXT,
        fabric_type TEXT,
        content TEXT,
        weight_gsm TEXT,
        width_inches TEXT,
        construction TEXT,
        finish TEXT,
        shrinkage TEXT,
        dye_method TEXT,
        bulk_moq_yards TEXT,
        bulk_moq_order TEXT,
        bulk_price_usd TEXT,
        bulk_lead_time TEXT,
        sms_moq_yards TEXT,
        sms_price_usd TEXT,
        sms_lead_time TEXT,
        sms_upcharge TEXT,
        certifications TEXT,
        care_instructions TEXT,
        additional_comments TEXT,
        raw_text TEXT,
        source_file TEXT,
        embedding vector(1024),
        imported_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS fabrics_embedding_idx
      ON fabrics USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS import_log (
        id SERIAL PRIMARY KEY,
        file_path TEXT,
        file_name TEXT NOT NULL,
        file_hash TEXT UNIQUE NOT NULL,
        status TEXT DEFAULT 'pending',
        error_message TEXT,
        fabric_id INTEGER,
        imported_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS duplicate_candidates (
        id SERIAL PRIMARY KEY,
        type TEXT NOT NULL,
        entity_a_id INTEGER NOT NULL,
        entity_b_id INTEGER NOT NULL,
        confidence REAL,
        reason TEXT,
        status TEXT DEFAULT 'pending',
        resolution TEXT,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS knowledge_files (
        id SERIAL PRIMARY KEY,
        original_filename TEXT NOT NULL,
        md_filename TEXT NOT NULL,
        md_path TEXT NOT NULL,
        file_hash TEXT UNIQUE NOT NULL,
        title TEXT,
        description TEXT,
        category TEXT,
        chunk_count INTEGER DEFAULT 0,
        status TEXT DEFAULT 'processing',
        uploaded_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS knowledge_chunks (
        id SERIAL PRIMARY KEY,
        file_id INTEGER REFERENCES knowledge_files(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        content TEXT NOT NULL,
        embedding vector(1024),
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx
      ON knowledge_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 50)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS project_messages (
        id SERIAL PRIMARY KEY,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        matched_fabric_ids INTEGER[],
        used_knowledge BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS project_fabrics (
        id SERIAL PRIMARY KEY,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        fabric_id INTEGER REFERENCES fabrics(id) ON DELETE CASCADE,
        notes TEXT,
        saved_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(project_id, fabric_id)
      )
    `);

    // Contact fields added to mills
    for (const col of [
      ['address', 'TEXT'], ['city', 'TEXT'], ['country', 'TEXT'],
      ['phone', 'TEXT'], ['contact_person', 'TEXT'], ['contact_title', 'TEXT'],
    ]) {
      await client.query(`ALTER TABLE mills ADD COLUMN IF NOT EXISTS ${col[0]} ${col[1]}`);
    }

    // Contact fields added to mill_locations
    for (const col of [
      ['address', 'TEXT'], ['city', 'TEXT'], ['phone', 'TEXT'],
      ['contact_person', 'TEXT'], ['contact_email', 'TEXT'],
      ['additional_notes', 'TEXT'],
    ]) {
      await client.query(`ALTER TABLE mill_locations ADD COLUMN IF NOT EXISTS ${col[0]} ${col[1]}`);
    }

    // Data integrity: manual edit tracking on fabrics
    for (const stmt of [
      `ALTER TABLE fabrics ADD COLUMN IF NOT EXISTS manually_edited_fields TEXT[] DEFAULT '{}'`,
      `ALTER TABLE fabrics ADD COLUMN IF NOT EXISTS source_file_hash TEXT`,
      `ALTER TABLE fabrics ADD COLUMN IF NOT EXISTS last_ai_sync TIMESTAMPTZ`,
      `ALTER TABLE import_log ADD COLUMN IF NOT EXISTS action TEXT`,
      `ALTER TABLE import_log ADD COLUMN IF NOT EXISTS manual_fields_kept INTEGER`,
    ]) {
      await client.query(stmt);
    }

    console.log('All tables created/verified.');
    await seed(client);
  } finally {
    client.release();
  }
}

async function seed(client) {
  const { rows } = await client.query('SELECT COUNT(*) FROM mills');
  if (parseInt(rows[0].count) > 0) return;

  console.log('Seeding initial mill data...');

  // Mill 1: DAE KYUNG
  const { rows: [mill1] } = await client.query(
    `INSERT INTO mills (company_name, initials) VALUES ($1, $2) RETURNING id`,
    ['DAE KYUNG TEXTILE CO., LTD.', 'DK']
  );
  const { rows: [loc1] } = await client.query(
    `INSERT INTO mill_locations (mill_id, coo, country_flag, lead_time_sms, lead_time_bulk, moq_yards, price_from, capabilities)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [mill1.id, 'South Korea', '🇰🇷', '3 weeks', '4 weeks', '700', '3.10', 'Warp Knit,Mesh,Nylon,Spandex']
  );
  await client.query(
    `INSERT INTO fabrics (location_id, article_no, fabric_type, content, weight_gsm, width_inches,
      bulk_moq_yards, bulk_price_usd, bulk_lead_time, sms_moq_yards, sms_upcharge, sms_lead_time, source_file)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [loc1.id, 'K1289', 'WARP KNIT(MESH)', '82% NYLON 18% SPANDEX', '156', '42',
     '700', '3.10', '4 weeks', '120', '200', '3 weeks', 'seed']
  );

  // Mill 2: DRY-TEX
  const { rows: [mill2] } = await client.query(
    `INSERT INTO mills (company_name, initials) VALUES ($1, $2) RETURNING id`,
    ['DRY-TEX', 'DT']
  );
  const { rows: [loc2] } = await client.query(
    `INSERT INTO mill_locations (mill_id, coo, country_flag, lead_time_sms, lead_time_bulk, moq_yards, price_from, capabilities)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [mill2.id, 'China', '🇨🇳', '30 days', '50 days', '1200', '4.98', 'Woven,Softshell,Polyester,DWR']
  );
  await client.query(
    `INSERT INTO fabrics (location_id, article_no, fabric_type, content, weight_gsm, width_inches, finish,
      bulk_moq_yards, bulk_price_usd, bulk_lead_time, sms_moq_yards, sms_lead_time, source_file)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [loc2.id, 'C8375', 'WOVEN SOFTSHELL', 'FACE: 94% POLY 6% SPANDEX; BACK: 100% POLY', '305-310', '57', 'DWR',
     '1200', '4.98', '50 days', '80', '30 days', 'seed']
  );

  console.log('Seed data inserted.');
}

module.exports = { pool, setup, query };
