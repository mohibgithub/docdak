const express = require('express');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { supabaseAdmin } = require('../utils/supabase');
const authMiddleware = require('../middleware/auth');
const { upload, handleUploadError } = require('../middleware/upload');

const router = express.Router();

// All routes require auth
router.use(authMiddleware);

// ── GET /api/documents ────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const { client_id, type, status, date_from, date_to, search } = req.query;

    let query = supabaseAdmin
      .from('documents')
      .select('*, clients(name, phone)')
      .eq('user_id', req.user.id);

    if (client_id) query = query.eq('client_id', client_id);
    if (type)      query = query.eq('doc_type', type);
    if (status)    query = query.eq('status', status);
    if (date_from) query = query.gte('created_at', date_from);
    if (date_to)   query = query.lte('created_at', date_to);
    if (search)    query = query.ilike('filename', `%${search}%`);

    query = query.order('created_at', { ascending: false });

    const { data, error } = await query;
    if (error) throw error;

    return res.json({ success: true, data: { documents: data || [], count: data?.length || 0 } });
  } catch (err) {
    console.error('[GET /documents]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch documents.' });
  }
});

// ── POST /api/documents/upload ────────────────────────────
router.post('/upload', upload.single('file'), handleUploadError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded.' });
    }

    const { client_id, doc_type = 'Other' } = req.body;

    if (!client_id) {
      return res.status(400).json({ success: false, error: 'client_id is required.' });
    }

    // Verify client belongs to this user
    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('id, name')
      .eq('id', client_id)
      .eq('user_id', req.user.id)
      .single();

    if (!client) {
      return res.status(404).json({ success: false, error: 'Client not found.' });
    }

    // Build unique file path in Supabase Storage
    const ext = path.extname(req.file.originalname).toLowerCase();
    const uniqueName = `${req.user.id}/${client_id}/${uuidv4()}${ext}`;
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'docdak-documents';

    // Upload to Supabase Storage
    const { error: storageError } = await supabaseAdmin
      .storage
      .from(bucket)
      .upload(uniqueName, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false,
      });

    if (storageError) {
      console.error('[Upload] Storage error:', storageError.message);
      return res.status(500).json({ success: false, error: 'File upload failed.' });
    }

    // Get public URL
    const { data: urlData } = supabaseAdmin.storage.from(bucket).getPublicUrl(uniqueName);

    const fileSizeKB = (req.file.size / 1024).toFixed(0);
    const sizeLabel = req.file.size > 1024 * 1024
      ? `${(req.file.size / 1024 / 1024).toFixed(1)} MB`
      : `${fileSizeKB} KB`;

    // Save document record
    const { data: doc, error: docError } = await supabaseAdmin
      .from('documents')
      .insert({
        client_id,
        user_id: req.user.id,
        filename: req.file.originalname,
        file_url: urlData.publicUrl,
        doc_type,
        size: sizeLabel,
        status: 'pending',
        storage_path: uniqueName,
      })
      .select()
      .single();

    if (docError) throw docError;

    // Update client docs_count
    await supabaseAdmin.rpc('increment_docs_count', { client_row_id: client_id });

    // Log activity
    await supabaseAdmin.from('activity_log').insert({
      user_id: req.user.id,
      action: 'document_uploaded',
      description: `Uploaded ${req.file.originalname} for ${client.name}`,
    });

    return res.status(201).json({ success: true, data: { document: doc } });
  } catch (err) {
    console.error('[POST /documents/upload]', err.message);
    return res.status(500).json({ success: false, error: 'Upload failed. Please try again.' });
  }
});

// ── GET /api/documents/:id ────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const { data: doc, error } = await supabaseAdmin
      .from('documents')
      .select('*, clients(name, phone, gstin)')
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .single();

    if (error || !doc) {
      return res.status(404).json({ success: false, error: 'Document not found.' });
    }

    return res.json({ success: true, data: { document: doc } });
  } catch (err) {
    console.error('[GET /documents/:id]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch document.' });
  }
});

// ── DELETE /api/documents/:id ─────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const { data: doc } = await supabaseAdmin
      .from('documents')
      .select('id, filename, storage_path, client_id')
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .single();

    if (!doc) {
      return res.status(404).json({ success: false, error: 'Document not found.' });
    }

    // Delete from Supabase Storage
    if (doc.storage_path) {
      const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'docdak-documents';
      await supabaseAdmin.storage.from(bucket).remove([doc.storage_path]);
    }

    // Delete record
    const { error } = await supabaseAdmin
      .from('documents')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.id);

    if (error) throw error;

    // Decrement docs_count
    await supabaseAdmin.rpc('decrement_docs_count', { client_row_id: doc.client_id });

    return res.json({ success: true, message: `"${doc.filename}" deleted.` });
  } catch (err) {
    console.error('[DELETE /documents/:id]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete document.' });
  }
});

module.exports = router;
