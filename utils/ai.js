/**
 * AI Utility — Gemini API for GST Bill Conversion
 *
 * Requires env var:
 *   GEMINI_API_KEY=your_key_here
 *
 * Input : raw OCR text string
 * Output: structured GST bill as a clean formatted string
 */

const https = require('https');

const GEMINI_MODEL = 'gemini-2.0-flash';

// ── GEMINI BILL CONVERSION ────────────────────────────────
async function convertToGSTBill(text) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set in environment variables.');
  }

  const prompt = `Convert the following OCR text into a structured GST bill format with:
- Business Name
- GST Number
- Invoice Number
- Date
- Items (table format)
- Total Amount

OCR TEXT:
${text}`;

  const requestBody = JSON.stringify({
    contents: [
      {
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1024,
    },
  });

  const result = await new Promise((resolve, reject) => {
    const path = `/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

    const options = {
      hostname: 'generativelanguage.googleapis.com',
      path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(requestBody),
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);

          // Surface API-level errors (bad key, quota, etc.)
          if (parsed.error) {
            return reject(new Error(`Gemini API error: ${parsed.error.message}`));
          }

          const candidate = parsed.candidates && parsed.candidates[0];
          if (!candidate) {
            return reject(new Error('No candidates returned from Gemini API.'));
          }

          // Check for safety / finish reason issues
          if (candidate.finishReason === 'SAFETY') {
            return reject(new Error('Gemini blocked the response due to safety filters.'));
          }

          const parts = candidate.content && candidate.content.parts;
          if (!parts || parts.length === 0) {
            return reject(new Error('Empty content parts in Gemini response.'));
          }

          const billText = parts.map((p) => p.text || '').join('').trim();
          resolve(billText);
        } catch (parseErr) {
          reject(new Error(`Failed to parse Gemini API response: ${parseErr.message}`));
        }
      });
    });

    req.on('error', (err) => reject(new Error(`Gemini API request failed: ${err.message}`)));
    req.write(requestBody);
    req.end();
  });

  return result;
}

// ── FALLBACK FORMATTER ────────────────────────────────────
// Used when Gemini API call fails — returns a minimal structured text
function fallbackFormat(rawText) {
  const date = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return `GST BILL (Auto-formatted)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Date     : ${date}
Status   : AI conversion unavailable — raw text below
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${rawText}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
}

module.exports = { convertToGSTBill, fallbackFormat };
