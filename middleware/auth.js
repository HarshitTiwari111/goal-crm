const jwt = require('jsonwebtoken');
const { getDB } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'monthlygoals_secret_key_change_in_production';

function authenticate(req, res, next) {
  const token = req.cookies?.token;
  if (!token) return res.status(401).json({ error: 'Not authenticated' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const db = getDB();
    const rows = db.exec("SELECT id, username, name, role, vertical, leader_id, manager_id, active FROM users WHERE id = ?", [payload.id]);
    if (!rows.length || !rows[0].values.length) return res.status(401).json({ error: 'User not found' });

    const row = rows[0].values[0];
    const cols = rows[0].columns;
    req.user = {};
    cols.forEach((c, i) => { req.user[c] = row[i]; });

    if (!req.user.active) return res.status(403).json({ error: 'Account disabled' });
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

function canViewUser(viewer, targetId) {
  if (viewer.role === 'admin') return true;

  const db = getDB();
  const rows = db.exec("SELECT id, role, leader_id, manager_id FROM users WHERE id = ?", [targetId]);
  if (!rows.length || !rows[0].values.length) return false;

  const target = {};
  rows[0].columns.forEach((c, i) => { target[c] = rows[0].values[0][i]; });

  if (viewer.role === 'manager') {
    if (target.id === viewer.id) return true;
    if (target.manager_id === viewer.id) return true;
    if (target.role === 'member') {
      const leaderRows = db.exec("SELECT manager_id FROM users WHERE id = ?", [target.leader_id]);
      if (leaderRows.length && leaderRows[0].values.length && leaderRows[0].values[0][0] === viewer.id) return true;
    }
    return false;
  }

  if (viewer.role === 'leader') {
    if (target.id === viewer.id) return true;
    if (target.leader_id === viewer.id) return true;
    return false;
  }

  if (viewer.role === 'member') {
    return target.id === viewer.id;
  }

  return false;
}

function getSubordinateIds(userId) {
  const db = getDB();
  const userRows = db.exec("SELECT id, role FROM users WHERE id = ?", [userId]);
  if (!userRows.length) return [userId];

  const role = userRows[0].values[0][1];
  const ids = [userId];

  if (role === 'admin') {
    const all = db.exec("SELECT id FROM users");
    if (all.length) return all[0].values.map(r => r[0]);
    return ids;
  }

  if (role === 'manager') {
    const leaders = db.exec("SELECT id FROM users WHERE manager_id = ?", [userId]);
    if (leaders.length) {
      leaders[0].values.forEach(r => {
        ids.push(r[0]);
        const members = db.exec("SELECT id FROM users WHERE leader_id = ?", [r[0]]);
        if (members.length) members[0].values.forEach(m => ids.push(m[0]));
      });
    }
    return ids;
  }

  if (role === 'leader') {
    const members = db.exec("SELECT id FROM users WHERE leader_id = ?", [userId]);
    if (members.length) members[0].values.forEach(r => ids.push(r[0]));
    return ids;
  }

  return ids;
}

module.exports = { authenticate, requireRole, canViewUser, getSubordinateIds, JWT_SECRET };
