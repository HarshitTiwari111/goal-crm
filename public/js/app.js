/* Monthly Goals CRM - Frontend App */
const API = '';
let currentUser = null;
let currentMonth = new Date().toISOString().slice(0, 7);
let allUsers = [];
let verticals = [];
let charts = {};

// ---- Utility ----
async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin'
  });
  if (res.status === 401 && !path.includes('/auth/')) {
    logout();
    throw new Error('Session expired');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function $(sel) { return document.querySelector(sel); }
function $$(sel) { return document.querySelectorAll(sel); }

function toast(msg, type = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast ' + type;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3000);
}

function fmt(n) { return n != null ? Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'; }
function fmtCur(n) { return n != null ? '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'; }
function fmtPct(n) { return n != null ? Number(n).toFixed(1) + '%' : '—'; }

function statusClass(s) {
  const map = {
    'Target achieved': 'achieved', 'On track': 'on-track', 'Behind': 'behind',
    'Missed': 'missed', 'Not started': 'not-started', 'No goals': 'draft',
    'approved': 'approved', 'pending_admin': 'pending_admin',
    'pending_leader': 'pending_leader', 'rejected': 'rejected', 'draft': 'draft'
  };
  return map[s] || 'draft';
}

function calcMetrics(goal) {
  const weekly = goal.weekly || [];
  const filled = weekly.filter(w => w && (w.spend || w.revenue || w.profit));
  const tSpend = filled.reduce((s, w) => s + (w.spend || 0), 0);
  const tRev = filled.reduce((s, w) => s + (w.revenue || 0), 0);
  const tProfit = filled.reduce((s, w) => s + (w.profit || 0), 0);
  const weeks = goal.weeks || 4;
  const spendPacing = goal.goal_spend ? (tSpend / goal.goal_spend * 100) : 0;
  const revAch = goal.goal_revenue ? (tRev / goal.goal_revenue * 100) : 0;
  const profitAch = goal.goal_profit ? (tProfit / goal.goal_profit * 100) : 0;
  const roas = tSpend > 0 ? (tRev / tSpend) : 0;
  const profitMargin = tRev > 0 ? (tProfit / tRev * 100) : 0;
  let forecast = null;
  if (filled.length > 0) {
    forecast = { spend: (tSpend / filled.length) * weeks, revenue: (tRev / filled.length) * weeks, profit: (tProfit / filled.length) * weeks };
  }
  let status = 'Not started';
  if (goal.goal_status !== 'approved') status = 'No goals';
  else if (filled.length === 0) status = 'Not started';
  else if (filled.length >= weeks) status = revAch >= 90 ? 'Target achieved' : 'Missed';
  else status = revAch >= (filled.length / weeks * 100 * 0.85) ? 'On track' : 'Behind';
  return { tSpend, tRev, tProfit, spendPacing, revAch, profitAch, roas, profitMargin, forecast, status, filled: filled.length, weeks };
}

function showModal(title, bodyHtml) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml;
  $('#modal-overlay').classList.remove('hidden');
}

function closeModal() { $('#modal-overlay').classList.add('hidden'); }

const REASONS = ['Creative fatigue', 'Budget delay', 'Account ban', 'Landing page issue', 'Offer paused', 'Compliance/Policy', 'Tracking issue', 'Low bids', 'Other'];

// ---- Auth ----
async function checkAuth() {
  try {
    currentUser = await api('/api/auth/me');
    showApp();
  } catch { showLogin(); }
}

function showLogin() {
  $('#login-screen').classList.add('active');
  $('#main-screen').classList.remove('active');
}

async function showApp() {
  $('#login-screen').classList.remove('active');
  $('#main-screen').classList.add('active');
  $('#user-name').textContent = currentUser.name;
  $('#user-role').textContent = currentUser.role;
  $('#user-role').className = 'badge badge-' + currentUser.role;
  $('#user-badge').textContent = currentUser.role;
  $('#user-badge').className = 'badge badge-' + currentUser.role;
  $('#current-month').value = currentMonth;

  // Hide nav items based on role
  $$('.admin-only').forEach(el => el.classList.toggle('hidden', currentUser.role !== 'admin'));
  $$('.no-member').forEach(el => el.classList.toggle('hidden', currentUser.role === 'member'));

  try { allUsers = await api('/api/users'); } catch { allUsers = []; }
  try { verticals = await api('/api/verticals'); } catch { verticals = []; }

  navigate('dashboard');
}

async function login(e) {
  e.preventDefault();
  try {
    currentUser = await api('/api/auth/login', { method: 'POST', body: { username: $('#login-username').value, password: $('#login-password').value } });
    $('#login-error').textContent = '';
    showApp();
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
}

async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
  currentUser = null;
  showLogin();
}

// ---- Navigation ----
function navigate(page) {
  $$('#nav-menu li').forEach(li => li.classList.toggle('active', li.dataset.page === page));
  const render = pages[page];
  if (render) render();
}

// ---- Pages ----
const pages = {};

// Dashboard
pages.dashboard = async function() {
  const pc = $('#page-content');
  pc.innerHTML = '<h2>Dashboard</h2><div id="dash-content"><p>Loading...</p></div>';

  try {
    const goals = await api(`/api/goals?month=${currentMonth}&user_id=${currentUser.id}`);
    const goal = goals[0];
    let html = '';

    if (!goal) {
      html = `<div class="card"><p>No goals set for ${currentMonth}.</p>
        <button class="btn btn-primary" onclick="navigate('goals')">Set Goals</button></div>`;
    } else {
      const m = calcMetrics(goal);
      html = `
        <div class="stat-grid-4">
          <div class="card stat-card"><div class="stat-value">${fmtCur(m.tSpend)}</div><div class="stat-label">Total Spend</div></div>
          <div class="card stat-card"><div class="stat-value">${fmtCur(m.tRev)}</div><div class="stat-label">Total Revenue</div></div>
          <div class="card stat-card"><div class="stat-value">${fmtCur(m.tProfit)}</div><div class="stat-label">Total Profit</div></div>
          <div class="card stat-card"><div class="stat-value">${m.roas.toFixed(2)}x</div><div class="stat-label">ROAS</div></div>
          <div class="card stat-card"><div class="stat-value">${fmtPct(m.spendPacing)}</div><div class="stat-label">Spend Pacing</div></div>
          <div class="card stat-card"><div class="stat-value">${fmtPct(m.revAch)}</div><div class="stat-label">Revenue Achievement</div></div>
          <div class="card stat-card"><div class="stat-value">${fmtPct(m.profitAch)}</div><div class="stat-label">Profit Achievement</div></div>
          <div class="card stat-card"><div class="stat-value"><span class="status status-${statusClass(m.status)}">${m.status}</span></div><div class="stat-label">Status</div></div>
        </div>
        <div class="card">
          <h3>Goal: ${fmtCur(goal.goal_spend)} spend → ${fmtCur(goal.goal_revenue)} rev → ${fmtCur(goal.goal_profit)} profit (${goal.weeks} weeks)</h3>
          <p>Status: <span class="status status-${statusClass(goal.goal_status)}">${goal.goal_status}</span></p>
          ${goal.goal_remark ? `<p class="error-msg">Remark: ${goal.goal_remark}</p>` : ''}
          ${m.forecast ? `<p>Forecast: Rev ${fmtCur(m.forecast.revenue)} | Profit ${fmtCur(m.forecast.profit)}</p>` : ''}
        </div>
        <div class="card"><div class="chart-container"><canvas id="dash-chart"></canvas></div></div>`;
    }
    $('#dash-content').innerHTML = html;

    if (goal && goal.weekly && goal.weekly.length > 0) {
      const weekly = goal.weekly || [];
      const labels = weekly.map((_, i) => `Week ${i + 1}`);
      if (charts.dash) charts.dash.destroy();
      charts.dash = new Chart($('#dash-chart'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'Spend', data: weekly.map(w => w?.spend || 0), backgroundColor: '#818cf8' },
            { label: 'Revenue', data: weekly.map(w => w?.revenue || 0), backgroundColor: '#34d399' },
            { label: 'Profit', data: weekly.map(w => w?.profit || 0), backgroundColor: '#fbbf24' }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false }
      });
    }
  } catch (err) {
    $('#dash-content').innerHTML = `<div class="card error-msg">${err.message}</div>`;
  }
};

