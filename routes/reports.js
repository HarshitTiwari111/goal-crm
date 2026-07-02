const express = require('express');
const { getDB } = require('../db');
const { authenticate, getSubordinateIds } = require('../middleware/auth');

const router = express.Router();

function calcMetrics(goal) {
  const weekly = typeof goal.weekly === 'string' ? JSON.parse(goal.weekly || '[]') : (goal.weekly || []);
  const filledWeeks = weekly.filter(w => w && (w.spend || w.revenue || w.profit));
  const totalSpend = filledWeeks.reduce((s, w) => s + (w.spend || 0), 0);
  const totalRevenue = filledWeeks.reduce((s, w) => s + (w.revenue || 0), 0);
  const totalProfit = filledWeeks.reduce((s, w) => s + (w.profit || 0), 0);

  const weeks = goal.weeks || 4;
  const weeklyBudget = (goal.goal_spend || 0) / weeks;
  const spendPacing = goal.goal_spend ? (totalSpend / goal.goal_spend * 100) : 0;
  const revenueAchievement = goal.goal_revenue ? (totalRevenue / goal.goal_revenue * 100) : 0;
  const profitAchievement = goal.goal_profit ? (totalProfit / goal.goal_profit * 100) : 0;
  const roas = totalSpend > 0 ? (totalRevenue / totalSpend) : 0;
  const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue * 100) : 0;

  let forecast = {};
  if (filledWeeks.length > 0) {
    const avgSpend = totalSpend / filledWeeks.length;
    const avgRevenue = totalRevenue / filledWeeks.length;
    const avgProfit = totalProfit / filledWeeks.length;
    forecast = {
      spend: avgSpend * weeks,
      revenue: avgRevenue * weeks,
      profit: avgProfit * weeks
    };
  }

  let status = 'Not started';
  if (goal.goal_status !== 'approved') status = 'No goals';
  else if (filledWeeks.length === 0) status = 'Not started';
  else if (filledWeeks.length >= weeks) {
    status = revenueAchievement >= 90 ? 'Target achieved' : 'Missed';
  } else {
    status = revenueAchievement >= (filledWeeks.length / weeks * 100 * 0.85) ? 'On track' : 'Behind';
  }

  return {
    totalSpend, totalRevenue, totalProfit,
    weeklyBudget, spendPacing, revenueAchievement, profitAchievement,
    roas, profitMargin, forecast, status,
    filledWeeks: filledWeeks.length, totalWeeks: weeks
  };
}

// Overview board
router.get('/overview', authenticate, (req, res) => {
  const { month } = req.query;
  if (!month) return res.status(400).json({ error: 'month required' });

  const db = getDB();
  const ids = getSubordinateIds(req.user.id);
  const placeholders = ids.map(() => '?').join(',');

  const rows = db.exec(
    `SELECT m.*, u.name as user_name, u.vertical as user_vertical, u.role as user_role, u.leader_id
     FROM months m JOIN users u ON m.user_id = u.id
     WHERE m.user_id IN (${placeholders}) AND m.month = ?`,
    [...ids, month]
  );

  if (!rows.length) return res.json([]);

  const data = rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    const metrics = calcMetrics(obj);
    return { ...obj, ...metrics, weekly: undefined };
  });

  res.json(data);
});

// Leaderboard
router.get('/leaderboard', authenticate, (req, res) => {
  const { month } = req.query;
  if (!month) return res.status(400).json({ error: 'month required' });

  const db = getDB();
  const ids = getSubordinateIds(req.user.id);
  const placeholders = ids.map(() => '?').join(',');

  const rows = db.exec(
    `SELECT m.*, u.name as user_name, u.vertical as user_vertical, u.role as user_role
     FROM months m JOIN users u ON m.user_id = u.id
     WHERE m.user_id IN (${placeholders}) AND m.month = ? AND m.goal_status = 'approved'`,
    [...ids, month]
  );

  if (!rows.length) return res.json([]);

  const board = rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    const m = calcMetrics(obj);
    const compositeScore = (m.revenueAchievement + m.profitAchievement + m.spendPacing) / 3;
    return {
      user_id: obj.user_id, user_name: obj.user_name, user_vertical: obj.user_vertical,
      user_role: obj.user_role, compositeScore, revenueAchievement: m.revenueAchievement,
      profitAchievement: m.profitAchievement, spendPacing: m.spendPacing, roas: m.roas,
      totalRevenue: m.totalRevenue, totalProfit: m.totalProfit
    };
  }).sort((a, b) => b.compositeScore - a.compositeScore);

  res.json(board);
});

