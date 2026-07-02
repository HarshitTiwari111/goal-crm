const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getDB, saveDB, addAudit } = require('../db');
const { authenticate, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  const db = getDB();
  const rows = db.exec("SELECT id, username, password_hash, name, role, vertical, active FROM users WHERE username = ?", [username]);
  if (!rows.length || !rows[0].values.length) return res.status(401).json({ error: 'Invalid credentials' });

  const user = {};
  rows[0].columns.forEach((c, i) => { user[c] = rows[0].values[0][i]; });

  if (!user.active) return res.status(403).json({ error: 'Account disabled' });
  if (!bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid credentials' });

  const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  res.cookie('token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.json({ id: user.id, username: user.username, name: user.name, role: user.role, vertical: user.vertical });
});

router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

router.get('/me', authenticate, (req, res) => {
  res.json(req.user);
});

router.post('/change-password', authenticate, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Both passwords required' });
  if (newPassword.length < 4) return res.status(400).json({ error: 'Password too short' });

  const db = getDB();
  const rows = db.exec("SELECT password_hash FROM users WHERE id = ?", [req.user.id]);
  if (!rows.length) return res.status(404).json({ error: 'User not found' });

  const hash = rows[0].values[0][0];
  if (!bcrypt.compareSync(currentPassword, hash)) return res.status(401).json({ error: 'Current password incorrect' });

  const newHash = bcrypt.hashSync(newPassword, 10);
  db.run("UPDATE users SET password_hash = ? WHERE id = ?", [newHash, req.user.id]);
  saveDB();
  addAudit(req.user.id, 'password_change', req.user.id, null, 'Password changed');
  res.json({ ok: true });
});

module.exports = router;
