require('dotenv').config();
const http = require('http');
const path = require('path');
const express = require('express');
const cors    = require('cors');

const authRoutes      = require('./routes/auth');
const clientRoutes    = require('./routes/clients');
const documentRoutes  = require('./routes/documents');
const scanRoutes      = require('./routes/scan');
const whatsappRoutes  = require('./routes/whatsapp');
const dashboardRoutes = require('./routes/dashboard');

const app = express();

const DEFAULT_PORT = 3000;
const MAX_PORT_FALLBACKS = 10;
const parsedPort = Number.parseInt(process.env.PORT, 10);
const REQUESTED_PORT = Number.isInteger(parsedPort) ? parsedPort : DEFAULT_PORT;
const PORT_WAS_EXPLICIT = typeof process.env.PORT === 'string' && process.env.PORT.trim() !== '';
const ALLOW_PORT_FALLBACK = process.env.NODE_ENV !== 'production';
let activeServer = null;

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

// ── FRONTEND ─────────────────────────────────────────────
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'DocDak_Connected.html'));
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
function logServerReady(port, requestedPort) {
  console.log(`\n🚀 DocDak backend on http://127.0.0.1:${port}`);
  if (port !== requestedPort) {
    console.log(`   Port ${requestedPort} was busy, using ${port} instead`);
  }
  console.log('   /api/scan/download-pdf  ← PDF download endpoint');
  console.log('   /health\n');
}

function shutdown(signal) {
  if (!activeServer) {
    process.exit(0);
    return;
  }

  console.log(`[STARTUP] Received ${signal}, shutting down server...`);
  activeServer.close(() => {
    if (signal === 'SIGUSR2') {
      process.kill(process.pid, 'SIGUSR2');
      return;
    }
    process.exit(0);
  });
}

function startServer(port, remainingFallbacks) {
  const server = http.createServer(app);

  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && ALLOW_PORT_FALLBACK && remainingFallbacks > 0) {
      const nextPort = port + 1;
      console.warn(`[STARTUP] Port ${port} is already in use, trying ${nextPort}...`);
      startServer(nextPort, remainingFallbacks - 1);
      return;
    }

    if (err.code === 'EADDRINUSE') {
      const guidance = ALLOW_PORT_FALLBACK
        ? `No free port found in the range ${REQUESTED_PORT}-${REQUESTED_PORT + MAX_PORT_FALLBACKS}.`
        : (PORT_WAS_EXPLICIT
            ? 'Choose a different PORT value and restart.'
            : 'Stop the other process or set PORT to a free port.');
      console.error(
        `[STARTUP] Port ${port} is already in use. ${guidance}`
      );
      process.exit(1);
      return;
    }

    console.error('[STARTUP] Failed to start server:', err);
    process.exit(1);
  });

  server.listen(port, '0.0.0.0', () => {
    activeServer = server;
    logServerReady(port, REQUESTED_PORT);
  });
}

['SIGINT', 'SIGTERM', 'SIGUSR2'].forEach((signal) => {
  process.once(signal, () => shutdown(signal));
});

startServer(REQUESTED_PORT, MAX_PORT_FALLBACKS);

module.exports = app;
