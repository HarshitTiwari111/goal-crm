const express = require('express');
const { getDB, saveDB, addAudit } = require('../db');
const { authenticate, canViewUser, getSubordinateIds } = require('../middleware/auth');

const router = express.Router();

router.get('/:userId', authenticate, (req, res) => {
  const userId = parseInt(req.params.userId);
  if (!canViewUser(req.user, userId)) return res.status(403).json({ error: 'Access denied' });

  const db = getDB();
  const { month } = req.query;
  let sql = `SELECT r.*, u.name as author_name FROM reviews r
             JOIN users u ON r.author = u.id WHERE r.user_id = ?`;
  const params = [userId];
  if (month) { sql += ' AND r.month = ?'; params.push(month); }
  sql += ' ORDER BY r.created_at DESC';

  const rows = db.exec(sql, params);
  if (!rows.length) return res.json([]);

  const reviews = rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    return obj;
  });
  res.json(reviews);
});

router.post('/', authenticate, (req, res) => {
  const { user_id, month, rating, text, is_self } = req.body;
  if (!user_id || !month) return res.status(400).json({ error: 'user_id and month required' });

  if (is_self && user_id !== req.user.id) {
    return res.status(403).json({ error: 'Cannot write self-review for another person' });
  }

  if (!is_self) {
    if (req.user.role === 'member') return res.status(403).json({ error: 'Members cannot write reviews for others' });
    if (!canViewUser(req.user, user_id)) return res.status(403).json({ error: 'Access denied' });
  }

  const db = getDB();
  db.run(
    "INSERT INTO reviews (user_id, month, author, rating, text, is_self) VALUES (?, ?, ?, ?, ?, ?)",
    [user_id, month, req.user.id, rating || null, text || '', is_self ? 1 : 0]
  );
  saveDB();
  addAudit(req.user.id, is_self ? 'self_review' : 'review_add', user_id, month, `Rating: ${rating || 'N/A'}`);
  res.json({ ok: true });
});

module.exports = router;
