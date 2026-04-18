/**
 * OCR Utility — Real Google Vision API (REST)
 *
 * Requires env var:
 *   GOOGLE_VISION_API_KEY=your_key_here
 *
 * Accepts an image buffer (jpg/png), base64-encodes it,
 * calls Vision TEXT_DETECTION, and returns plain text.
 */
/*
const https = require('https');

// ── REAL GOOGLE VISION OCR ────────────────────────────────
async function extractTextFromImage(imageBuffer) {
  const apiKey = process.env.GOOGLE_VISION_API_KEY;

  if (!apiKey) {
    throw new Error('GOOGLE_VISION_API_KEY is not set in environment variables.');
  }

  // Validate buffer — catches the most common crash: multer memoryStorage not enabled
  if (!imageBuffer) {
    throw new Error('No image buffer received — req.file.buffer is undefined. Check multer uses memoryStorage.');
  }
  if (!Buffer.isBuffer(imageBuffer)) {
    throw new Error('imageBuffer is not a Buffer. Got: ' + typeof imageBuffer);
  }
  if (imageBuffer.length === 0) {
    throw new Error('Image buffer is empty (0 bytes).');
  }

  console.log('[OCR] Image buffer received:', imageBuffer.length, 'bytes');

  const base64Image = imageBuffer.toString('base64');
  console.log('[OCR] Calling Google Vision API...');

  const requestBody = JSON.stringify({
    requests: [
      {
        image: { content: base64Image },
        features: [{ type: 'TEXT_DETECTION', maxResults: 1 }],
      },
    ],
  });

  const text = await new Promise((resolve, reject) => {
    const options = {
      hostname: 'vision.googleapis.com',
      path: `/v1/images:annotate?key=${apiKey}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(requestBody),
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      console.log('[OCR] Vision API HTTP status:', res.statusCode);
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);

          // API-level errors (invalid key, billing disabled, etc.)
          if (parsed.error) {
            console.error('[OCR] API-level error:', JSON.stringify(parsed.error));
            return reject(new Error(`Vision API error [${parsed.error.code}]: ${parsed.error.message}`));
          }

          const response = parsed.responses && parsed.responses[0];
          if (!response) {
            return reject(new Error('Empty responses array from Vision API.'));
          }

          // Per-request errors (quota exceeded, bad image format, etc.)
          if (response.error) {
            console.error('[OCR] Request-level error:', JSON.stringify(response.error));
            return reject(new Error(`Vision request error [${response.error.code}]: ${response.error.message}`));
          }

          // fullTextAnnotation is better for multi-line documents
          const annotation = response.fullTextAnnotation ||
            (response.textAnnotations && response.textAnnotations[0]);
          const extractedText = annotation
            ? (annotation.text || annotation.description || '')
            : '';

          if (!extractedText) {
            console.warn('[OCR] No text found — image may be blank or unreadable.');
          } else {
            console.log('[OCR] Extracted', extractedText.split(/\s+/).filter(Boolean).length, 'words');
          }

          resolve(extractedText.trim());
        } catch (parseErr) {
          console.error('[OCR] Failed to parse response:', data.substring(0, 200));
          reject(new Error(`Failed to parse Vision API response: ${parseErr.message}`));
        }
      });
    });

    req.on('error', (err) => {
      console.error('[OCR] HTTPS network error:', err.message);
      reject(new Error(`Vision API network error: ${err.message}`));
    });

    req.write(requestBody);
    req.end();
  });

  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;

  return { text, confidence: 0.95, words };
}

// ── CLEAN BILL FORMATTER (kept for legacy /convert route) ─
function formatCleanBill(rawText) {
  const lines = rawText.split('\n').filter((l) => l.trim());
  const date = new Date().toLocaleDateString('en-IN', {
    day: '2-digit', month: 'long', year: 'numeric',
  });
  const billNo = 'AUTO-' + Math.floor(1000 + Math.random() * 9000);
  const customer = lines[0] || 'Unknown Customer';
  const items = [];
  let total = 0;

  lines.forEach((line) => {
    const match = line.match(/^(\d+)\s+(.+?)\s+[@₹]?\s*(\d+)/);
    if (match) {
      const qty = parseInt(match[1]);
      const item = match[2].trim();
      const rate = parseInt(match[3]);
      const amount = qty * rate;
      total += amount;
      items.push({ qty, item, rate, amount });
    }
  });

  if (items.length === 0) {
    const totalMatch = rawText.match(/total\s*[:\-]?\s*₹?\s*(\d+)/i);
    if (totalMatch) total = parseInt(totalMatch[1]);
  }

  const sep = '━'.repeat(30);
  let bill = `PURCHASE BILL\n${sep}\n`;
  bill += `Customer : ${customer}\nDate     : ${date}\nBill No  : ${billNo}\n${sep}\n`;

  if (items.length > 0) {
    bill += `Qty  Item                Rate     Amt\n`;
    items.forEach((i) => {
      bill += `${String(i.qty).padStart(3)}  ${i.item.substring(0,16).padEnd(16)}  ₹${String(i.rate).padStart(4)}  ₹${String(i.amount).padStart(5)}\n`;
    });
  } else {
    bill += rawText.split('\n').slice(1).join('\n') + '\n';
  }

  bill += `${sep}\n${'TOTAL'.padStart(24)} ₹${String(total).padStart(6)}\n${sep}`;
  return { bill, total, billNo, date, customer, itemCount: items.length };
}

module.exports = { extractTextFromImage, formatCleanBill };
*/

