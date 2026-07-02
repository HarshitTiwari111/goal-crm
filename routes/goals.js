const express = require('express');
const { getDB, saveDB, addAudit } = require('../db');
const { authenticate, canViewUser, getSubordinateIds } = require('../middleware/auth');

const router = express.Router();

function parseRow(cols, row) {
  const obj = {};
  cols.forEach((c, i) => {
    if (c === 'weekly' || c === 'meetings') {
      try { obj[c] = JSON.parse(row[i] || '[]'); } catch { obj[c] = []; }
    } else {
      obj[c] = row[i];
    }
  });
  return obj;
}

router.get('/', authenticate, (req, res) => {
  const db = getDB();
  const { month, user_id } = req.query;
  const ids = getSubordinateIds(req.user.id);
  const placeholders = ids.map(() => '?').join(',');

  let sql = `SELECT m.*, u.name as user_name, u.vertical as user_vertical, u.role as user_role
             FROM months m JOIN users u ON m.user_id = u.id
             WHERE m.user_id IN (${placeholders})`;
  const params = [...ids];

  if (month) { sql += ' AND m.month = ?'; params.push(month); }
  if (user_id) {
    const uid = parseInt(user_id);
    if (!canViewUser(req.user, uid)) return res.status(403).json({ error: 'Access denied' });
    sql += ' AND m.user_id = ?';
    params.push(uid);
  }

  sql += ' ORDER BY m.month DESC, u.name';
  const rows = db.exec(sql, params);
  if (!rows.length) return res.json([]);

  const goals = rows[0].values.map(r => parseRow(rows[0].columns, r));
  res.json(goals);
});

router.get('/:userId/:month', authenticate, (req, res) => {
  const userId = parseInt(req.params.userId);
  const { month } = req.params;
  if (!canViewUser(req.user, userId)) return res.status(403).json({ error: 'Access denied' });

  const db = getDB();
  const rows = db.exec(
    `SELECT m.*, u.name as user_name, u.vertical as user_vertical
     FROM months m JOIN users u ON m.user_id = u.id
     WHERE m.user_id = ? AND m.month = ?`, [userId, month]
  );
  if (!rows.length || !rows[0].values.length) return res.status(404).json({ error: 'Goal not found' });
  res.json(parseRow(rows[0].columns, rows[0].values[0]));
});