// Overview Board
pages.overview = async function() {
  const pc = $('#page-content');
  pc.innerHTML = `<div class="card-header"><h2>Overview Board</h2></div>
    <div class="filter-bar">
      <select id="ov-vertical"><option value="">All Verticals</option></select>
    </div>
    <div id="ov-cards" class="card-grid"><p>Loading...</p></div>`;

  verticals.forEach(v => {
    if (v.status === 'approved') $('#ov-vertical').innerHTML += `<option value="${v.name}">${v.name}</option>`;
  });
  $('#ov-vertical').onchange = () => renderOverview();

  async function renderOverview() {
    try {
      const data = await api(`/api/reports/overview?month=${currentMonth}`);
      const filter = $('#ov-vertical').value;
      const filtered = filter ? data.filter(d => d.user_vertical === filter) : data;

      if (!filtered.length) { $('#ov-cards').innerHTML = '<p>No data for this month.</p>'; return; }

      // Group by leader/team
      const teams = {};
      filtered.forEach(d => {
        const key = d.user_role === 'member' ? (d.leader_id || d.user_id) : d.user_id;
        if (!teams[key]) teams[key] = { leader: null, members: [] };
        if (d.user_role !== 'member') teams[key].leader = d;
        else teams[key].members.push(d);
      });

      let html = '';
      Object.values(teams).forEach(team => {
        const items = team.leader ? [team.leader, ...team.members] : team.members;
        items.forEach(d => {
          const pct = d.revenueAchievement || 0;
          const color = pct >= 90 ? 'var(--success)' : pct >= 50 ? 'var(--warning)' : 'var(--danger)';
          html += `
            <div class="card overview-card" onclick="viewGoalDetail(${d.user_id}, '${d.month}')">
              <div class="card-top">
                <div><h4>${d.user_name}</h4><span class="badge badge-${d.user_role}">${d.user_role}</span></div>
                <span class="status status-${statusClass(d.status)}">${d.status}</span>
              </div>
              <div class="metric">Rev: <strong>${fmtPct(d.revenueAchievement)}</strong> | Spend: ${fmtCur(d.totalSpend)} | Weeks: ${d.filledWeeks}/${d.totalWeeks}</div>
              <div class="progress-bar"><div class="progress-fill" style="width:${Math.min(pct, 100)}%;background:${color}"></div></div>
            </div>`;
        });
      });
      $('#ov-cards').innerHTML = html;
    } catch (err) {
      $('#ov-cards').innerHTML = `<p class="error-msg">${err.message}</p>`;
    }
  }
  renderOverview();
};

window.viewGoalDetail = async function(userId, month) {
  try {
    const goal = await api(`/api/goals/${userId}/${month}`);
    const m = calcMetrics(goal);
    const weekly = goal.weekly || [];
    let weekRows = weekly.map((w, i) => `<tr><td>Week ${i + 1}</td><td>${fmtCur(w.spend)}</td><td>${fmtCur(w.revenue)}</td><td>${fmtCur(w.profit)}</td><td>${w.reason || '—'}</td><td>${w.note || '—'}</td></tr>`).join('');

    showModal(`${goal.user_name} — ${month}`, `
      <div class="card-grid">
        <div class="stat-card"><div class="stat-value">${fmtCur(m.tSpend)}</div><div class="stat-label">Spend (${fmtPct(m.spendPacing)})</div></div>
        <div class="stat-card"><div class="stat-value">${fmtCur(m.tRev)}</div><div class="stat-label">Revenue (${fmtPct(m.revAch)})</div></div>
        <div class="stat-card"><div class="stat-value">${fmtCur(m.tProfit)}</div><div class="stat-label">Profit (${fmtPct(m.profitAch)})</div></div>
        <div class="stat-card"><div class="stat-value">${m.roas.toFixed(2)}x</div><div class="stat-label">ROAS</div></div>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Week</th><th>Spend</th><th>Revenue</th><th>Profit</th><th>Reason</th><th>Note</th></tr></thead><tbody>${weekRows || '<tr><td colspan="6">No weekly data</td></tr>'}</tbody></table></div>
    `);
  } catch (err) { toast(err.message, 'error'); }
};

// Goals
pages.goals = async function() {
  const pc = $('#page-content');
  const isLeaderPlus = ['admin', 'manager', 'leader'].includes(currentUser.role);

  pc.innerHTML = `
    <div class="card-header"><h2>Monthly Goals</h2>
      <div class="btn-group">
        <button class="btn btn-primary" onclick="showGoalForm()">Set My Goal</button>
        ${isLeaderPlus ? '<button class="btn btn-success" onclick="showDistributeForm()">Distribute Targets</button>' : ''}
      </div>
    </div>
    <div id="goals-list"><p>Loading...</p></div>
    <div id="pending-approvals"></div>`;

  try {
    const goals = await api(`/api/goals?month=${currentMonth}`);
    let html = '<div class="table-wrap"><table><thead><tr><th>Name</th><th>Vertical</th><th>Spend Goal</th><th>Revenue Goal</th><th>Profit Goal</th><th>Weeks</th><th>Status</th><th>Actions</th></tr></thead><tbody>';

    goals.forEach(g => {
      const canApprove = (currentUser.role === 'leader' && g.goal_status === 'pending_leader') || (currentUser.role === 'admin' && ['pending_leader', 'pending_admin'].includes(g.goal_status));
      html += `<tr>
        <td>${g.user_name}</td><td>${g.user_vertical || '—'}</td>
        <td>${fmtCur(g.goal_spend)}</td><td>${fmtCur(g.goal_revenue)}</td><td>${fmtCur(g.goal_profit)}</td>
        <td>${g.weeks}</td>
        <td><span class="status status-${statusClass(g.goal_status)}">${g.goal_status}</span></td>
        <td>
          ${canApprove ? `<button class="btn btn-sm btn-success" onclick="approveGoal(${g.user_id},'${g.month}')">Approve</button>
          <button class="btn btn-sm btn-danger" onclick="rejectGoal(${g.user_id},'${g.month}')">Reject</button>` : ''}
          ${g.goal_status === 'rejected' && g.user_id === currentUser.id ? `<button class="btn btn-sm btn-primary" onclick="showGoalForm(${g.user_id})">Resubmit</button>` : ''}
        </td></tr>`;
    });
    html += '</tbody></table></div>';
    if (!goals.length) html = '<div class="card"><p>No goals for this month.</p></div>';
    $('#goals-list').innerHTML = html;

    // Lock month (admin)
    if (currentUser.role === 'admin') {
      const hasApproved = goals.some(g => g.goal_status === 'approved');
      $('#pending-approvals').innerHTML = hasApproved ?
        `<div class="card" style="margin-top:1rem"><button class="btn btn-warning" onclick="lockMonth()">🔒 Lock Month (${currentMonth})</button></div>` : '';
    }
  } catch (err) { $('#goals-list').innerHTML = `<p class="error-msg">${err.message}</p>`; }
};

