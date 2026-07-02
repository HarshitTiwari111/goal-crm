const express = require('express');
const { getDB } = require('../db');
const { authenticate, getSubordinateIds } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, (req, res) => {
  if (req.user.role === 'member') return res.status(403).json({ error: 'Access denied' });

  const db = getDB();
  const { limit = 200, month } = req.query;

  if (req.user.role === 'admin') {
    let sql = `SELECT a.*, u1.name as actor_name, u2.name as target_name
               FROM audit a
               LEFT JOIN users u1 ON a.actor = u1.id
               LEFT JOIN users u2 ON a.target_user = u2.id`;
    const params = [];
    if (month) { sql += ' WHERE a.month = ?'; params.push(month); }
    sql += ` ORDER BY a.timestamp DESC LIMIT ?`;
    params.push(parseInt(limit));

    const rows = db.exec(sql, params);
    if (!rows.length) return res.json([]);
    return res.json(rows[0].values.map(r => {
      const obj = {};
      rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
      return obj;
    }));
  }

  // Manager/leader: filtered
  const ids = getSubordinateIds(req.user.id);
  const placeholders = ids.map(() => '?').join(',');
  let sql = `SELECT a.*, u1.name as actor_name, u2.name as target_name
             FROM audit a
             LEFT JOIN users u1 ON a.actor = u1.id
             LEFT JOIN users u2 ON a.target_user = u2.id
             WHERE (a.actor IN (${placeholders}) OR a.target_user IN (${placeholders}))`;
  const params = [...ids, ...ids];
  if (month) { sql += ' AND a.month = ?'; params.push(month); }
  sql += ` ORDER BY a.timestamp DESC LIMIT ?`;
  params.push(parseInt(limit));

  const rows = db.exec(sql, params);
  if (!rows.length) return res.json([]);
  res.json(rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    return obj;
  }));
});

module.exports = router;
