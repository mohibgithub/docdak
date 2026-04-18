/**
 * utils/pdf.js — DocDak PDF Generator
 *
 * Uses pdf-lib (already in package.json) to create a professional
 * A4 PDF from clean bill text.
 *
 * Exported functions:
 *   generateBillPDF(billText, options?) → Promise<Buffer>
 */

const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');

// ── CONSTANTS ─────────────────────────────────────────────
const PAGE_W  = 595;   // A4 width  (points)
const PAGE_H  = 842;   // A4 height (points)
const MARGIN  = 44;    // left / right margin
const HEADER_H = 72;   // blue header bar height
const FOOTER_H = 44;   // light footer bar height
const LINE_H   = 18;   // normal line height
const BLUE     = rgb(0, 91 / 255, 191 / 255);   // #005bbf
const GREEN    = rgb(0, 109 / 255, 47 / 255);   // #006d2f
const BLACK    = rgb(0.1,  0.11, 0.11);
const GRAY     = rgb(0.25, 0.28, 0.33);
const LGRAY    = rgb(0.55, 0.58, 0.62);
const LIGHT    = rgb(0.97, 0.97, 0.97);
const WHITE    = rgb(1, 1, 1);

/**
 * Sanitise a string so pdf-lib (WinAnsi) won't crash on
 * non-latin characters (₹, ━, Unicode arrows, etc.)
 */
function sanitise(str) {
  if (!str) return '';
  return String(str)
    .replace(/₹/g,  'Rs.')
    .replace(/[━─]+/g, '-'.repeat(36))   // box-drawing → dashes
    .replace(/[^\x00-\xFF]/g, '?');       // anything still outside latin-1 → ?
}

/**
 * Wrap a long string into lines that fit within maxWidth at given font size.
 */
async function wrapText(text, font, size, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? current + ' ' + word : word;
    const w = font.widthOfTextAtSize(test, size);
    if (w > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * generateBillPDF
 * @param {string} billText   - The clean bill text (multi-line string)
 * @param {object} options    - { companyName, title }
 * @returns {Promise<Buffer>} - PDF bytes as a Node Buffer
 */
async function generateBillPDF(billText, options = {}) {
  const {
    companyName = 'DocDak',
    title       = 'Digital Receipt',
  } = options;

  if (!billText || typeof billText !== 'string') {
    throw new Error('generateBillPDF: billText must be a non-empty string.');
  }

  // ── CREATE DOCUMENT ──────────────────────────────────────
  const pdfDoc = await PDFDocument.create();
  const page   = pdfDoc.addPage([PAGE_W, PAGE_H]);

  const fontReg  = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  // ── HEADER BAR ───────────────────────────────────────────
  page.drawRectangle({ x: 0, y: PAGE_H - HEADER_H, width: PAGE_W, height: HEADER_H, color: BLUE });

  page.drawText(sanitise(companyName), {
    x: MARGIN, y: PAGE_H - 44,
    size: 22, font: fontBold, color: WHITE,
  });
  page.drawText(sanitise(title), {
    x: MARGIN, y: PAGE_H - 62,
    size: 10, font: fontReg, color: rgb(1, 1, 1),
  });

  const dateStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit', month: 'long', year: 'numeric',
  });
  const dateW = fontReg.widthOfTextAtSize(dateStr, 10);
  page.drawText(sanitise(dateStr), {
    x: PAGE_W - MARGIN - dateW, y: PAGE_H - 44,
    size: 10, font: fontReg, color: rgb(1, 1, 1),
  });

  // ── CONTENT AREA ─────────────────────────────────────────
  const contentMaxW = PAGE_W - MARGIN * 2;
  let y = PAGE_H - HEADER_H - 24;   // start below header

  const rawLines = billText.split('\n');

  for (const rawLine of rawLines) {
    // Stop before footer zone
    if (y < FOOTER_H + 20) break;

    const line = sanitise(rawLine);

    // ── blank line → small gap
    if (!line.trim()) {
      y -= 8;
      continue;
    }

    // ── separator line (--- or ===)
    if (/^[-=]{3,}/.test(line.trim())) {
      page.drawLine({
        start: { x: MARGIN, y: y + 4 },
        end:   { x: PAGE_W - MARGIN, y: y + 4 },
        thickness: 0.5,
        color: rgb(0.8, 0.82, 0.85),
      });
      y -= 10;
      continue;
    }

    // ── TOTAL row → highlighted
    if (/total/i.test(line)) {
      if (y - LINE_H - 8 > FOOTER_H + 20) {
        page.drawRectangle({
          x: MARGIN - 4, y: y - 6,
          width: contentMaxW + 8, height: LINE_H + 8,
          color: LIGHT,
        });
      }
      page.drawText(line.trim(), {
        x: MARGIN, y,
        size: 12, font: fontBold, color: BLACK,
      });
      y -= LINE_H + 8;
      continue;
    }

    // ── document title / heading (PURCHASE BILL, INVOICE, etc.)
    if (/^(PURCHASE|INVOICE|TAX|GST BILL|DIGITAL RECEIPT)/i.test(line.trim())) {
      page.drawText(line.trim(), {
        x: MARGIN, y,
        size: 14, font: fontBold, color: BLUE,
      });
      y -= LINE_H + 6;
      continue;
    }

    // ── key : value pair
    if (line.includes(':')) {
      const colonIdx = line.indexOf(':');
      const key = line.substring(0, colonIdx).trim();
      const val = line.substring(colonIdx + 1).trim();

      page.drawText(key + ':', {
        x: MARGIN, y,
        size: 10, font: fontBold, color: GRAY,
      });

      if (val) {
        // Wrap value if it's long
        const valX = MARGIN + 130;
        const valMaxW = contentMaxW - 130;
        const wrappedVal = await wrapText(val, fontReg, 10, valMaxW);
        for (let i = 0; i < wrappedVal.length; i++) {
          if (y - (i * LINE_H) < FOOTER_H + 20) break;
          page.drawText(wrappedVal[i], {
            x: valX, y: y - (i * LINE_H),
            size: 10, font: fontReg, color: BLACK,
          });
        }
        y -= Math.max(1, wrappedVal.length) * LINE_H;
      } else {
        y -= LINE_H;
      }
      continue;
    }

    // ── default: monospace line (item rows, etc.) — wrap if needed
    const wrappedLines = await wrapText(line.trim(), fontMono, 10, contentMaxW);
    for (let i = 0; i < wrappedLines.length; i++) {
      if (y - (i * LINE_H) < FOOTER_H + 20) break;
      page.drawText(wrappedLines[i], {
        x: MARGIN, y: y - (i * LINE_H),
        size: 10, font: fontMono, color: BLACK,
      });
    }
    y -= Math.max(1, wrappedLines.length) * LINE_H;
  }

  // ── FOOTER BAR ───────────────────────────────────────────
  page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: FOOTER_H, color: LIGHT });

  page.drawText('Generated by DocDak  |  docdak.in  |  Ahmedabad, India', {
    x: MARGIN, y: 14,
    size: 9, font: fontReg, color: LGRAY,
  });

  const yr = `\u00A9 ${new Date().getFullYear()} DocDak`;
  const yrW = fontReg.widthOfTextAtSize(yr, 9);
  page.drawText(yr, {
    x: PAGE_W - MARGIN - yrW, y: 14,
    size: 9, font: fontReg, color: LGRAY,
  });

  // ── SAVE ─────────────────────────────────────────────────
  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

module.exports = { generateBillPDF };
