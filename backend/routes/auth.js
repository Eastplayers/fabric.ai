const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../database');
const auth = require('../middleware/auth');

const FREE_EMAIL_DOMAINS = [
  'gmail', 'yahoo', 'hotmail', 'outlook', 'icloud', 'protonmail', 'aol',
  'live', 'msn', 'me', 'mac', 'googlemail', 'ymail', 'rocketmail',
  'zoho', 'mail', 'inbox', 'fastmail',
];

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

router.post('/register', async (req, res) => {
  console.log('[Auth] Register attempt:', req.body?.email);
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    const domain = email.split('@')[1]?.split('.')[0]?.toLowerCase();
    if (FREE_EMAIL_DOMAINS.includes(domain)) {
      return res.status(400).json({ error: 'Please use your company email' });
    }

    const hash = await bcrypt.hash(password, 10);
    const { rows: [user] } = await query(
      `INSERT INTO users (email, password_hash, subscription_plan)
       VALUES ($1, $2, 'free') RETURNING id, email, subscription_plan`,
      [email.toLowerCase(), hash]
    );

    return res.json({ token: signToken(user), user });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Email already registered' });
    return res.status(500).json({ error: 'Database error', detail: err.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const { rows } = await query(
      'SELECT * FROM users WHERE email = $1',
      [email?.toLowerCase()]
    );
    if (!rows.length) return res.status(401).json({ error: 'Invalid credentials' });

    const user = rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    res.json({
      token: signToken(user),
      user: { id: user.id, email: user.email, subscription_plan: user.subscription_plan },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/me', auth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
