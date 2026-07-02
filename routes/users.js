const express = require('express');
const bcrypt = require('bcryptjs');
const { getDB, saveDB, addAudit } = require('../db');
const { authenticate, requireRole, canViewUser, getSubordinateIds } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, (req, res) => {
  const db = getDB();
  const ids = getSubordinateIds(req.user.id);
  const placeholders = ids.map(() => '?').join(',');
  const rows = db.exec(
    `SELECT id, username, name, role, vertical, leader_id, manager_id, active, created_at
     FROM users WHERE id IN (${placeholders}) ORDER BY role, name`, ids
  );
  if (!rows.length) return res.json([]);
  const cols = rows[0].columns;
  const users = rows[0].values.map(r => {
    const u = {};
    cols.forEach((c, i) => { u[c] = r[i]; });
    return u;
  });
  res.json(users);
});

router.get('/:id', authenticate, (req, res) => {
  const id = parseInt(req.params.id);
  if (!canViewUser(req.user, id)) return res.status(403).json({ error: 'Access denied' });

  const db = getDB();
  const rows = db.exec(
    "SELECT id, username, name, role, vertical, leader_id, manager_id, active, created_at FROM users WHERE id = ?", [id]
  );
  if (!rows.length || !rows[0].values.length) return res.status(404).json({ error: 'User not found' });

  const user = {};
  rows[0].columns.forEach((c, i) => { user[c] = rows[0].values[0][i]; });
  res.json(user);
});

router.post('/', authenticate, (req, res) => {
  const { username, password, name, role, vertical, leader_id, manager_id } = req.body;
  if (!username || !password || !name || !role) {
    return res.status(400).json({ error: 'username, password, name, role are required' });
  }

  const validRoles = ['admin', 'manager', 'leader', 'member'];
  if (!validRoles.includes(role)) return res.status(400).json({ error: 'Invalid role' });

  // Permission checks
  if (req.user.role === 'member') return res.status(403).json({ error: 'Members cannot create users' });
  if (req.user.role === 'leader' && role !== 'member') {
    return res.status(403).json({ error: 'Leaders can only create members' });
  }
  if (req.user.role === 'manager' && !['leader', 'member'].includes(role)) {
    return res.status(403).json({ error: 'Managers can only create leaders and members' });
  }

  const db = getDB();
  const existing = db.exec("SELECT id FROM users WHERE username = ?", [username]);
  if (existing.length && existing[0].values.length) {
    return res.status(409).json({ error: 'Username already taken' });
  }

  const hash = bcrypt.hashSync(password, 10);
  let assignedLeader = leader_id || null;
  let assignedManager = manager_id || null;

  if (req.user.role === 'leader' && role === 'member') {
    assignedLeader = req.user.id;
  }
  if (req.user.role === 'manager' && role === 'leader') {
    assignedManager = req.user.id;
  }
  if (req.user.role === 'manager' && role === 'member' && assignedLeader) {
    const leaderRows = db.exec("SELECT manager_id FROM users WHERE id = ?", [assignedLeader]);
    if (!leaderRows.length || !leaderRows[0].values.length || leaderRows[0].values[0][0] !== req.user.id) {
      return res.status(403).json({ error: 'Can only assign members to your own leaders' });
    }
  }

  db.run(
    "INSERT INTO users (username, password_hash, name, role, vertical, leader_id, manager_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [username, hash, name, role, vertical || null, assignedLeader, assignedManager]
  );
  saveDB();

  const newRows = db.exec("SELECT id FROM users WHERE username = ?", [username]);
  const newId = newRows[0].values[0][0];
  addAudit(req.user.id, 'user_create', newId, null, `Created ${role}: ${name} (${username})`);
  res.json({ id: newId, username, name, role, vertical, leader_id: assignedLeader, manager_id: assignedManager });
});

router.put('/:id', authenticate, (req, res) => {
  const id = parseInt(req.params.id);
  if (req.user.role !== 'admin' && req.user.id !== id) {
    return res.status(403).json({ error: 'Only admins can edit other users' });
  }

  const { name, vertical, leader_id, manager_id, active, role } = req.body;
  const db = getDB();

  const parts = [];
  const params = [];
  if (name !== undefined) { parts.push('name = ?'); params.push(name); }
  if (vertical !== undefined) { parts.push('vertical = ?'); params.push(vertical); }
  if (leader_id !== undefined) { parts.push('leader_id = ?'); params.push(leader_id); }
  if (manager_id !== undefined) { parts.push('manager_id = ?'); params.push(manager_id); }
  if (active !== undefined && req.user.role === 'admin') { parts.push('active = ?'); params.push(active ? 1 : 0); }
  if (role !== undefined && req.user.role === 'admin') { parts.push('role = ?'); params.push(role); }

  if (!parts.length) return res.status(400).json({ error: 'Nothing to update' });

  params.push(id);
  db.run(`UPDATE users SET ${parts.join(', ')} WHERE id = ?`, params);
  saveDB();
  addAudit(req.user.id, 'user_update', id, null, `Updated user #${id}`);
  res.json({ ok: true });
});

module.exports = router;
