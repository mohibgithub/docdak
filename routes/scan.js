/**
 * routes/scan.js
 *
 * POST /api/scan/ocr           multipart image  → OCR text (JSON)
 * POST /api/scan/convert       { raw_text }     → clean bill (JSON)
 * POST /api/scan/download-pdf  { text }         → PDF binary stream (browser download)
 * POST /api/scan/save-pdf      { clean_bill, client_id } → save to Supabase + JSON
 *
 * New in v2:
 *  - Feature 1: /save-pdf returns whatsapp_url for the client
 *  - Feature 3: Free plan capped at FREE_SCAN_LIMIT scans
 *  - Feature 4: PDF filename = ClientName_DD-MM-YYYY.pdf
 */

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { supabaseAdmin }             = require('../utils/supabase');
const authMiddleware                = require('../middleware/auth');
const { upload, handleUploadError } = require('../middleware/upload');
const { extractTextFromImage, formatCleanBill } = require('../utils/ocr');
const { convertToGSTBill, fallbackFormat }      = require('../utils/ai');
const { generateBillPDF }           = require('../utils/pdf');

const router = express.Router();

// ── CONSTANTS ─────────────────────────────────────────────
const FREE_SCAN_LIMIT = 3;   // max OCR scans for free plan users

// All scan routes require a valid JWT
router.use(authMiddleware);

// ── Non-fatal activity logger ─────────────────────────────
async function log(userId, action, description) {
  try {
    await supabaseAdmin.from('activity_log').insert({ user_id: userId, action, description });
  } catch (e) {
    console.warn('[activity_log] non-fatal:', e.message);
  }
}

// ── WhatsApp share URL builder ────────────────────────────
// phone: any format (9876543210, +919876543210, etc.)
// pdfUrl: public URL of the PDF
// clientName: optional name for personalisation
function buildWhatsAppUrl(phone, pdfUrl, clientName) {
  // Strip everything except digits
  const digits = String(phone || '').replace(/\D/g, '');
  // Ensure 91 country code
  const e164 = digits.startsWith('91') ? digits : '91' + digits;
  const name  = clientName ? `, ${clientName}` : '';
  const msg   = `Hello${name}! Your GST bill is ready. Please find the PDF here: ${pdfUrl}`;
  return `https://wa.me/${e164}?text=${encodeURIComponent(msg)}`;
}

// ── Clean filename from client name + date ────────────────
function buildPdfFilename(clientName) {
  const today = new Date().toLocaleDateString('en-IN', {
    day:   '2-digit',
    month: '2-digit',
    year:  'numeric',
  }).replace(/\//g, '-');                         // "01-04-2026"

  const safe = (clientName || 'bill')
    .replace(/[^a-z0-9 ]/gi, '')                 // strip special chars
    .trim()
    .replace(/\s+/g, '_')                         // spaces → underscores
    .substring(0, 40);                            // max 40 chars

  return `${safe}_${today}`;                      // e.g. "RameshShah_01-04-2026"
}

// ════════════════════════════════════════════════════════
// POST /api/scan/ocr
// Feature 3: check + enforce free plan scan limit
// ════════════════════════════════════════════════════════
router.post('/ocr', upload.single('file'), handleUploadError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded.' });
    }
    if (!req.file.buffer || req.file.buffer.length === 0) {
      return res.status(500).json({ success: false, error: 'File buffer empty — check multer config.' });
    }

    // ── Feature 3: Usage limit check ────────────────────
    if (req.user.plan === 'free') {
      const currentCount = req.user.scan_count || 0;
      if (currentCount >= FREE_SCAN_LIMIT) {
        return res.status(403).json({
          success:    false,
          error:      `Free plan limit reached (${FREE_SCAN_LIMIT} scans). Upgrade to Pro for unlimited scans.`,
          limit_hit:  true,
          plan:       'free',
          scan_count: currentCount,
        });
      }
    }

    console.log('[/ocr] file:', req.file.originalname, req.file.buffer.length, 'bytes',
      '| user plan:', req.user.plan, '| scans used:', req.user.scan_count || 0);

    let ocrResult;
    try {
      ocrResult = await extractTextFromImage(req.file.buffer);
    } catch (e) {
      console.error('[/ocr] OCR error:', e.message);
      return res.status(500).json({ success: false, error: 'OCR failed: ' + e.message });
    }

    const { text, confidence, words } = ocrResult;
    if (!text || !text.trim()) {
      return res.status(422).json({ success: false, error: 'No text detected — try a clearer image.' });
    }

    // ── Feature 3: Increment scan count in DB ───────────
    let newScanCount = (req.user.scan_count || 0) + 1;
    try {
      const { data: countData } = await supabaseAdmin.rpc('increment_scan_count', {
        user_row_id: req.user.id,
      });
      if (countData !== null && countData !== undefined) newScanCount = countData;
    } catch (e) {
      console.warn('[/ocr] scan_count increment failed (non-fatal):', e.message);
    }

    await log(req.user.id, 'ocr_scan',
      `Scanned ${req.file.originalname} — ${words} words (scan #${newScanCount})`);

    return res.json({
      success: true,
      data: {
        raw_text:   text,
        confidence,
        word_count: words,
        filename:   req.file.originalname,
        // Let frontend know how many scans remain on free plan
        usage: {
          plan:        req.user.plan,
          scan_count:  newScanCount,
          scan_limit:  req.user.plan === 'free' ? FREE_SCAN_LIMIT : null,
          scans_left:  req.user.plan === 'free' ? Math.max(0, FREE_SCAN_LIMIT - newScanCount) : null,
        },
      },
    });

  } catch (err) {
    console.error('[/ocr] unexpected:', err.message, err.stack);
    return res.status(500).json({ success: false, error: 'OCR failed.' });
  }
});

