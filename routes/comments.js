const express = require('express');
const { getDB, saveDB } = require('../db');
const { authenticate, canViewUser } = require('../middleware/auth');

const router = express.Router();

router.get('/:userId/:month', authenticate, (req, res) => {
  const userId = parseInt(req.params.userId);
  const { month } = req.params;
  if (!canViewUser(req.user, userId)) return res.status(403).json({ error: 'Access denied' });

  const db = getDB();
  const rows = db.exec(
    `SELECT c.*, u.name as author_name FROM comments c
     JOIN users u ON c.author = u.id
     WHERE c.user_id = ? AND c.month = ? ORDER BY c.created_at ASC`,
    [userId, month]
  );
  if (!rows.length) return res.json([]);

  const comments = rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    return obj;
  });
  res.json(comments);
});

router.post('/', authenticate, (req, res) => {
  const { user_id, month, week_index, text } = req.body;
  if (!user_id || !month || !text) return res.status(400).json({ error: 'user_id, month, text required' });

  if (req.user.role === 'member' && user_id !== req.user.id) {
    return res.status(403).json({ error: 'Members can only comment on their own data' });
  }
  if (!canViewUser(req.user, user_id)) return res.status(403).json({ error: 'Access denied' });

  const db = getDB();
  db.run(
    "INSERT INTO comments (user_id, month, week_index, author, text) VALUES (?, ?, ?, ?, ?)",
    [user_id, month, week_index != null ? week_index : null, req.user.id, text]
  );
  saveDB();
  res.json({ ok: true });
});

module.exports = router;
