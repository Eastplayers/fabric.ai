require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const { pool, setup } = require('./database');

const authRoutes     = require('./routes/auth');
const millsRoutes    = require('./routes/mills');
const fabricsRoutes  = require('./routes/fabrics');
const searchRoutes   = require('./routes/search');
const adminRoutes    = require('./routes/admin');
const projectsRoutes = require('./routes/projects');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', db: err.message });
  }
});

app.use('/api/auth',     authRoutes);
app.use('/api/mills',    millsRoutes);
app.use('/api/fabrics',  fabricsRoutes);
app.use('/api/search',   searchRoutes);
app.use('/api/admin',    adminRoutes);
app.use('/api/projects', projectsRoutes);

async function setupWithRetry(maxAttempts = 5, delayMs = 10000) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await setup();
      console.log('[DB] Setup complete.');
      return;
    } catch (err) {
      if (attempt === maxAttempts) {
        console.error('[DB] Setup failed after all retries — server running, DB errors handled per-request:', err.message);
        return;
      }
      console.log(`[DB] Setup attempt ${attempt}/${maxAttempts} failed: ${err.message} — retrying in ${delayMs / 1000}s`);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
}

async function start() {
  // Listen immediately so the process never exits on DB failure.
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
  // DB setup runs in background — /api/health returns 500 until DB is ready.
  setupWithRetry();
}

start();