// ════════════════════════════════════════════════════════
// POST /api/scan/convert
// ════════════════════════════════════════════════════════
router.post('/convert', async (req, res) => {
  try {
    const { raw_text } = req.body;
    if (!raw_text || raw_text.trim().length < 5) {
      return res.status(400).json({ success: false, error: 'raw_text is required.' });
    }

    let cleanBill;
    let usedFallback = false;
    try {
      cleanBill = await convertToGSTBill(raw_text);
    } catch (e) {
      console.error('[/convert] Gemini error:', e.message);
      cleanBill    = fallbackFormat(raw_text);
      usedFallback = true;
    }

    await log(req.user.id, 'bill_converted', usedFallback ? 'fallback formatter' : 'Gemini AI');

    return res.json({
      success: true,
      data: { clean_bill: cleanBill, meta: { used_fallback: usedFallback } },
    });
  } catch (err) {
    console.error('[/convert] unexpected:', err.message);
    return res.status(500).json({ success: false, error: 'Conversion failed.' });
  }
});

// ════════════════════════════════════════════════════════
// POST /api/scan/download-pdf
//
// Accepts  : JSON { text, client_name? }
// Returns  : application/pdf binary → browser downloads directly
//
// Feature 4: filename = ClientName_DD-MM-YYYY.pdf
// ════════════════════════════════════════════════════════
router.post('/download-pdf', async (req, res) => {
  try {
    const { text, client_name } = req.body;

    if (!text || !text.trim()) {
      return res.status(400).json({ success: false, error: 'text is required.' });
    }

    console.log('[/download-pdf] generating, text length:', text.length,
      '| client_name:', client_name || '(none)');

    let pdfBuffer;
    try {
      pdfBuffer = await generateBillPDF(text, {
        companyName: req.user.firm_name || 'DocDak',
        title:       'Digital Receipt',
      });
    } catch (e) {
      console.error('[/download-pdf] pdf-lib error:', e.message);
      return res.status(500).json({ success: false, error: 'PDF generation failed: ' + e.message });
    }

    // Feature 4: smart filename
    const safeFilename = buildPdfFilename(client_name || req.user.firm_name) + '.pdf';
    console.log('[/download-pdf] PDF ready,', pdfBuffer.length, 'bytes → filename:', safeFilename);

    res.setHeader('Content-Type',        'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Content-Length',      pdfBuffer.length);
    res.setHeader('Cache-Control',       'no-cache, no-store');

    await log(req.user.id, 'pdf_downloaded', `Downloaded: ${safeFilename}`);
    return res.end(pdfBuffer);

  } catch (err) {
    console.error('[/download-pdf] unexpected:', err.message, err.stack);
    if (!res.headersSent) {
      return res.status(500).json({ success: false, error: 'PDF download failed.' });
    }
  }
});

