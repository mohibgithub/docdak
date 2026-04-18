require('dotenv').config();
const express = require('express');
const cors    = require('cors');

const authRoutes      = require('./routes/auth');
const clientRoutes    = require('./routes/clients');
const documentRoutes  = require('./routes/documents');
const scanRoutes      = require('./routes/scan');
const whatsappRoutes  = require('./routes/whatsapp');
const dashboardRoutes = require('./routes/dashboard');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── CORS ──────────────────────────────────────────────────
// Allow all local origins so the HTML file works whether it is
// served from Live Server (5500), a custom port, or opened directly
// as file:// (origin will be null in that case).
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (file://, Postman, curl)
    // and any localhost / 127.0.0.1 origin.
    if (
      !origin ||
      origin === 'null' ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    ) {
      return callback(null, true);
    }
    // Allow FRONTEND_URL if set
    if (process.env.FRONTEND_URL && origin === process.env.FRONTEND_URL) {
      return callback(null, true);
    }
    callback(new Error('CORS: origin not allowed — ' + origin));
  },
  methods:      ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── REQUEST LOGGER ────────────────────────────────────────
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// ── HEALTH CHECK ─────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ success: true, message: 'DocDak API running', timestamp: new Date().toISOString() });
});

// ── ROUTES ────────────────────────────────────────────────
app.use('/api/auth',      authRoutes);
app.use('/api/clients',   clientRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/scan',      scanRoutes);       // includes /api/scan/download-pdf
app.use('/api/whatsapp',  whatsappRoutes);
app.use('/api/dashboard', dashboardRoutes);

// ── 404 ───────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ success: false, error: 'Route not found' });
});

// ── GLOBAL ERROR ─────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[ERROR]', err.message);
  res.status(err.status || 500).json({
    success: false,
    error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
  });
});

// ── START ─────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 DocDak backend on http://127.0.0.1:${PORT}`);
  console.log(`   /api/scan/download-pdf  ← PDF download endpoint`);
  console.log(`   /health\n`);
});

module.exports = app;