window.showGoalForm = function(userId) {
  const uid = userId || currentUser.id;
  showModal('Set Monthly Goal', `
    <form id="goal-form">
      <div class="form-row">
        <div class="form-group"><label>Spend Goal ($)</label><input type="number" id="gf-spend" step="0.01" required></div>
        <div class="form-group"><label>Revenue Goal ($)</label><input type="number" id="gf-revenue" step="0.01" required></div>
        <div class="form-group"><label>Profit Goal ($)</label><input type="number" id="gf-profit" step="0.01" required></div>
      </div>
      <div class="form-group"><label>Number of Weeks</label><input type="number" id="gf-weeks" value="4" min="1" max="6"></div>
      <button type="submit" class="btn btn-primary btn-full">Submit Goal</button>
    </form>
  `);
  $('#goal-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/goals', { method: 'POST', body: {
        user_id: uid, month: currentMonth,
        goal_spend: parseFloat($('#gf-spend').value),
        goal_revenue: parseFloat($('#gf-revenue').value),
        goal_profit: parseFloat($('#gf-profit').value),
        weeks: parseInt($('#gf-weeks').value)
      }});
      closeModal(); toast('Goal submitted!', 'success'); pages.goals();
    } catch (err) { toast(err.message, 'error'); }
  };
};

window.showDistributeForm = function() {
  const members = allUsers.filter(u => {
    if (currentUser.role === 'leader') return u.leader_id === currentUser.id;
    if (currentUser.role === 'admin') return u.role === 'member' || u.role === 'leader';
    return false;
  });

  let rows = members.map(m => `
    <tr>
      <td>${m.name} <span class="badge badge-${m.role}">${m.role}</span></td>
      <td><input type="number" class="dist-spend" data-uid="${m.id}" step="0.01" style="width:100px"></td>
      <td><input type="number" class="dist-rev" data-uid="${m.id}" step="0.01" style="width:100px"></td>
      <td><input type="number" class="dist-profit" data-uid="${m.id}" step="0.01" style="width:100px"></td>
      <td><input type="number" class="dist-weeks" data-uid="${m.id}" value="4" min="1" max="6" style="width:60px"></td>
    </tr>
  `).join('');

  showModal('Distribute Targets', `
    <p>Set targets for team members for <strong>${currentMonth}</strong></p>
    <div class="table-wrap"><table><thead><tr><th>Member</th><th>Spend</th><th>Revenue</th><th>Profit</th><th>Weeks</th></tr></thead><tbody>${rows}</tbody></table></div>
    <button class="btn btn-primary btn-full" style="margin-top:1rem" onclick="submitDistribute()">Distribute</button>
  `);
};

window.submitDistribute = async function() {
  const targets = [];
  $$('.dist-spend').forEach(el => {
    const uid = parseInt(el.dataset.uid);
    const spend = parseFloat(el.value) || 0;
    const rev = parseFloat($(`.dist-rev[data-uid="${uid}"]`).value) || 0;
    const profit = parseFloat($(`.dist-profit[data-uid="${uid}"]`).value) || 0;
    const weeks = parseInt($(`.dist-weeks[data-uid="${uid}"]`).value) || 4;
    if (spend || rev || profit) targets.push({ user_id: uid, goal_spend: spend, goal_revenue: rev, goal_profit: profit, weeks });
  });
  if (!targets.length) { toast('Enter at least one target', 'error'); return; }
  try {
    await api('/api/goals/distribute', { method: 'POST', body: { month: currentMonth, targets } });
    closeModal(); toast('Targets distributed!', 'success'); pages.goals();
  } catch (err) { toast(err.message, 'error'); }
};

window.approveGoal = async function(userId, month) {
  try {
    await api(`/api/goals/${userId}/${month}/approve`, { method: 'POST' });
    toast('Goal approved!', 'success'); pages.goals();
  } catch (err) { toast(err.message, 'error'); }
};

window.rejectGoal = async function(userId, month) {
  const remark = prompt('Rejection reason:');
  if (remark === null) return;
  try {
    await api(`/api/goals/${userId}/${month}/reject`, { method: 'POST', body: { remark } });
    toast('Goal rejected', 'success'); pages.goals();
  } catch (err) { toast(err.message, 'error'); }
};

window.lockMonth = async function() {
  if (!confirm(`Lock all goals for ${currentMonth}? Numbers can no longer be edited.`)) return;
  try {
    await api('/api/goals/lock-month', { method: 'POST', body: { month: currentMonth } });
    toast('Month locked!', 'success'); pages.goals();
  } catch (err) { toast(err.message, 'error'); }
};

// Weekly Actuals
pages.weekly = async function() {
  const pc = $('#page-content');
  let userSelect = '';
  if (currentUser.role !== 'member') {
    userSelect = `<select id="wa-user">${allUsers.map(u => `<option value="${u.id}" ${u.id === currentUser.id ? 'selected' : ''}>${u.name} (${u.role})</option>`).join('')}</select>`;
  }

  pc.innerHTML = `
    <div class="card-header"><h2>Weekly Actuals</h2>
      <div class="filter-bar">${userSelect}</div>
    </div>
    <div id="weekly-content"><p>Loading...</p></div>`;

  if ($('#wa-user')) $('#wa-user').onchange = () => loadWeekly();
  loadWeekly();

  async function loadWeekly() {
    const uid = $('#wa-user') ? parseInt($('#wa-user').value) : currentUser.id;
    try {
      const goals = await api(`/api/goals/${uid}/${currentMonth}`);
      const goal = goals;
      const weekly = goal.weekly || [];
      const weeks = goal.weeks || 4;
      const canEdit = (uid === currentUser.id) || currentUser.role === 'admin' || (currentUser.role === 'leader' && allUsers.find(u => u.id === uid)?.leader_id === currentUser.id);

      let html = '<div class="week-grid">';
      for (let i = 0; i < weeks; i++) {
        const w = weekly[i] || { spend: 0, revenue: 0, profit: 0, reason: '', note: '' };
        const reasonOpts = REASONS.map(r => `<option value="${r}" ${w.reason === r ? 'selected' : ''}>${r}</option>`).join('');
        html += `
          <div class="week-card card">
            <h4>Week ${i + 1}</h4>
            <div class="form-row">
              <div class="form-group"><label>Spend</label><input type="number" class="wk-spend" data-week="${i}" value="${w.spend}" step="0.01" ${canEdit && !goal.locked ? '' : 'disabled'}></div>
              <div class="form-group"><label>Revenue</label><input type="number" class="wk-rev" data-week="${i}" value="${w.revenue}" step="0.01" ${canEdit && !goal.locked ? '' : 'disabled'}></div>
              <div class="form-group"><label>Profit</label><input type="number" class="wk-profit" data-week="${i}" value="${w.profit}" step="0.01" ${canEdit && !goal.locked ? '' : 'disabled'}></div>
            </div>
            <div class="form-group"><label>Reason Code</label><select class="wk-reason" data-week="${i}" ${canEdit && !goal.locked ? '' : 'disabled'}><option value="">—</option>${reasonOpts}</select></div>
            <div class="form-group"><label>Note</label><textarea class="wk-note" data-week="${i}" ${canEdit && !goal.locked ? '' : 'disabled'}>${w.note || ''}</textarea></div>
            ${canEdit && !goal.locked ? `<button class="btn btn-primary btn-sm" onclick="saveWeek(${uid}, ${i})">Save Week ${i + 1}</button>` : ''}
          </div>`;
      }
      html += '</div>';

      if (goal.locked) html = `<div class="card" style="margin-bottom:1rem"><p>⚠️ This month is <strong>locked</strong>.</p></div>` + html;
      if (goal.goal_status !== 'approved') html = `<div class="card"><p>Goals must be approved before entering actuals. Current status: <span class="status status-${statusClass(goal.goal_status)}">${goal.goal_status}</span></p></div>`;

      $('#weekly-content').innerHTML = html;
    } catch (err) {
      $('#weekly-content').innerHTML = `<div class="card"><p>No goals found for this month. <button class="btn btn-primary btn-sm" onclick="navigate('goals')">Set Goals</button></p></div>`;
    }
  }
};

