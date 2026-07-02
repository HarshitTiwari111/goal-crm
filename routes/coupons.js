const express = require('express');
const { getDB, saveDB, addAudit } = require('../db');
const { authenticate, canViewUser, getSubordinateIds } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, (req, res) => {
  const db = getDB();

  if (req.user.role === 'admin') {
    const rows = db.exec(`SELECT c.*, u.name as assigned_name FROM coupons c
                          LEFT JOIN users u ON c.assigned_to = u.id ORDER BY c.created_at DESC`);
    if (!rows.length) return res.json([]);
    return res.json(rows[0].values.map(r => {
      const obj = {};
      rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
      return obj;
    }));
  }

  if (req.user.role === 'member') {
    const rows = db.exec(
      `SELECT c.*, u.name as assigned_name FROM coupons c
       LEFT JOIN users u ON c.assigned_to = u.id
       WHERE c.assigned_to = ? OR c.vertical = ? ORDER BY c.created_at DESC`,
      [req.user.id, req.user.vertical]
    );
    if (!rows.length) return res.json([]);
    return res.json(rows[0].values.map(r => {
      const obj = {};
      rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
      return obj;
    }));
  }

  // Manager/leader: see sub-tree coupons
  const ids = getSubordinateIds(req.user.id);
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.exec(
    `SELECT c.*, u.name as assigned_name FROM coupons c
     LEFT JOIN users u ON c.assigned_to = u.id
     WHERE c.assigned_to IN (${placeholders}) OR c.created_by IN (${placeholders})
     ORDER BY c.created_at DESC`,
    [...ids, ...ids]
  );
  if (!rows.length) return res.json([]);
  res.json(rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    return obj;
  }));
});

router.post('/', authenticate, (req, res) => {
  if (req.user.role === 'member') return res.status(403).json({ error: 'Members cannot create coupons' });

  const { code, brand, vertical, discount, valid_from, expiry, assigned_to, status, note } = req.body;
  if (!code) return res.status(400).json({ error: 'Code required' });

  if (assigned_to && !canViewUser(req.user, assigned_to)) {
    return res.status(403).json({ error: 'Cannot assign coupon to user outside your scope' });
  }

  const db = getDB();
  db.run(
    `INSERT INTO coupons (code, brand, vertical, discount, valid_from, expiry, assigned_to, status, note, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [code, brand || '', vertical || '', discount || '', valid_from || '', expiry || '',
     assigned_to || null, status || 'active', note || '', req.user.id]
  );
  saveDB();
  addAudit(req.user.id, 'coupon_create', assigned_to, null, `Coupon: ${code}`);
  res.json({ ok: true });
});

router.put('/:id', authenticate, (req, res) => {
  if (req.user.role === 'member') return res.status(403).json({ error: 'Members cannot edit coupons' });

  const id = parseInt(req.params.id);
  const { code, brand, vertical, discount, valid_from, expiry, assigned_to, status, note } = req.body;
  const db = getDB();

  db.run(
    `UPDATE coupons SET code=?, brand=?, vertical=?, discount=?, valid_from=?, expiry=?,
     assigned_to=?, status=?, note=? WHERE id=?`,
    [code, brand || '', vertical || '', discount || '', valid_from || '', expiry || '',
     assigned_to || null, status || 'active', note || '', id]
  );
  saveDB();
  addAudit(req.user.id, 'coupon_update', assigned_to, null, `Coupon #${id} updated`);
  res.json({ ok: true });
});

module.exports = router;
