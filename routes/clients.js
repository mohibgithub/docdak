const express = require('express');
const { supabaseAdmin } = require('../utils/supabase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

// All routes require auth
router.use(authMiddleware);

// ── GET /api/clients ──────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const { search, status, sort = 'created_at', order = 'desc' } = req.query;

    let query = supabaseAdmin
      .from('clients')
      .select('*, documents(count)')
      .eq('user_id', req.user.id);

    if (search) {
      query = query.or(`name.ilike.%${search}%,phone.ilike.%${search}%,gstin.ilike.%${search}%`);
    }
    if (status) {
      query = query.eq('status', status);
    }

    query = query.order(sort, { ascending: order === 'asc' });

    const { data, error } = await query;

    if (error) throw error;

    return res.json({ success: true, data: { clients: data || [], count: data?.length || 0 } });
  } catch (err) {
    console.error('[GET /clients]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch clients.' });
  }
});

// ── POST /api/clients ─────────────────────────────────────
router.post('/', async (req, res) => {
  try {
    const { name, phone, gstin, email, status = 'active' } = req.body;

    if (!name || !phone || !gstin) {
      return res.status(400).json({ success: false, error: 'Name, phone, and GSTIN are required.' });
    }

    // Validate GSTIN format (basic)
    const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
    if (!gstinRegex.test(gstin.toUpperCase())) {
      return res.status(400).json({ success: false, error: 'Invalid GSTIN format. Example: 24AABCS1429B1Z2' });
    }

    // Check duplicate GSTIN for this user
    const { data: existing } = await supabaseAdmin
      .from('clients')
      .select('id')
      .eq('user_id', req.user.id)
      .eq('gstin', gstin.toUpperCase())
      .single();

    if (existing) {
      return res.status(409).json({ success: false, error: 'A client with this GSTIN already exists.' });
    }

    const { data, error } = await supabaseAdmin
      .from('clients')
      .insert({
        user_id: req.user.id,
        name,
        phone,
        gstin: gstin.toUpperCase(),
        email: email || null,
        status,
        docs_count: 0,
      })
      .select()
      .single();

    if (error) throw error;

    // Log activity
    await supabaseAdmin.from('activity_log').insert({
      user_id: req.user.id,
      action: 'client_added',
      description: `Added client: ${name}`,
    });

    return res.status(201).json({ success: true, data: { client: data } });
  } catch (err) {
    console.error('[POST /clients]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to create client.' });
  }
});

// ── GET /api/clients/:id ──────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const { data: client, error: clientError } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();

    if (clientError || !client) {
      return res.status(404).json({ success: false, error: 'Client not found.' });
    }

    // Fetch client's documents
    const { data: documents, error: docsError } = await supabaseAdmin
      .from('documents')
      .select('id, filename, file_url, doc_type, size, status, created_at, ocr_text')
      .eq('client_id', id)
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (docsError) throw docsError;

    return res.json({
      success: true,
      data: { client, documents: documents || [] },
    });
  } catch (err) {
    console.error('[GET /clients/:id]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch client.' });
  }
});

// ── PUT /api/clients/:id ──────────────────────────────────
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone, gstin, email, status } = req.body;

    // Verify ownership
    const { data: existing } = await supabaseAdmin
      .from('clients')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();

    if (!existing) {
      return res.status(404).json({ success: false, error: 'Client not found.' });
    }

    const updates = {};
    if (name)   updates.name = name;
    if (phone)  updates.phone = phone;
    if (gstin)  updates.gstin = gstin.toUpperCase();
    if (email !== undefined) updates.email = email;
    if (status) updates.status = status;

    const { data, error } = await supabaseAdmin
      .from('clients')
      .update(updates)
      .eq('id', id)
      .eq('user_id', req.user.id)
      .select()
      .single();

    if (error) throw error;

    return res.json({ success: true, data: { client: data } });
  } catch (err) {
    console.error('[PUT /clients/:id]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update client.' });
  }
});

// ── DELETE /api/clients/:id ───────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Verify ownership
    const { data: existing } = await supabaseAdmin
      .from('clients')
      .select('id, name')
      .eq('id', id)
      .eq('user_id', req.user.id)
      .single();

    if (!existing) {
      return res.status(404).json({ success: false, error: 'Client not found.' });
    }

    // Delete client's documents first
    await supabaseAdmin
      .from('documents')
      .delete()
      .eq('client_id', id)
      .eq('user_id', req.user.id);

    // Delete client
    const { error } = await supabaseAdmin
      .from('clients')
      .delete()
      .eq('id', id)
      .eq('user_id', req.user.id);

    if (error) throw error;

    // Log activity
    await supabaseAdmin.from('activity_log').insert({
      user_id: req.user.id,
      action: 'client_deleted',
      description: `Deleted client: ${existing.name}`,
    });

    return res.json({ success: true, message: `Client "${existing.name}" deleted.` });
  } catch (err) {
    console.error('[DELETE /clients/:id]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete client.' });
  }
});

module.exports = router;