// Trend data
router.get('/trends/:userId', authenticate, (req, res) => {
  const userId = parseInt(req.params.userId);
  const ids = getSubordinateIds(req.user.id);
  if (!ids.includes(userId)) return res.status(403).json({ error: 'Access denied' });

  const db = getDB();
  const rows = db.exec(
    `SELECT m.*, u.name as user_name FROM months m JOIN users u ON m.user_id = u.id
     WHERE m.user_id = ? ORDER BY m.month`, [userId]
  );

  if (!rows.length) return res.json([]);

  const trends = rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    const m = calcMetrics(obj);
    return { month: obj.month, ...m, goal_spend: obj.goal_spend, goal_revenue: obj.goal_revenue, goal_profit: obj.goal_profit };
  });

  res.json(trends);
});

// Company view (admin only)
router.get('/company', authenticate, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });

  const { month } = req.query;
  if (!month) return res.status(400).json({ error: 'month required' });

  const db = getDB();
  const rows = db.exec(
    `SELECT m.*, u.name as user_name, u.vertical as user_vertical, u.role as user_role
     FROM months m JOIN users u ON m.user_id = u.id WHERE m.month = ?`, [month]
  );

  if (!rows.length) return res.json({ totals: {}, byVertical: [], mom: {} });

  const all = rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    return { ...obj, metrics: calcMetrics(obj) };
  });

  const totals = {
    spend: all.reduce((s, g) => s + g.metrics.totalSpend, 0),
    revenue: all.reduce((s, g) => s + g.metrics.totalRevenue, 0),
    profit: all.reduce((s, g) => s + g.metrics.totalProfit, 0),
    goalSpend: all.reduce((s, g) => s + (g.goal_spend || 0), 0),
    goalRevenue: all.reduce((s, g) => s + (g.goal_revenue || 0), 0),
    goalProfit: all.reduce((s, g) => s + (g.goal_profit || 0), 0)
  };
  totals.roas = totals.spend > 0 ? totals.revenue / totals.spend : 0;
  totals.profitMargin = totals.revenue > 0 ? totals.profit / totals.revenue * 100 : 0;

  const vertMap = {};
  all.forEach(g => {
    const v = g.user_vertical || 'Unknown';
    if (!vertMap[v]) vertMap[v] = { vertical: v, spend: 0, revenue: 0, profit: 0, goalSpend: 0, goalRevenue: 0, goalProfit: 0, count: 0 };
    vertMap[v].spend += g.metrics.totalSpend;
    vertMap[v].revenue += g.metrics.totalRevenue;
    vertMap[v].profit += g.metrics.totalProfit;
    vertMap[v].goalSpend += g.goal_spend || 0;
    vertMap[v].goalRevenue += g.goal_revenue || 0;
    vertMap[v].goalProfit += g.goal_profit || 0;
    vertMap[v].count++;
  });

  // Month-over-month
  const [y, m] = month.split('-').map(Number);
  const prevMonth = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
  const prevRows = db.exec(
    `SELECT m.*, u.vertical as user_vertical FROM months m JOIN users u ON m.user_id = u.id WHERE m.month = ?`, [prevMonth]
  );

  let mom = {};
  if (prevRows.length && prevRows[0].values.length) {
    const prevAll = prevRows[0].values.map(r => {
      const obj = {};
      prevRows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
      return { ...obj, metrics: calcMetrics(obj) };
    });
    const prevTotals = {
      revenue: prevAll.reduce((s, g) => s + g.metrics.totalRevenue, 0),
      profit: prevAll.reduce((s, g) => s + g.metrics.totalProfit, 0)
    };
    mom = {
      revenueGrowth: prevTotals.revenue > 0 ? ((totals.revenue - prevTotals.revenue) / prevTotals.revenue * 100) : 0,
      profitGrowth: prevTotals.profit > 0 ? ((totals.profit - prevTotals.profit) / prevTotals.profit * 100) : 0
    };
  }

  res.json({ totals, byVertical: Object.values(vertMap), mom });
});

// Reason code analysis
router.get('/reasons', authenticate, (req, res) => {
  const { month } = req.query;
  const db = getDB();
  const ids = getSubordinateIds(req.user.id);
  const placeholders = ids.map(() => '?').join(',');

  let sql = `SELECT weekly FROM months WHERE user_id IN (${placeholders})`;
  const params = [...ids];
  if (month) { sql += ' AND month = ?'; params.push(month); }

  const rows = db.exec(sql, params);
  if (!rows.length) return res.json([]);

  const reasons = {};
  rows[0].values.forEach(r => {
    let weekly;
    try { weekly = JSON.parse(r[0] || '[]'); } catch { weekly = []; }
    weekly.forEach(w => {
      if (w && w.reason) {
        reasons[w.reason] = (reasons[w.reason] || 0) + 1;
      }
    });
  });

  const sorted = Object.entries(reasons)
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);

  res.json(sorted);
});