/**
 * OCR Utility — TEMP (NO GOOGLE API, TEST MODE)
 * 
 * Google Vision disabled for now (no billing required)
 * Returns dummy extracted text for testing full flow
 */

// ── TEMP OCR (FAKE FOR TESTING) ───────────────────────────
async function extractTextFromImage(imageBuffer) {

  // Basic validation (crash avoid)
  if (!imageBuffer) {
    throw new Error('No image buffer received');
  }

  console.log('[OCR] TEMP MODE: Skipping Google Vision API');
  console.log('[OCR] Returning dummy extracted text...');

  const fakeText = `
  Ramesh Shah & Co
  GSTIN: 24AABCS1429B1Z2
  Invoice No: INV-2024-001
  Date: 01-04-2026

  2 Cement Bag 350
  1 Steel Rod 500

  Total: 1200
  `;

  return {
    text: fakeText.trim(),
    confidence: 0.90,
    words: fakeText.split(/\s+/).length
  };
}

// ── CLEAN BILL FORMATTER (UNCHANGED) ─────────────────────
function formatCleanBill(rawText) {
  const lines = rawText.split('\n').filter((l) => l.trim());
  const date = new Date().toLocaleDateString('en-IN', {
    day: '2-digit', month: 'long', year: 'numeric',
  });
  const billNo = 'AUTO-' + Math.floor(1000 + Math.random() * 9000);
  const customer = lines[0] || 'Unknown Customer';
  const items = [];
  let total = 0;

  lines.forEach((line) => {
    const match = line.match(/^(\d+)\s+(.+?)\s+[@₹]?\s*(\d+)/);
    if (match) {
      const qty = parseInt(match[1]);
      const item = match[2].trim();
      const rate = parseInt(match[3]);
      const amount = qty * rate;
      total += amount;
      items.push({ qty, item, rate, amount });
    }
  });

  if (items.length === 0) {
    const totalMatch = rawText.match(/total\s*[:\-]?\s*₹?\s*(\d+)/i);
    if (totalMatch) total = parseInt(totalMatch[1]);
  }

  const sep = '━'.repeat(30);
  let bill = `PURCHASE BILL\n${sep}\n`;
  bill += `Customer : ${customer}\nDate     : ${date}\nBill No  : ${billNo}\n${sep}\n`;

  if (items.length > 0) {
    bill += `Qty  Item                Rate     Amt\n`;
    items.forEach((i) => {
      bill += `${String(i.qty).padStart(3)}  ${i.item.substring(0,16).padEnd(16)}  ₹${String(i.rate).padStart(4)}  ₹${String(i.amount).padStart(5)}\n`;
    });
  } else {
    bill += rawText.split('\n').slice(1).join('\n') + '\n';
  }

  bill += `${sep}\n${'TOTAL'.padStart(24)} ₹${String(total).padStart(6)}\n${sep}`;
  return { bill, total, billNo, date, customer, itemCount: items.length };
}

module.exports = { extractTextFromImage, formatCleanBill };