window.saveWeek = async function(userId, weekIndex) {
  try {
    await api(`/api/weekly/${userId}/${currentMonth}`, { method: 'POST', body: {
      weekIndex,
      spend: parseFloat($(`.wk-spend[data-week="${weekIndex}"]`).value) || 0,
      revenue: parseFloat($(`.wk-rev[data-week="${weekIndex}"]`).value) || 0,
      profit: parseFloat($(`.wk-profit[data-week="${weekIndex}"]`).value) || 0,
      reason: $(`.wk-reason[data-week="${weekIndex}"]`).value,
      note: $(`.wk-note[data-week="${weekIndex}"]`).value
    }});
    toast('Week saved!', 'success');
  } catch (err) { toast(err.message, 'error'); }
};

// Leaderboard
pages.leaderboard = async function() {
  const pc = $('#page-content');
  pc.innerHTML = '<h2>Leaderboard</h2><div id="lb-content"><p>Loading...</p></div>';
  try {
    const board = await api(`/api/reports/leaderboard?month=${currentMonth}`);
    if (!board.length) { $('#lb-content').innerHTML = '<div class="card"><p>No data for this month.</p></div>'; return; }
    let html = '<div class="table-wrap"><table><thead><tr><th>#</th><th>Name</th><th>Vertical</th><th>Score</th><th>Rev %</th><th>Profit %</th><th>Spend %</th><th>ROAS</th><th>Revenue</th><th>Profit</th></tr></thead><tbody>';
    board.forEach((b, i) => {
      html += `<tr><td><strong>${i + 1}</strong></td><td>${b.user_name} <span class="badge badge-${b.user_role}">${b.user_role}</span></td>
        <td>${b.user_vertical || '—'}</td><td><strong>${b.compositeScore.toFixed(1)}</strong></td>
        <td>${fmtPct(b.revenueAchievement)}</td><td>${fmtPct(b.profitAchievement)}</td>
        <td>${fmtPct(b.spendPacing)}</td><td>${b.roas.toFixed(2)}x</td>
        <td>${fmtCur(b.totalRevenue)}</td><td>${fmtCur(b.totalProfit)}</td></tr>`;
    });
    html += '</tbody></table></div>';
    $('#lb-content').innerHTML = html;
  } catch (err) { $('#lb-content').innerHTML = `<p class="error-msg">${err.message}</p>`; }
};