// Appraisal (admin only)
router.get('/appraisal/:userId', authenticate, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Appraisal is admin only' });

  const userId = parseInt(req.params.userId);
  const db = getDB();

  const userRows = db.exec(
    "SELECT id, username, name, role, vertical, leader_id, manager_id, created_at FROM users WHERE id = ?", [userId]
  );
  if (!userRows.length || !userRows[0].values.length) return res.status(404).json({ error: 'User not found' });
  const user = {};
  userRows[0].columns.forEach((c, i) => { user[c] = userRows[0].values[0][i]; });

  const monthRows = db.exec(
    "SELECT * FROM months WHERE user_id = ? ORDER BY month", [userId]
  );
  const months = monthRows.length ? monthRows[0].values.map(r => {
    const obj = {};
    monthRows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    return { ...obj, metrics: calcMetrics(obj) };
  }) : [];

  const reviewRows = db.exec(
    `SELECT r.*, u.name as author_name FROM reviews r JOIN users u ON r.author = u.id
     WHERE r.user_id = ? ORDER BY r.month, r.created_at`, [userId]
  );
  const reviews = reviewRows.length ? reviewRows[0].values.map(r => {
    const obj = {};
    reviewRows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    return obj;
  }) : [];

  const avgRating = reviews.filter(r => r.rating && !r.is_self).reduce((s, r, _, a) => s + r.rating / a.length, 0);
  const totalProfit = months.reduce((s, m) => s + m.metrics.totalProfit, 0);
  const approvedMonths = months.filter(m => m.goal_status === 'approved');
  const hitRate = approvedMonths.length > 0
    ? approvedMonths.filter(m => m.metrics.revenueAchievement >= 90).length / approvedMonths.length * 100
    : 0;

  // Team performance (if leader)
  let teamPerf = null;
  if (user.role === 'leader') {
    const memberRows = db.exec("SELECT id FROM users WHERE leader_id = ?", [userId]);
    if (memberRows.length && memberRows[0].values.length) {
      const memberIds = memberRows[0].values.map(r => r[0]);
      const mp = memberIds.map(() => '?').join(',');
      const teamMonths = db.exec(
        `SELECT * FROM months WHERE user_id IN (${mp})`, memberIds
      );
      if (teamMonths.length) {
        const teamGoals = teamMonths[0].values.map(r => {
          const obj = {};
          teamMonths[0].columns.forEach((c, i) => { obj[c] = r[i]; });
          return calcMetrics(obj);
        });
        teamPerf = {
          avgRevAch: teamGoals.reduce((s, g) => s + g.revenueAchievement, 0) / teamGoals.length,
          totalProfit: teamGoals.reduce((s, g) => s + g.totalProfit, 0),
          members: memberIds.length
        };
      }
    }
  }

  res.json({
    user, months, reviews, avgRating, totalProfit, hitRate, teamPerf
  });
});

// Pending fills
router.get('/pending-fills', authenticate, (req, res) => {
  const { month } = req.query;
  if (!month) return res.status(400).json({ error: 'month required' });

  const db = getDB();
  const ids = getSubordinateIds(req.user.id);
  const placeholders = ids.map(() => '?').join(',');

  const rows = db.exec(
    `SELECT m.user_id, u.name, u.vertical, m.weeks, m.weekly, m.goal_status
     FROM months m JOIN users u ON m.user_id = u.id
     WHERE m.user_id IN (${placeholders}) AND m.month = ? AND m.goal_status = 'approved'`,
    [...ids, month]
  );

  if (!rows.length) return res.json([]);

  const pending = rows[0].values.map(r => {
    const obj = {};
    rows[0].columns.forEach((c, i) => { obj[c] = r[i]; });
    let weekly;
    try { weekly = JSON.parse(obj.weekly || '[]'); } catch { weekly = []; }
    const filled = weekly.filter(w => w && (w.spend || w.revenue || w.profit)).length;
    return { ...obj, filledWeeks: filled, totalWeeks: obj.weeks, weekly: undefined };
  }).filter(p => p.filledWeeks < p.totalWeeks);

  res.json(pending);
});

module.exports = router;
