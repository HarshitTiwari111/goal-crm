const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const { initDB } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const BASE = process.env.BASE_PATH || '';

app.use(express.json());
app.use(cookieParser());
app.use(BASE + '/', express.static(path.join(__dirname, 'public')));

// Routes
app.use(BASE + '/api/auth', require('./routes/auth'));
app.use(BASE + '/api/users', require('./routes/users'));
app.use(BASE + '/api/goals', require('./routes/goals'));
app.use(BASE + '/api/weekly', require('./routes/weekly'));
app.use(BASE + '/api/reviews', require('./routes/reviews'));
app.use(BASE + '/api/comments', require('./routes/comments'));
app.use(BASE + '/api/verticals', require('./routes/verticals'));
app.use(BASE + '/api/coupons', require('./routes/coupons'));
app.use(BASE + '/api/audit', require('./routes/audit'));
app.use(BASE + '/api/reports', require('./routes/reports'));

// SPA fallback
app.get(BASE + '/*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`Monthly Goals CRM running on http://localhost:${PORT}${BASE}`);
    console.log('Default login: admin / admin123');
  });
}).catch(err => {
  console.error('Failed to start:', err);
  process.exit(1);
});
