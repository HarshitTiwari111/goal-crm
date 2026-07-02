const express = require('express');
const { getDB, saveDB, addAudit } = require('../db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, (req, res) => {
  const db = getDB();
  let sql = "SELECT * FROM verticals";
  if (req.user.role !== 'admin') sql += " WHERE status = 'approved'";
  sql += " ORDER BY name";

  const rows = db.exec(sql);
  if (!rows.length) return res.json([]);

  const verts = rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    return obj;
  });
  res.json(verts);
});

router.post('/', authenticate, (req, res) => {
  if (req.user.role === 'member') return res.status(403).json({ error: 'Members cannot add verticals' });

  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Name required' });

  const db = getDB();
  const existing = db.exec("SELECT id FROM verticals WHERE name = ?", [name]);
  if (existing.length && existing[0].values.length) {
    return res.status(409).json({ error: 'Vertical already exists' });
  }

  const status = req.user.role === 'admin' ? 'approved' : 'pending';
  db.run("INSERT INTO verticals (name, status, requested_by) VALUES (?, ?, ?)", [name, status, req.user.id]);
  saveDB();
  addAudit(req.user.id, 'vertical_add', null, null, `Vertical "${name}" ${status}`);
  res.json({ ok: true, status });
});

router.post('/:id/approve', authenticate, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only admin can approve verticals' });

  const id = parseInt(req.params.id);
  const db = getDB();
  db.run("UPDATE verticals SET status = 'approved' WHERE id = ?", [id]);
  saveDB();
  addAudit(req.user.id, 'vertical_approve', null, null, `Vertical #${id} approved`);
  res.json({ ok: true });
});

router.delete('/:id', authenticate, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only admin can delete verticals' });

  const id = parseInt(req.params.id);
  const db = getDB();
  db.run("DELETE FROM verticals WHERE id = ?", [id]);
  saveDB();
  res.json({ ok: true });
});

module.exports = router;