router.post('/', authenticate, (req, res) => {
  const { user_id, month, goal_spend, goal_revenue, goal_profit, weeks } = req.body;
  const targetUser = user_id || req.user.id;

  if (targetUser !== req.user.id && !canViewUser(req.user, targetUser)) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const db = getDB();

  // Check if month is locked
  const existing = db.exec("SELECT id, locked FROM months WHERE user_id = ? AND month = ?", [targetUser, month]);
  if (existing.length && existing[0].values.length && existing[0].values[0][1]) {
    return res.status(403).json({ error: 'Month is locked' });
  }

  let status = 'draft';
  if (req.user.role === 'admin') status = 'approved';
  else if (req.user.role === 'leader' && targetUser === req.user.id) status = 'pending_admin';
  else if (req.user.role === 'leader' && targetUser !== req.user.id) status = 'pending_admin';
  else if (req.user.role === 'member') status = 'pending_leader';

  if (existing.length && existing[0].values.length) {
    db.run(
      `UPDATE months SET goal_spend=?, goal_revenue=?, goal_profit=?, weeks=?, goal_status=?, goal_remark=NULL, updated_at=datetime('now')
       WHERE user_id=? AND month=?`,
      [goal_spend || 0, goal_revenue || 0, goal_profit || 0, weeks || 4, status, targetUser, month]
    );
  } else {
    db.run(
      `INSERT INTO months (user_id, month, goal_spend, goal_revenue, goal_profit, weeks, goal_status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [targetUser, month, goal_spend || 0, goal_revenue || 0, goal_profit || 0, weeks || 4, status]
    );
  }

  saveDB();
  addAudit(req.user.id, 'goal_submit', targetUser, month, `Goal submitted: spend=${goal_spend}, revenue=${goal_revenue}, profit=${goal_profit}`);
  res.json({ ok: true, status });
});

router.post('/:userId/:month/approve', authenticate, (req, res) => {
  const userId = parseInt(req.params.userId);
  const { month } = req.params;

  const db = getDB();
  const rows = db.exec("SELECT goal_status FROM months WHERE user_id = ? AND month = ?", [userId, month]);
  if (!rows.length || !rows[0].values.length) return res.status(404).json({ error: 'Goal not found' });

  const currentStatus = rows[0].values[0][0];

  if (req.user.role === 'leader') {
    if (currentStatus !== 'pending_leader') return res.status(400).json({ error: 'Goal is not pending leader approval' });
    const targetRows = db.exec("SELECT leader_id FROM users WHERE id = ?", [userId]);
    if (!targetRows.length || targetRows[0].values[0][0] !== req.user.id) {
      return res.status(403).json({ error: 'Not your team member' });
    }
    db.run("UPDATE months SET goal_status = 'pending_admin', updated_at = datetime('now') WHERE user_id = ? AND month = ?", [userId, month]);
    saveDB();
    addAudit(req.user.id, 'goal_approve_leader', userId, month, 'Leader approved');
    return res.json({ ok: true, status: 'pending_admin' });
  }

  if (req.user.role === 'admin') {
    if (!['pending_admin', 'pending_leader'].includes(currentStatus)) {
      return res.status(400).json({ error: 'Goal is not pending approval' });
    }
    db.run("UPDATE months SET goal_status = 'approved', updated_at = datetime('now') WHERE user_id = ? AND month = ?", [userId, month]);
    saveDB();
    addAudit(req.user.id, 'goal_approve_admin', userId, month, 'Admin approved');
    return res.json({ ok: true, status: 'approved' });
  }

  res.status(403).json({ error: 'Not authorized to approve' });
});

router.post('/:userId/:month/reject', authenticate, (req, res) => {
  const userId = parseInt(req.params.userId);
  const { month } = req.params;
  const { remark } = req.body;

  if (!['admin', 'leader'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Not authorized to reject' });
  }

  const db = getDB();
  db.run(
    "UPDATE months SET goal_status = 'rejected', goal_remark = ?, updated_at = datetime('now') WHERE user_id = ? AND month = ?",
    [remark || 'Rejected', userId, month]
  );
  saveDB();
  addAudit(req.user.id, 'goal_reject', userId, month, `Rejected: ${remark || 'No reason'}`);
  res.json({ ok: true });
});

router.post('/distribute', authenticate, (req, res) => {
  if (req.user.role !== 'leader' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only leaders can distribute targets' });
  }

  const { month, targets } = req.body;
  if (!month || !targets || !Array.isArray(targets)) {
    return res.status(400).json({ error: 'month and targets array required' });
  }

  const db = getDB();
  targets.forEach(t => {
    if (!canViewUser(req.user, t.user_id)) return;

    const existing = db.exec("SELECT id, locked FROM months WHERE user_id = ? AND month = ?", [t.user_id, month]);
    if (existing.length && existing[0].values.length && existing[0].values[0][1]) return;

    const status = req.user.role === 'admin' ? 'approved' : 'pending_admin';

    if (existing.length && existing[0].values.length) {
      db.run(
        `UPDATE months SET goal_spend=?, goal_revenue=?, goal_profit=?, weeks=?, goal_status=?, updated_at=datetime('now')
         WHERE user_id=? AND month=?`,
        [t.goal_spend || 0, t.goal_revenue || 0, t.goal_profit || 0, t.weeks || 4, status, t.user_id, month]
      );
    } else {
      db.run(
        `INSERT INTO months (user_id, month, goal_spend, goal_revenue, goal_profit, weeks, goal_status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [t.user_id, month, t.goal_spend || 0, t.goal_revenue || 0, t.goal_profit || 0, t.weeks || 4, status]
      );
    }
  });

  saveDB();
  addAudit(req.user.id, 'distribute_targets', null, month, `Distributed targets to ${targets.length} members`);
  res.json({ ok: true });
});

router.post('/:userId/:month/lock', authenticate, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only admin can lock months' });

  const userId = parseInt(req.params.userId);
  const { month } = req.params;
  const db = getDB();

  db.run("UPDATE months SET locked = 1, updated_at = datetime('now') WHERE user_id = ? AND month = ?", [userId, month]);
  saveDB();
  addAudit(req.user.id, 'month_lock', userId, month, 'Month locked');
  res.json({ ok: true });
});

router.post('/lock-month', authenticate, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only admin can lock months' });

  const { month } = req.body;
  const db = getDB();
  db.run("UPDATE months SET locked = 1, updated_at = datetime('now') WHERE month = ?", [month]);
  saveDB();
  addAudit(req.user.id, 'month_lock_all', null, month, 'All goals for month locked');
  res.json({ ok: true });
});

module.exports = router;
