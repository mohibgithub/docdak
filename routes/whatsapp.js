const express = require('express');
const { supabaseAdmin } = require('../utils/supabase');
const authMiddleware = require('../middleware/auth');
const {
  sendWhatsAppMessage,
  buildReminderMessage,
  buildWelcomeMessage,
  buildConfirmationMessage,
} = require('../utils/whatsapp');

const router = express.Router();

// ── POST /api/whatsapp/webhook ────────────────────────────
// Receives incoming WhatsApp messages from Twilio (no auth — public endpoint)
router.post('/webhook', async (req, res) => {
  try {
    const { From, Body, MediaUrl0, MediaContentType0, NumMedia } = req.body;

    if (!From) {
      return res.status(400).send('<Response></Response>');
    }

    // Normalize phone: "whatsapp:+919876543210" → "9876543210"
    const phone = From.replace('whatsapp:', '').replace(/^\+91/, '').trim();
    const messageBody = (Body || '').trim();
    const hasMedia = parseInt(NumMedia || '0') > 0;

    console.log(`[WhatsApp Webhook] From: ${phone}, Media: ${hasMedia}, Body: "${messageBody}"`);

    // Find client by phone number
    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('id, name, user_id, users(name, firm_name)')
      .eq('phone', phone)
      .single();

    if (!client) {
      console.log(`[WhatsApp] Unknown sender: ${phone}`);
      // Send helpful reply
      await sendWhatsAppMessage(From, `Hi! This number is managed by DocDak. Please contact your CA for assistance.`);
      return res.status(200).send('<Response></Response>');
    }

    // Handle media (document received)
    if (hasMedia && MediaUrl0) {
      const docType = detectDocTypeFromMedia(MediaContentType0, messageBody);
      const filename = `whatsapp_${Date.now()}.${getExtFromMime(MediaContentType0)}`;

      // Save document record (we store the Twilio media URL for now)
      await supabaseAdmin.from('documents').insert({
        client_id: client.id,
        user_id: client.user_id,
        filename,
        file_url: MediaUrl0,
        doc_type: docType,
        size: 'Unknown',
        status: 'pending',
      });

      // Update docs_count
      await supabaseAdmin.rpc('increment_docs_count', { client_row_id: client.id });

      // Log activity
      await supabaseAdmin.from('activity_log').insert({
        user_id: client.user_id,
        action: 'whatsapp_doc_received',
        description: `${client.name} sent ${docType} via WhatsApp`,
      });

      // Send confirmation back to client
      const confirmMsg = buildConfirmationMessage(filename, client.name);
      await sendWhatsAppMessage(From, confirmMsg);

      console.log(`[WhatsApp] Document received from ${client.name}: ${filename}`);
    } else if (messageBody) {
      // Text message — log it
      await supabaseAdmin.from('activity_log').insert({
        user_id: client.user_id,
        action: 'whatsapp_message',
        description: `${client.name} sent message: "${messageBody.substring(0, 100)}"`,
      });

      // Auto-reply
      await sendWhatsAppMessage(From, `Hi ${client.name}! To send documents, please attach the file to this chat. Your CA will be notified. Thank you!`);
    }

    // Twilio expects a TwiML response
    return res.status(200).set('Content-Type', 'text/xml').send('<Response></Response>');
  } catch (err) {
    console.error('[POST /whatsapp/webhook]', err.message);
    return res.status(500).set('Content-Type', 'text/xml').send('<Response></Response>');
  }
});

// ── POST /api/whatsapp/send-reminder ─────────────────────
router.post('/send-reminder', authMiddleware, async (req, res) => {
  try {
    const { client_id, pending_docs } = req.body;

    if (!client_id) {
      return res.status(400).json({ success: false, error: 'client_id is required.' });
    }

    // Fetch client
    const { data: client, error: clientError } = await supabaseAdmin
      .from('clients')
      .select('id, name, phone')
      .eq('id', client_id)
      .eq('user_id', req.user.id)
      .single();

    if (clientError || !client) {
      return res.status(404).json({ success: false, error: 'Client not found.' });
    }

    const docsToRequest = pending_docs || ['GST Invoices', 'Bank Statements', 'TDS Certificates'];

    const message = buildReminderMessage(
      client.name,
      req.user.name,
      req.user.firm_name || 'our firm',
      docsToRequest
    );

    const result = await sendWhatsAppMessage(`+91${client.phone}`, message);

    // Log activity
    await supabaseAdmin.from('activity_log').insert({
      user_id: req.user.id,
      action: 'reminder_sent',
      description: `WhatsApp reminder sent to ${client.name} (${client.phone})`,
    });

    return res.json({
      success: true,
      data: {
        message_sid: result.sid,
        status: result.status,
        sent_to: client.phone,
        client_name: client.name,
      },
    });
  } catch (err) {
    console.error('[POST /whatsapp/send-reminder]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to send reminder.' });
  }
});

// ── POST /api/whatsapp/send-welcome ──────────────────────
router.post('/send-welcome', authMiddleware, async (req, res) => {
  try {
    const { client_id } = req.body;

    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('id, name, phone')
      .eq('id', client_id)
      .eq('user_id', req.user.id)
      .single();

    if (!client) {
      return res.status(404).json({ success: false, error: 'Client not found.' });
    }

    const waNumber = process.env.TWILIO_WHATSAPP_FROM?.replace('whatsapp:', '') || '+91 99999 00000';
    const message = buildWelcomeMessage(client.name, req.user.firm_name || 'our firm', waNumber);
    const result = await sendWhatsAppMessage(`+91${client.phone}`, message);

    return res.json({ success: true, data: { message_sid: result.sid, status: result.status } });
  } catch (err) {
    console.error('[POST /whatsapp/send-welcome]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to send welcome message.' });
  }
});

// ── HELPERS ───────────────────────────────────────────────
function detectDocTypeFromMedia(mimeType, body = '') {
  const b = body.toLowerCase();
  if (b.includes('gst') || b.includes('invoice'))     return 'GST Invoice';
  if (b.includes('pan'))                               return 'PAN Card';
  if (b.includes('bank') || b.includes('statement'))  return 'Bank Statement';
  if (b.includes('tds') || b.includes('certificate')) return 'TDS Certificate';
  if (b.includes('aadhar') || b.includes('aadhaar'))  return 'Aadhaar';
  if (mimeType === 'application/pdf')                  return 'PDF Document';
  return 'Other';
}

function getExtFromMime(mimeType) {
  const map = { 'image/jpeg':'jpg', 'image/png':'png', 'application/pdf':'pdf', 'image/jpg':'jpg' };
  return map[mimeType] || 'jpg';
}

module.exports = router;