// Reports
pages.reports = async function() {
  const pc = $('#page-content');
  let userSelect = '';
  if (currentUser.role !== 'member') {
    userSelect = `<select id="rpt-user">${allUsers.map(u => `<option value="${u.id}" ${u.id === currentUser.id ? 'selected' : ''}>${u.name}</option>`).join('')}</select>`;
  }

  pc.innerHTML = `
    <div class="card-header"><h2>Reports</h2><div class="filter-bar">${userSelect}</div></div>
    <div class="tabs">
      <div class="tab active" data-tab="trends">Trends</div>
      <div class="tab" data-tab="reasons">Reason Analysis</div>
      <div class="tab" data-tab="vertical">Vertical Roll-up</div>
    </div>
    <div id="rpt-content"></div>`;

  $$('.tab').forEach(t => t.onclick = () => {
    $$('.tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    loadReport(t.dataset.tab);
  });
  if ($('#rpt-user')) $('#rpt-user').onchange = () => loadReport(document.querySelector('.tab.active').dataset.tab);
  loadReport('trends');

  async function loadReport(type) {
    const uid = $('#rpt-user') ? parseInt($('#rpt-user').value) : currentUser.id;
    if (type === 'trends') {
      try {
        const trends = await api(`/api/reports/trends/${uid}`);
        if (!trends.length) { $('#rpt-content').innerHTML = '<div class="card"><p>No data.</p></div>'; return; }
        $('#rpt-content').innerHTML = '<div class="card"><div class="chart-container"><canvas id="trend-chart"></canvas></div></div>';
        if (charts.trend) charts.trend.destroy();
        charts.trend = new Chart($('#trend-chart'), {
          type: 'line',
          data: {
            labels: trends.map(t => t.month),
            datasets: [
              { label: 'Revenue', data: trends.map(t => t.totalRevenue), borderColor: '#34d399', fill: false, tension: 0.3 },
              { label: 'Spend', data: trends.map(t => t.totalSpend), borderColor: '#818cf8', fill: false, tension: 0.3 },
              { label: 'Profit', data: trends.map(t => t.totalProfit), borderColor: '#fbbf24', fill: false, tension: 0.3 }
            ]
          },
          options: { responsive: true, maintainAspectRatio: false }
        });
      } catch (err) { $('#rpt-content').innerHTML = `<p class="error-msg">${err.message}</p>`; }
    } else if (type === 'reasons') {
      try {
        const reasons = await api(`/api/reports/reasons?month=${currentMonth}`);
        if (!reasons.length) { $('#rpt-content').innerHTML = '<div class="card"><p>No reason codes logged.</p></div>'; return; }
        let html = '<div class="card"><div class="table-wrap"><table><thead><tr><th>Reason</th><th>Count</th></tr></thead><tbody>';
        reasons.forEach(r => { html += `<tr><td>${r.reason}</td><td>${r.count}</td></tr>`; });
        html += '</tbody></table></div></div>';
        html += '<div class="card"><div class="chart-container"><canvas id="reason-chart"></canvas></div></div>';
        $('#rpt-content').innerHTML = html;
        if (charts.reason) charts.reason.destroy();
        charts.reason = new Chart($('#reason-chart'), {
          type: 'doughnut',
          data: { labels: reasons.map(r => r.reason), datasets: [{ data: reasons.map(r => r.count), backgroundColor: ['#818cf8','#34d399','#fbbf24','#f87171','#a78bfa','#fb923c','#38bdf8','#e879f9','#94a3b8'] }] },
          options: { responsive: true, maintainAspectRatio: false }
        });
      } catch (err) { $('#rpt-content').innerHTML = `<p class="error-msg">${err.message}</p>`; }
    } else if (type === 'vertical') {
      try {
        const data = await api(`/api/reports/overview?month=${currentMonth}`);
        const vertMap = {};
        data.forEach(d => {
          const v = d.user_vertical || 'Unknown';
          if (!vertMap[v]) vertMap[v] = { spend: 0, revenue: 0, profit: 0, count: 0 };
          vertMap[v].spend += d.totalSpend || 0;
          vertMap[v].revenue += d.totalRevenue || 0;
          vertMap[v].profit += d.totalProfit || 0;
          vertMap[v].count++;
        });
        let html = '<div class="card"><div class="table-wrap"><table><thead><tr><th>Vertical</th><th>Members</th><th>Spend</th><th>Revenue</th><th>Profit</th><th>ROAS</th></tr></thead><tbody>';
        Object.entries(vertMap).forEach(([v, d]) => {
          html += `<tr><td>${v}</td><td>${d.count}</td><td>${fmtCur(d.spend)}</td><td>${fmtCur(d.revenue)}</td><td>${fmtCur(d.profit)}</td><td>${d.spend > 0 ? (d.revenue / d.spend).toFixed(2) + 'x' : '—'}</td></tr>`;
        });
        html += '</tbody></table></div></div>';
        $('#rpt-content').innerHTML = html;
      } catch (err) { $('#rpt-content').innerHTML = `<p class="error-msg">${err.message}</p>`; }
    }
  }
};

// Feedback
pages.feedback = async function() {
  const pc = $('#page-content');
  let userSelect = '';
  if (currentUser.role !== 'member') {
    userSelect = `<select id="fb-user">${allUsers.map(u => `<option value="${u.id}" ${u.id === currentUser.id ? 'selected' : ''}>${u.name}</option>`).join('')}</select>`;
  }

  pc.innerHTML = `
    <div class="card-header"><h2>Feedback & Reviews</h2><div class="filter-bar">${userSelect}</div></div>
    <div class="tabs">
      <div class="tab active" data-tab="comments">Comments</div>
      <div class="tab" data-tab="reviews">Reviews & Ratings</div>
      <div class="tab" data-tab="self">Self Review</div>
    </div>
    <div id="fb-content"></div>`;

  $$('.tab').forEach(t => t.onclick = () => {
    $$('.tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    loadFeedback(t.dataset.tab);
  });
  if ($('#fb-user')) $('#fb-user').onchange = () => loadFeedback(document.querySelector('.tab.active').dataset.tab);
  loadFeedback('comments');

  async function loadFeedback(tab) {
    const uid = $('#fb-user') ? parseInt($('#fb-user').value) : currentUser.id;
    if (tab === 'comments') {
      try {
        const comments = await api(`/api/comments/${uid}/${currentMonth}`);
        let html = '<div class="card"><div class="comment-thread">';
        if (!comments.length) html += '<p>No comments yet.</p>';
        comments.forEach(c => {
          html += `<div class="comment-item"><div class="comment-meta">${c.author_name} ${c.week_index != null ? `(Week ${c.week_index + 1})` : ''} — ${new Date(c.created_at).toLocaleString()}</div><div class="comment-text">${c.text}</div></div>`;
        });
        html += '</div></div>';
        html += `<div class="card"><form id="comment-form">
          <div class="form-row">
            <div class="form-group"><label>Week (optional)</label><select id="cf-week"><option value="">General</option>${[1,2,3,4,5,6].map(w => `<option value="${w-1}">Week ${w}</option>`).join('')}</select></div>
          </div>
          <div class="form-group"><label>Comment</label><textarea id="cf-text" required></textarea></div>
          <button type="submit" class="btn btn-primary">Add Comment</button></form></div>`;
        $('#fb-content').innerHTML = html;
        $('#comment-form').onsubmit = async (e) => {
          e.preventDefault();
          try {
            await api('/api/comments', { method: 'POST', body: { user_id: uid, month: currentMonth, week_index: $('#cf-week').value !== '' ? parseInt($('#cf-week').value) : null, text: $('#cf-text').value } });
            toast('Comment added!', 'success'); loadFeedback('comments');
          } catch (err) { toast(err.message, 'error'); }
        };
      } catch (err) { $('#fb-content').innerHTML = `<p class="error-msg">${err.message}</p>`; }
    } else if (tab === 'reviews') {
      try {
        const reviews = await api(`/api/reviews/${uid}?month=${currentMonth}`);
        let html = '<div class="card">';
        if (!reviews.length) html += '<p>No reviews yet.</p>';
        reviews.forEach(r => {
          html += `<div class="comment-item"><div class="comment-meta">${r.author_name} ${r.is_self ? '(Self)' : ''} — Rating: ${'★'.repeat(r.rating || 0)}${'☆'.repeat(5 - (r.rating || 0))} — ${new Date(r.created_at).toLocaleString()}</div><div class="comment-text">${r.text || ''}</div></div>`;
        });
        html += '</div>';

        if (currentUser.role !== 'member' && uid !== currentUser.id) {
          html += `<div class="card"><h4>Write Review</h4><form id="review-form">
            <div class="form-group"><label>Rating (1-5)</label><select id="rv-rating">${[1,2,3,4,5].map(r => `<option value="${r}">${r} ${'★'.repeat(r)}</option>`).join('')}</select></div>
            <div class="form-group"><label>Feedback</label><textarea id="rv-text"></textarea></div>
            <button type="submit" class="btn btn-primary">Submit Review</button></form></div>`;
        }
        $('#fb-content').innerHTML = html;
        if ($('#review-form')) {
          $('#review-form').onsubmit = async (e) => {
            e.preventDefault();
            try {
              await api('/api/reviews', { method: 'POST', body: { user_id: uid, month: currentMonth, rating: parseInt($('#rv-rating').value), text: $('#rv-text').value } });
              toast('Review submitted!', 'success'); loadFeedback('reviews');
            } catch (err) { toast(err.message, 'error'); }
          };
        }
      } catch (err) { $('#fb-content').innerHTML = `<p class="error-msg">${err.message}</p>`; }
    } else if (tab === 'self') {
      if (uid !== currentUser.id) { $('#fb-content').innerHTML = '<div class="card"><p>You can only view/write your own self-review.</p></div>'; return; }
      try {
        const goals = await api(`/api/goals/${currentUser.id}/${currentMonth}`);
        $('#fb-content').innerHTML = `<div class="card"><form id="self-review-form">
          <div class="form-group"><label>Self Review for ${currentMonth}</label><textarea id="sr-text" rows="6">${goals.self_review || ''}</textarea></div>
          <button type="submit" class="btn btn-primary">Save Self Review</button></form></div>`;
        $('#self-review-form').onsubmit = async (e) => {
          e.preventDefault();
          try {
            await api(`/api/weekly/${currentUser.id}/${currentMonth}/self-review`, { method: 'POST', body: { text: $('#sr-text').value } });
            toast('Self review saved!', 'success');
          } catch (err) { toast(err.message, 'error'); }
        };
      } catch {
        $('#fb-content').innerHTML = '<div class="card"><p>Set goals for this month first.</p></div>';
      }
    }
  }
};

// Appraisal (admin only)
pages.appraisal = async function() {
  const pc = $('#page-content');
  pc.innerHTML = `<div class="card-header"><h2>Appraisal</h2>
    <div class="filter-bar"><select id="ap-user">${allUsers.map(u => `<option value="${u.id}">${u.name} (${u.role})</option>`).join('')}</select>
    <button class="btn btn-primary" onclick="loadAppraisal()">Load</button>
    <button class="btn btn-sm" onclick="window.print()">🖨️ Print</button></div></div>
    <div id="ap-content"></div>`;
};

window.loadAppraisal = async function() {
  const uid = parseInt($('#ap-user').value);
  try {
    const data = await api(`/api/reports/appraisal/${uid}`);
    const { user, months, reviews, avgRating, totalProfit, hitRate, teamPerf } = data;

    let html = `<div class="card"><div class="appraisal-header">
      <div><h3>${user.name}</h3><p>${user.role} | ${user.vertical || '—'} | Since ${user.created_at?.slice(0, 10)}</p></div>
      <div class="card-grid" style="flex:1">
        <div class="stat-card"><div class="stat-value">${avgRating ? avgRating.toFixed(1) : '—'}</div><div class="stat-label">Avg Rating</div></div>
        <div class="stat-card"><div class="stat-value">${fmtCur(totalProfit)}</div><div class="stat-label">Total Profit</div></div>
        <div class="stat-card"><div class="stat-value">${fmtPct(hitRate)}</div><div class="stat-label">Target Hit Rate</div></div>
      </div>
    </div></div>`;

    if (teamPerf) {
      html += `<div class="card"><h4>Team Performance</h4><p>Members: ${teamPerf.members} | Avg Rev Achievement: ${fmtPct(teamPerf.avgRevAch)} | Team Profit: ${fmtCur(teamPerf.totalProfit)}</p></div>`;
    }

    // Trend chart
    html += '<div class="card"><h4>Performance Trend</h4><div class="chart-container"><canvas id="ap-chart"></canvas></div></div>';

    // Month table
    html += '<div class="card"><h4>Month-by-Month</h4><div class="table-wrap"><table><thead><tr><th>Month</th><th>Goal Rev</th><th>Actual Rev</th><th>Rev %</th><th>Profit</th><th>ROAS</th><th>Status</th></tr></thead><tbody>';
    months.forEach(m => {
      const met = m.metrics;
      html += `<tr><td>${m.month}</td><td>${fmtCur(m.goal_revenue)}</td><td>${fmtCur(met.totalRevenue)}</td><td>${fmtPct(met.revenueAchievement)}</td><td>${fmtCur(met.totalProfit)}</td><td>${met.roas.toFixed(2)}x</td><td><span class="status status-${statusClass(met.status)}">${met.status}</span></td></tr>`;
    });
    html += '</tbody></table></div></div>';

    // Reviews
    html += '<div class="card"><h4>Feedback History</h4>';
    reviews.forEach(r => {
      html += `<div class="comment-item"><div class="comment-meta">${r.author_name} ${r.is_self ? '(Self)' : ''} — ${r.month} — ${'★'.repeat(r.rating || 0)}</div><div class="comment-text">${r.text || ''}</div></div>`;
    });
    html += '</div>';

    $('#ap-content').innerHTML = html;

    if (months.length > 0) {
      if (charts.appraisal) charts.appraisal.destroy();
      charts.appraisal = new Chart($('#ap-chart'), {
        type: 'line',
        data: {
          labels: months.map(m => m.month),
          datasets: [
            { label: 'Revenue', data: months.map(m => m.metrics.totalRevenue), borderColor: '#34d399', fill: false, tension: 0.3 },
            { label: 'Profit', data: months.map(m => m.metrics.totalProfit), borderColor: '#fbbf24', fill: false, tension: 0.3 },
            { label: 'Goal Rev', data: months.map(m => m.goal_revenue), borderColor: '#94a3b8', borderDash: [5, 5], fill: false, tension: 0.3 }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false }
      });
    }
  } catch (err) { $('#ap-content').innerHTML = `<p class="error-msg">${err.message}</p>`; }
};

// Users
pages.users = async function() {
  const pc = $('#page-content');
  pc.innerHTML = `<div class="card-header"><h2>User Management</h2>
    <button class="btn btn-primary" onclick="showCreateUser()">+ Create User</button></div>
    <div id="users-list"><p>Loading...</p></div>`;

  try {
    const users = await api('/api/users');
    let html = '<div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Vertical</th><th>Leader</th><th>Active</th><th>Actions</th></tr></thead><tbody>';
    users.forEach(u => {
      const leader = users.find(l => l.id === u.leader_id);
      html += `<tr>
        <td>${u.name}</td><td>${u.username}</td>
        <td><span class="badge badge-${u.role}">${u.role}</span></td>
        <td>${u.vertical || '—'}</td>
        <td>${leader ? leader.name : '—'}</td>
        <td>${u.active ? '✅' : '❌'}</td>
        <td>${currentUser.role === 'admin' ? `<button class="btn btn-sm" onclick="editUser(${u.id})">Edit</button>` : ''}</td>
      </tr>`;
    });
    html += '</tbody></table></div>';
    $('#users-list').innerHTML = html;
  } catch (err) { $('#users-list').innerHTML = `<p class="error-msg">${err.message}</p>`; }
};

window.showCreateUser = function() {
  const roles = currentUser.role === 'admin' ? ['admin', 'manager', 'leader', 'member'] :
    currentUser.role === 'manager' ? ['leader', 'member'] : ['member'];
  const leaders = allUsers.filter(u => u.role === 'leader');
  const vertOpts = verticals.filter(v => v.status === 'approved').map(v => `<option value="${v.name}">${v.name}</option>`).join('');

  showModal('Create User', `
    <form id="create-user-form">
      <div class="form-row">
        <div class="form-group"><label>Username</label><input type="text" id="cu-username" required></div>
        <div class="form-group"><label>Password</label><input type="text" id="cu-password" required></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Full Name</label><input type="text" id="cu-name" required></div>
        <div class="form-group"><label>Role</label><select id="cu-role">${roles.map(r => `<option value="${r}">${r}</option>`).join('')}</select></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Vertical</label><select id="cu-vertical"><option value="">—</option>${vertOpts}</select></div>
        <div class="form-group"><label>Leader (for members)</label><select id="cu-leader"><option value="">—</option>${leaders.map(l => `<option value="${l.id}">${l.name}</option>`).join('')}</select></div>
      </div>
      <button type="submit" class="btn btn-primary btn-full">Create User</button>
    </form>
  `);
  $('#create-user-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/users', { method: 'POST', body: {
        username: $('#cu-username').value, password: $('#cu-password').value,
        name: $('#cu-name').value, role: $('#cu-role').value,
        vertical: $('#cu-vertical').value || null,
        leader_id: $('#cu-leader').value ? parseInt($('#cu-leader').value) : null
      }});
      closeModal(); toast('User created!', 'success');
      allUsers = await api('/api/users');
      pages.users();
    } catch (err) { toast(err.message, 'error'); }
  };
};

window.editUser = async function(id) {
  try {
    const user = await api(`/api/users/${id}`);
    const leaders = allUsers.filter(u => u.role === 'leader');
    const managers = allUsers.filter(u => u.role === 'manager');
    const vertOpts = verticals.filter(v => v.status === 'approved').map(v => `<option value="${v.name}" ${v.name === user.vertical ? 'selected' : ''}>${v.name}</option>`).join('');

    showModal('Edit User', `
      <form id="edit-user-form">
        <div class="form-row">
          <div class="form-group"><label>Name</label><input type="text" id="eu-name" value="${user.name}" required></div>
          <div class="form-group"><label>Role</label><select id="eu-role">${['admin','manager','leader','member'].map(r => `<option value="${r}" ${r === user.role ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Vertical</label><select id="eu-vertical"><option value="">—</option>${vertOpts}</select></div>
          <div class="form-group"><label>Leader</label><select id="eu-leader"><option value="">—</option>${leaders.map(l => `<option value="${l.id}" ${l.id === user.leader_id ? 'selected' : ''}>${l.name}</option>`).join('')}</select></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Manager</label><select id="eu-manager"><option value="">—</option>${managers.map(m => `<option value="${m.id}" ${m.id === user.manager_id ? 'selected' : ''}>${m.name}</option>`).join('')}</select></div>
          <div class="form-group"><label>Active</label><select id="eu-active"><option value="1" ${user.active ? 'selected' : ''}>Yes</option><option value="0" ${!user.active ? 'selected' : ''}>No</option></select></div>
        </div>
        <button type="submit" class="btn btn-primary btn-full">Save Changes</button>
      </form>
    `);
    $('#edit-user-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api(`/api/users/${id}`, { method: 'PUT', body: {
          name: $('#eu-name').value, role: $('#eu-role').value,
          vertical: $('#eu-vertical').value || null,
          leader_id: $('#eu-leader').value ? parseInt($('#eu-leader').value) : null,
          manager_id: $('#eu-manager').value ? parseInt($('#eu-manager').value) : null,
          active: parseInt($('#eu-active').value)
        }});
        closeModal(); toast('User updated!', 'success');
        allUsers = await api('/api/users');
        pages.users();
      } catch (err) { toast(err.message, 'error'); }
    };
  } catch (err) { toast(err.message, 'error'); }
};

// Verticals
pages.verticals = async function() {
  const pc = $('#page-content');
  const canAdd = currentUser.role !== 'member';
  pc.innerHTML = `<div class="card-header"><h2>Verticals</h2>
    ${canAdd ? '<button class="btn btn-primary" onclick="showAddVertical()">+ Add Vertical</button>' : ''}</div>
    <div id="vert-list"><p>Loading...</p></div>`;

  try {
    const verts = await api('/api/verticals');
    let html = '<div class="table-wrap"><table><thead><tr><th>Name</th><th>Status</th><th>Actions</th></tr></thead><tbody>';
    verts.forEach(v => {
      html += `<tr><td>${v.name}</td><td><span class="status status-${v.status === 'approved' ? 'approved' : 'pending_leader'}">${v.status}</span></td>
        <td>${currentUser.role === 'admin' && v.status === 'pending' ? `<button class="btn btn-sm btn-success" onclick="approveVertical(${v.id})">Approve</button> <button class="btn btn-sm btn-danger" onclick="deleteVertical(${v.id})">Delete</button>` : ''}</td></tr>`;
    });
    html += '</tbody></table></div>';
    $('#vert-list').innerHTML = html;
    verticals = verts;
  } catch (err) { $('#vert-list').innerHTML = `<p class="error-msg">${err.message}</p>`; }
};

window.showAddVertical = function() {
  showModal('Add Vertical', `<form id="vert-form"><div class="form-group"><label>Name</label><input type="text" id="vf-name" required></div><button type="submit" class="btn btn-primary btn-full">Add</button></form>`);
  $('#vert-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/verticals', { method: 'POST', body: { name: $('#vf-name').value } });
      closeModal(); toast(res.status === 'pending' ? 'Vertical proposed! Awaiting admin approval.' : 'Vertical added!', 'success'); pages.verticals();
    } catch (err) { toast(err.message, 'error'); }
  };
};

window.approveVertical = async function(id) {
  try { await api(`/api/verticals/${id}/approve`, { method: 'POST' }); toast('Approved!', 'success'); pages.verticals(); } catch (err) { toast(err.message, 'error'); }
};

window.deleteVertical = async function(id) {
  if (!confirm('Delete this vertical?')) return;
  try { await api(`/api/verticals/${id}`, { method: 'DELETE' }); toast('Deleted', 'success'); pages.verticals(); } catch (err) { toast(err.message, 'error'); }
};

// Coupons
pages.coupons = async function() {
  const pc = $('#page-content');
  const canCreate = currentUser.role !== 'member';
  pc.innerHTML = `<div class="card-header"><h2>Coupons</h2>
    ${canCreate ? '<button class="btn btn-primary" onclick="showCouponForm()">+ Create Coupon</button>' : ''}</div>
    <div id="coupon-list"><p>Loading...</p></div>`;

  try {
    const coupons = await api('/api/coupons');
    if (!coupons.length) { $('#coupon-list').innerHTML = '<div class="card"><p>No coupons.</p></div>'; return; }
    let html = '<div class="table-wrap"><table><thead><tr><th>Code</th><th>Brand</th><th>Vertical</th><th>Discount</th><th>Valid</th><th>Expiry</th><th>Assigned</th><th>Status</th><th>Actions</th></tr></thead><tbody>';
    coupons.forEach(c => {
      html += `<tr><td><strong>${c.code}</strong></td><td>${c.brand || '—'}</td><td>${c.vertical || '—'}</td><td>${c.discount || '—'}</td><td>${c.valid_from || '—'}</td><td>${c.expiry || '—'}</td><td>${c.assigned_name || '—'}</td><td><span class="status status-${c.status === 'active' ? 'approved' : 'draft'}">${c.status}</span></td>
        <td>${canCreate ? `<button class="btn btn-sm" onclick="editCoupon(${c.id})">Edit</button>` : ''}</td></tr>`;
    });
    html += '</tbody></table></div>';
    $('#coupon-list').innerHTML = html;
  } catch (err) { $('#coupon-list').innerHTML = `<p class="error-msg">${err.message}</p>`; }
};

window.showCouponForm = function(coupon) {
  const c = coupon || {};
  const vertOpts = verticals.filter(v => v.status === 'approved').map(v => `<option value="${v.name}" ${v.name === c.vertical ? 'selected' : ''}>${v.name}</option>`).join('');
  const userOpts = allUsers.map(u => `<option value="${u.id}" ${u.id === c.assigned_to ? 'selected' : ''}>${u.name}</option>`).join('');

  showModal(c.id ? 'Edit Coupon' : 'Create Coupon', `
    <form id="coupon-form">
      <div class="form-row">
        <div class="form-group"><label>Code</label><input type="text" id="cpf-code" value="${c.code || ''}" required></div>
        <div class="form-group"><label>Brand/Offer</label><input type="text" id="cpf-brand" value="${c.brand || ''}"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Vertical</label><select id="cpf-vertical"><option value="">—</option>${vertOpts}</select></div>
        <div class="form-group"><label>Discount</label><input type="text" id="cpf-discount" value="${c.discount || ''}"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Valid From</label><input type="date" id="cpf-from" value="${c.valid_from || ''}"></div>
        <div class="form-group"><label>Expiry</label><input type="date" id="cpf-expiry" value="${c.expiry || ''}"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Assign To</label><select id="cpf-assign"><option value="">—</option>${userOpts}</select></div>
        <div class="form-group"><label>Status</label><select id="cpf-status">${['active','paused','expired','used'].map(s => `<option value="${s}" ${s === c.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      </div>
      <div class="form-group"><label>Note</label><textarea id="cpf-note">${c.note || ''}</textarea></div>
      <button type="submit" class="btn btn-primary btn-full">${c.id ? 'Update' : 'Create'}</button>
    </form>
  `);

  $('#coupon-form').onsubmit = async (e) => {
    e.preventDefault();
    const body = {
      code: $('#cpf-code').value, brand: $('#cpf-brand').value, vertical: $('#cpf-vertical').value,
      discount: $('#cpf-discount').value, valid_from: $('#cpf-from').value, expiry: $('#cpf-expiry').value,
      assigned_to: $('#cpf-assign').value ? parseInt($('#cpf-assign').value) : null,
      status: $('#cpf-status').value, note: $('#cpf-note').value
    };
    try {
      if (c.id) await api(`/api/coupons/${c.id}`, { method: 'PUT', body });
      else await api('/api/coupons', { method: 'POST', body });
      closeModal(); toast(c.id ? 'Coupon updated!' : 'Coupon created!', 'success'); pages.coupons();
    } catch (err) { toast(err.message, 'error'); }
  };
};

window.editCoupon = async function(id) {
  try {
    const coupons = await api('/api/coupons');
    const c = coupons.find(x => x.id === id);
    if (c) showCouponForm(c);
  } catch (err) { toast(err.message, 'error'); }
};

// Audit Log
pages.audit = async function() {
  const pc = $('#page-content');
  pc.innerHTML = '<h2>Audit Log</h2><div id="audit-list"><p>Loading...</p></div>';
  try {
    const logs = await api(`/api/audit?month=${currentMonth}`);
    if (!logs.length) { $('#audit-list').innerHTML = '<div class="card"><p>No audit entries.</p></div>'; return; }
    let html = '<div class="card"><div class="table-wrap"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Month</th><th>Detail</th></tr></thead><tbody>';
    logs.forEach(l => {
      html += `<tr><td>${new Date(l.timestamp).toLocaleString()}</td><td>${l.actor_name || '—'}</td><td>${l.action}</td><td>${l.target_name || '—'}</td><td>${l.month || '—'}</td><td>${l.detail || '—'}</td></tr>`;
    });
    html += '</tbody></table></div></div>';
    $('#audit-list').innerHTML = html;
  } catch (err) { $('#audit-list').innerHTML = `<p class="error-msg">${err.message}</p>`; }
};

// Company View (admin)
pages.company = async function() {
  const pc = $('#page-content');
  pc.innerHTML = '<h2>Company View</h2><div id="company-content"><p>Loading...</p></div>';
  try {
    const data = await api(`/api/reports/company?month=${currentMonth}`);
    const { totals, byVertical, mom } = data;

    let html = `
      <div class="stat-grid-4">
        <div class="card stat-card"><div class="stat-value">${fmtCur(totals.spend)}</div><div class="stat-label">Total Spend</div></div>
        <div class="card stat-card"><div class="stat-value">${fmtCur(totals.revenue)}</div><div class="stat-label">Total Revenue</div></div>
        <div class="card stat-card"><div class="stat-value">${fmtCur(totals.profit)}</div><div class="stat-label">Total Profit</div></div>
        <div class="card stat-card"><div class="stat-value">${totals.roas ? totals.roas.toFixed(2) + 'x' : '—'}</div><div class="stat-label">Blended ROAS</div></div>
        <div class="card stat-card"><div class="stat-value">${fmtPct(totals.profitMargin)}</div><div class="stat-label">Profit Margin</div></div>
        <div class="card stat-card"><div class="stat-value">${fmtCur(totals.goalRevenue)}</div><div class="stat-label">Target Revenue</div></div>
        <div class="card stat-card"><div class="stat-value">${mom.revenueGrowth != null ? (mom.revenueGrowth >= 0 ? '+' : '') + fmtPct(mom.revenueGrowth) : '—'}</div><div class="stat-label">MoM Revenue</div></div>
        <div class="card stat-card"><div class="stat-value">${mom.profitGrowth != null ? (mom.profitGrowth >= 0 ? '+' : '') + fmtPct(mom.profitGrowth) : '—'}</div><div class="stat-label">MoM Profit</div></div>
      </div>`;

    html += '<div class="card"><h4>Profit by Vertical</h4><div class="table-wrap"><table><thead><tr><th>Vertical</th><th>Members</th><th>Spend</th><th>Revenue</th><th>Profit</th><th>ROAS</th><th>Target Rev</th><th>Achievement</th></tr></thead><tbody>';
    byVertical.forEach(v => {
      const ach = v.goalRevenue ? (v.revenue / v.goalRevenue * 100) : 0;
      html += `<tr><td><strong>${v.vertical}</strong></td><td>${v.count}</td><td>${fmtCur(v.spend)}</td><td>${fmtCur(v.revenue)}</td><td>${fmtCur(v.profit)}</td><td>${v.spend > 0 ? (v.revenue / v.spend).toFixed(2) + 'x' : '—'}</td><td>${fmtCur(v.goalRevenue)}</td><td>${fmtPct(ach)}</td></tr>`;
    });
    // Totals row
    html += `<tr style="font-weight:700;background:var(--bg)"><td>ALL VERTICALS</td><td>${byVertical.reduce((s,v)=>s+v.count,0)}</td><td>${fmtCur(totals.spend)}</td><td>${fmtCur(totals.revenue)}</td><td>${fmtCur(totals.profit)}</td><td>${totals.roas ? totals.roas.toFixed(2) + 'x' : '—'}</td><td>${fmtCur(totals.goalRevenue)}</td><td>${totals.goalRevenue ? fmtPct(totals.revenue / totals.goalRevenue * 100) : '—'}</td></tr>`;
    html += '</tbody></table></div></div>';

    // Chart
    html += '<div class="card"><div class="chart-container"><canvas id="company-chart"></canvas></div></div>';

    $('#company-content').innerHTML = html;

    if (byVertical.length) {
      if (charts.company) charts.company.destroy();
      charts.company = new Chart($('#company-chart'), {
        type: 'bar',
        data: {
          labels: byVertical.map(v => v.vertical),
          datasets: [
            { label: 'Revenue', data: byVertical.map(v => v.revenue), backgroundColor: '#34d399' },
            { label: 'Profit', data: byVertical.map(v => v.profit), backgroundColor: '#fbbf24' },
            { label: 'Target Rev', data: byVertical.map(v => v.goalRevenue), backgroundColor: '#94a3b8' }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false }
      });
    }
  } catch (err) { $('#company-content').innerHTML = `<p class="error-msg">${err.message}</p>`; }
};

// Settings
pages.settings = async function() {
  const pc = $('#page-content');
  pc.innerHTML = `
    <h2>Settings</h2>
    <div class="card">
      <h4>Change Password</h4>
      <form id="pw-form">
        <div class="form-group"><label>Current Password</label><input type="password" id="pw-current" required></div>
        <div class="form-group"><label>New Password</label><input type="password" id="pw-new" required minlength="4"></div>
        <button type="submit" class="btn btn-primary">Change Password</button>
      </form>
    </div>
    <div class="card">
      <h4>Account Info</h4>
      <p><strong>Username:</strong> ${currentUser.username}</p>
      <p><strong>Name:</strong> ${currentUser.name}</p>
      <p><strong>Role:</strong> ${currentUser.role}</p>
      <p><strong>Vertical:</strong> ${currentUser.vertical || '—'}</p>
    </div>
    ${currentUser.role === 'admin' ? `<div class="card">
      <h4>Pending Fills</h4>
      <div id="pending-fills"><p>Loading...</p></div>
    </div>` : ''}`;

  $('#pw-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/change-password', { method: 'POST', body: {
        currentPassword: $('#pw-current').value, newPassword: $('#pw-new').value
      }});
      toast('Password changed!', 'success');
      $('#pw-form').reset();
    } catch (err) { toast(err.message, 'error'); }
  };

  if (currentUser.role === 'admin') {
    try {
      const pending = await api(`/api/reports/pending-fills?month=${currentMonth}`);
      if (!pending.length) { $('#pending-fills').innerHTML = '<p>Everyone is up to date!</p>'; return; }
      let html = '<table><thead><tr><th>Name</th><th>Vertical</th><th>Filled</th><th>Total</th></tr></thead><tbody>';
      pending.forEach(p => { html += `<tr><td>${p.name}</td><td>${p.vertical || '—'}</td><td>${p.filledWeeks}</td><td>${p.totalWeeks}</td></tr>`; });
      html += '</tbody></table>';
      $('#pending-fills').innerHTML = html;
    } catch {}
  }
};

// ---- Event Listeners ----
$('#login-form').addEventListener('submit', login);
$('#btn-logout').addEventListener('click', logout);
$('#modal-close').addEventListener('click', closeModal);
$('#modal-overlay').addEventListener('click', (e) => { if (e.target === $('#modal-overlay')) closeModal(); });
$('#current-month').addEventListener('change', (e) => {
  currentMonth = e.target.value;
  const activePage = document.querySelector('#nav-menu li.active')?.dataset.page || 'dashboard';
  navigate(activePage);
});
$$('#nav-menu li').forEach(li => {
  li.addEventListener('click', () => navigate(li.dataset.page));
});
$('#menu-toggle').addEventListener('click', () => {
  $('#sidebar').classList.toggle('open');
});

// Init
checkAuth();
