const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'data', 'database.sqlite');

let db;

async function initDB() {
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA journal_mode=WAL');
  db.run('PRAGMA foreign_keys=ON');

  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','manager','leader','member')),
    vertical TEXT,
    leader_id INTEGER REFERENCES users(id),
    manager_id INTEGER REFERENCES users(id),
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS months (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    month TEXT NOT NULL,
    goal_spend REAL DEFAULT 0,
    goal_revenue REAL DEFAULT 0,
    goal_profit REAL DEFAULT 0,
    weeks INTEGER DEFAULT 4,
    weekly TEXT DEFAULT '[]',
    meetings TEXT DEFAULT '[]',
    goal_status TEXT DEFAULT 'draft' CHECK(goal_status IN ('draft','pending_leader','pending_admin','approved','rejected')),
    goal_remark TEXT,
    locked INTEGER DEFAULT 0,
    self_review TEXT,
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, month)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    month TEXT NOT NULL,
    author INTEGER NOT NULL REFERENCES users(id),
    rating INTEGER CHECK(rating BETWEEN 1 AND 5),
    text TEXT,
    is_self INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    month TEXT NOT NULL,
    week_index INTEGER,
    author INTEGER NOT NULL REFERENCES users(id),
    text TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS verticals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    status TEXT DEFAULT 'approved' CHECK(status IN ('approved','pending')),
    requested_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL,
    brand TEXT,
    vertical TEXT,
    discount TEXT,
    valid_from TEXT,
    expiry TEXT,
    assigned_to INTEGER REFERENCES users(id),
    status TEXT DEFAULT 'active' CHECK(status IN ('active','paused','expired','used')),
    note TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT DEFAULT (datetime('now')),
    actor INTEGER NOT NULL,
    action TEXT NOT NULL,
    target_user INTEGER,
    month TEXT,
    detail TEXT
  )`);

  // Seed default verticals
  const vertCount = db.exec("SELECT COUNT(*) as c FROM verticals");
  if (vertCount[0].values[0][0] === 0) {
    const verts = ['CPS', 'iGaming', 'Nutra', 'Coupon', 'Pay Per Call', 'MetAds'];
    const stmt = db.prepare("INSERT OR IGNORE INTO verticals (name, status) VALUES (?, 'approved')");
    verts.forEach(v => { stmt.run([v]); });
    stmt.free();
  }

  // Seed admin account
  const adminCount = db.exec("SELECT COUNT(*) as c FROM users WHERE role='admin'");
  if (adminCount[0].values[0][0] === 0) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.run("INSERT INTO users (username, password_hash, name, role, vertical) VALUES (?, ?, ?, 'admin', 'CPS')",
      ['admin', hash, 'Administrator']);
    console.log('Admin account created: admin / admin123');
  }

  saveDB();
  return db;
}

function saveDB() {
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, buffer);
}

function getDB() {
  return db;
}

function addAudit(actor, action, targetUser, month, detail) {
  db.run(
    "INSERT INTO audit (actor, action, target_user, month, detail) VALUES (?, ?, ?, ?, ?)",
    [actor, action, targetUser || null, month || null, detail || null]
  );
  saveDB();
}

module.exports = { initDB, getDB, saveDB, addAudit };