// ════════════════════════════════════════════════════════
// POST /api/scan/save-pdf
//
// Accepts  : JSON { clean_bill, client_id?, bill_no? }
// Returns  : JSON { pdf_url, filename, size_bytes, whatsapp_url? }
//
// Feature 1: Returns whatsapp_url if client has a phone number
// Feature 4: Filename = ClientName_DD-MM-YYYY.pdf
// ════════════════════════════════════════════════════════
router.post('/save-pdf', async (req, res) => {
  try {
    const { clean_bill, client_id, bill_no } = req.body;

    if (!clean_bill || !clean_bill.trim()) {
      return res.status(400).json({ success: false, error: 'clean_bill is required.' });
    }

    // Fetch client details for name + phone (needed for filename + WhatsApp URL)
    let clientName  = null;
    let clientPhone = null;
    if (client_id) {
      try {
        const { data: cl } = await supabaseAdmin
          .from('clients')
          .select('name, phone')
          .eq('id', client_id)
          .eq('user_id', req.user.id)
          .single();
        if (cl) {
          clientName  = cl.name;
          clientPhone = cl.phone;
        }
      } catch (e) {
        console.warn('[/save-pdf] could not fetch client (non-fatal):', e.message);
      }
    }

    let pdfBuffer;
    try {
      pdfBuffer = await generateBillPDF(clean_bill, {
        companyName: req.user.firm_name || 'DocDak',
      });
    } catch (e) {
      console.error('[/save-pdf] pdf-lib error:', e.message);
      return res.status(500).json({ success: false, error: 'PDF generation failed: ' + e.message });
    }

    // Feature 4: smart filename
    const fileBase = bill_no || buildPdfFilename(clientName || req.user.firm_name);
    const bucket   = process.env.SUPABASE_STORAGE_BUCKET || 'docdak-documents';
    const fileName = `pdfs/${req.user.id}/${fileBase}.pdf`;

    const { error: storageErr } = await supabaseAdmin
      .storage.from(bucket)
      .upload(fileName, pdfBuffer, { contentType: 'application/pdf', upsert: true });

    if (storageErr) {
      console.error('[/save-pdf] storage error:', storageErr.message);
      return res.status(500).json({ success: false, error: 'Storage upload failed.' });
    }

    const { data: urlData } = supabaseAdmin.storage.from(bucket).getPublicUrl(fileName);
    const pdfUrl = urlData.publicUrl;

    // Save document record and increment client docs_count
    if (client_id) {
      try {
        await supabaseAdmin.from('documents').insert({
          client_id,
          user_id:         req.user.id,
          filename:        `${fileBase}.pdf`,
          file_url:        pdfUrl,
          doc_type:        'GST Invoice',
          size:            `${(pdfBuffer.length / 1024).toFixed(0)} KB`,
          status:          'processed',
          storage_path:    fileName,
          clean_bill_text: clean_bill,
        });
        await supabaseAdmin.rpc('increment_docs_count', { client_row_id: client_id });
      } catch (dbErr) {
        console.warn('[/save-pdf] doc record (non-fatal):', dbErr.message);
      }
    }

    await log(req.user.id, 'pdf_generated', `Saved: ${fileBase}.pdf`);

    // Feature 1: build WhatsApp share URL if we have a client phone
    let whatsappUrl = null;
    if (clientPhone) {
      whatsappUrl = buildWhatsAppUrl(clientPhone, pdfUrl, clientName);
    }

    return res.json({
      success: true,
      data: {
        pdf_url:       pdfUrl,
        filename:      `${fileBase}.pdf`,
        size_bytes:    pdfBuffer.length,
        client_name:   clientName,
        client_phone:  clientPhone,
        whatsapp_url:  whatsappUrl,   // null when no client_id or no phone
      },
    });

  } catch (err) {
    console.error('[/save-pdf] unexpected:', err.message);
    return res.status(500).json({ success: false, error: 'Save failed.' });
  }
});

module.exports = router;
