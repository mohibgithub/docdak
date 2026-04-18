/**
 * WhatsApp Utility — Mock Twilio Integration
 *
 * To use real Twilio:
 * 1. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN in .env
 * 2. Uncomment the real implementation below
 */

// ── MOCK WHATSAPP ─────────────────────────────────────────
async function sendWhatsAppMessage(to, message) {
  console.log(`[WhatsApp MOCK] → ${to}`);
  console.log(`[WhatsApp MOCK] Message: ${message}`);

  // Simulate network delay
  await new Promise(resolve => setTimeout(resolve, 300));

  return {
    sid: 'MOCK_' + Math.random().toString(36).substring(2, 14).toUpperCase(),
    status: 'sent',
    to,
    body: message,
    dateSent: new Date().toISOString(),
  };
}

// ── REAL TWILIO (uncomment to use) ───────────────────────
/*
const twilio = require('twilio');
const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

async function sendWhatsAppMessage(to, message) {
  const msg = await client.messages.create({
    from: process.env.TWILIO_WHATSAPP_FROM,
    to: `whatsapp:${to}`,
    body: message,
  });
  return { sid: msg.sid, status: msg.status, to: msg.to, body: msg.body, dateSent: msg.dateSent };
}
*/

// ── MESSAGE TEMPLATES ─────────────────────────────────────
function buildReminderMessage(clientName, caName, firmName, pendingDocs) {
  return `Hi ${clientName} 👋

This is a reminder from *${caName}* at *${firmName}*.

📄 We are still awaiting the following documents from you:
${pendingDocs.map(d => `• ${d}`).join('\n')}

Please WhatsApp them to this number at your earliest convenience.

Thank you!
— DocDak powered by ${firmName}`;
}

function buildWelcomeMessage(clientName, firmName, waNumber) {
  return `Hi ${clientName} 👋

You've been added as a client of *${firmName}* on DocDak.

📱 To send us documents, simply WhatsApp them to:
*${waNumber}*

We accept: GST Invoices, PAN Cards, Bank Statements, TDS Certificates, and more.

Thank you!`;
}

function buildConfirmationMessage(filename, clientName) {
  return `✅ Document received!

Hi ${clientName}, we received your document:
📎 *${filename}*

It has been filed and is being processed. We'll notify you if anything else is needed.

— DocDak`;
}

module.exports = {
  sendWhatsAppMessage,
  buildReminderMessage,
  buildWelcomeMessage,
  buildConfirmationMessage,
};
