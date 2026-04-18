const express = require('express');
const { supabaseAdmin } = require('../utils/supabase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// ── GET /api/dashboard/stats ──────────────────────────────
router.get('/stats', async (req, res) => {
  try {
    const userId = req.user.id;
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const startOfYear  = new Date(now.getFullYear(), 3, 1).toISOString(); // Indian FY starts April

    // Run all queries in parallel
    const [
      clientsResult,
      docsThisMonthResult,
      pendingDocsResult,
      overdueDocsResult,
      storageResult,
      recentClientsResult,
      recentActivityResult,
    ] = await Promise.all([
      // Total clients
      supabaseAdmin.from('clients').select('id, status', { count: 'exact', head: true }).eq('user_id', userId),

      // Docs this month
      supabaseAdmin.from('documents').select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .gte('created_at', startOfMonth),

      // Pending docs
      supabaseAdmin.from('documents').select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('status', 'pending'),

      // Overdue docs
      supabaseAdmin.from('documents').select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('status', 'overdue'),

      // Storage estimate (count docs)
      supabaseAdmin.from('documents').select('size').eq('user_id', userId),

      // Recent 5 clients
      supabaseAdmin.from('clients')
        .select('id, name, phone, status, docs_count, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(5),

      // Recent 10 activity
      supabaseAdmin.from('activity_log')
        .select('id, action, description, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    // Calculate approximate storage used
    const storageUsedMB = estimateStorageMB(storageResult.data || []);

    return res.json({
      success: true,
      data: {
        stats: {
          total_clients:    clientsResult.count || 0,
          docs_this_month:  docsThisMonthResult.count || 0,
          pending_docs:     pendingDocsResult.count || 0,
          overdue_docs:     overdueDocsResult.count || 0,
          storage_used_mb:  storageUsedMB,
          storage_used_label: formatStorage(storageUsedMB),
        },
        recent_clients:  recentClientsResult.data || [],
        recent_activity: recentActivityResult.data || [],
        user: {
          name:      req.user.name,
          firm_name: req.user.firm_name,
          plan:      req.user.plan,
        },
      },
    });
  } catch (err) {
    console.error('[GET /dashboard/stats]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch dashboard stats.' });
  }
});

// ── GET /api/dashboard/activity ──────────────────────────
router.get('/activity', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '20'), 100);

    const { data, error } = await supabaseAdmin
      .from('activity_log')
      .select('id, action, description, created_at')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;

    return res.json({ success: true, data: { activity: data || [] } });
  } catch (err) {
    console.error('[GET /dashboard/activity]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch activity.' });
  }
});

// ── HELPERS ───────────────────────────────────────────────
function estimateStorageMB(docs) {
  let totalKB = 0;
  docs.forEach(d => {
    if (!d.size) return;
    const lower = d.size.toLowerCase();
    if (lower.includes('mb')) {
      totalKB += parseFloat(d.size) * 1024;
    } else if (lower.includes('kb')) {
      totalKB += parseFloat(d.size);
    }
  });
  return parseFloat((totalKB / 1024).toFixed(2));
}

function formatStorage(mb) {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 1)    return `${mb.toFixed(0)} MB`;
  return `${(mb * 1024).toFixed(0)} KB`;
}

module.exports = router;
