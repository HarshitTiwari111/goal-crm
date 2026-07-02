const express = require('express');
const { getDB, saveDB, addAudit } = require('../db');
const { authenticate, canViewUser } = require('../middleware/auth');

const router = express.Router();

router.post('/:userId/:month', authenticate, (req, res) => {
  const userId = parseInt(req.params.userId);
  const { month } = req.params;
  const { weekIndex, spend, revenue, profit, reason, note } = req.body;

  if (req.user.role === 'member' && userId !== req.user.id) {
    return res.status(403).json({ error: 'Members can only enter their own actuals' });
  }
  if (!canViewUser(req.user, userId)) return res.status(403).json({ error: 'Access denied' });

  const db = getDB();
  const rows = db.exec("SELECT weekly, locked, weeks FROM months WHERE user_id = ? AND month = ?", [userId, month]);
  if (!rows.length || !rows[0].values.length) return res.status(404).json({ error: 'Goal not found for this month' });

  const locked = rows[0].values[0][1];
  const totalWeeks = rows[0].values[0][2];
  if (locked && req.user.role !== 'admin') return res.status(403).json({ error: 'Month is locked' });

  let weekly;
  try { weekly = JSON.parse(rows[0].values[0][0] || '[]'); } catch { weekly = []; }

  while (weekly.length <= weekIndex) {
    weekly.push({ spend: 0, revenue: 0, profit: 0, reason: '', note: '' });
  }

  if (weekIndex < 0 || weekIndex >= totalWeeks) {
    return res.status(400).json({ error: 'Invalid week index' });
  }

  weekly[weekIndex] = {
    spend: spend || 0,
    revenue: revenue || 0,
    profit: profit || 0,
    reason: reason || '',
    note: note || ''
  };

  db.run("UPDATE months SET weekly = ?, updated_at = datetime('now') WHERE user_id = ? AND month = ?",
    [JSON.stringify(weekly), userId, month]);
  saveDB();
  addAudit(req.user.id, 'weekly_update', userId, month, `Week ${weekIndex + 1} updated`);
  res.json({ ok: true, weekly });
});

router.post('/:userId/:month/self-review', authenticate, (req, res) => {
  const userId = parseInt(req.params.userId);
  if (userId !== req.user.id) return res.status(403).json({ error: 'Can only write your own self-review' });

  const { month } = req.params;
  const { text } = req.body;
  const db = getDB();

  db.run("UPDATE months SET self_review = ?, updated_at = datetime('now') WHERE user_id = ? AND month = ?",
    [text, userId, month]);
  saveDB();
  res.json({ ok: true });
});

module.exports = router;
