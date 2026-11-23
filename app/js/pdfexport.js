'use strict';
/* ======================================================================
   PDF-Export auf den Original-Vordrucken (app/forms/*.pdf)
   Die Einträge werden mit pdf-lib direkt in die vermessenen Zellen geschrieben
   (Layout: js/forms.js). Die leeren Formularfelder der DRK-Vordrucke werden dabei
   entfernt, weil einige doppelt vergeben sind; Signatur-Feld und Dienstsiegel bleiben
   bei einseitigen Listen erhalten.
   ====================================================================== */
// Vordrucke mit vorgedrucktem ":" in der Zeitspalte (Mitte des Doppelpunkts, PDF-Punkte)
const PRINTED_COLON_X = { 'dsa-gold': 403.3 };
const PDF_LIB_URL ='https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';

function loadPdfLib() {
  if (window.PDFLib) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDF_LIB_URL;
    s.onload = resolve;
    s.onerror = () => reject(new Error('PDF-Bibliothek konnte nicht geladen werden (einmal online öffnen).'));
    document.head.appendChild(s);
  });
}

// Bei mehr Teilnehmern als Zeilen im Vordruck entstehen mehrere eigenständige Listen
// (je ein vollständiger, unveränderter Vordruck inkl. Signaturfeld/Dienstsiegel).
async function buildOriginalPdfs(ex, b) {
  await loadPdfLib();
  const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib;
  const L = FORM_LAYOUT[b.id];
  const res = await fetch(`forms/${b.id}.pdf`);
  if (!res.ok) throw new Error('Vordruck nicht gefunden.');
  const tplBytes = await res.arrayBuffer();

  const perList = L.rows.length;
  const chunks = [];
  for (let i = 0; i < ex.candidates.length; i += perList) chunks.push(ex.candidates.slice(i, i + perList));
  if (!chunks.length) chunks.push([]);

  const blobs = [];
  for (const chunk of chunks) {
    const doc = await PDFDocument.load(tplBytes, { ignoreEncryption: true });
    removeFields(doc, true);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const page = doc.getPage(0);
    const pen = makePen(page, font, rgb(0.05, 0.1, 0.45), degrees);
    if (b.family === 'dsa') fillDsa(pen, L, ex, b, chunk, bold);
    else fillDrsa(pen, L, ex, b, chunk);
    // Erhaltene Signatur-/Siegelfelder nicht neu zeichnen (pdf-lib kann deren Darstellung nicht erzeugen)
    const bytes = await doc.save({ updateFieldAppearances: false });
    blobs.push(new Blob([bytes], { type: 'application/pdf' }));
  }
  return blobs;
}

function removeFields(doc, keepSignature) {
  let form;
  try { form = doc.getForm(); } catch (e) { return; }
  const { PDFSignature, PDFButton } = window.PDFLib;
  form.getFields().forEach((f) => {
    if (keepSignature && (f instanceof PDFSignature || f instanceof PDFButton)) return;
    try { form.removeField(f); } catch (e) { /* ignorieren */ }
  });
}

// Zeichen-Hilfen: Text in Zelle einpassen, Häkchen zeichnen
function makePen(page, font, color, degrees) {
  const charset = new Set(font.getCharacterSet());
  const clean = (s) => [...String(s == null ? '' : s)].map((ch) => (charset.has(ch.codePointAt(0)) ? ch : '?')).join('');
  return {
    text(str, x0, x1, y0, y1, { size = 8, min = 4, align = 'left', f = font } = {}) {
      str = clean(str).trim();
      if (!str) return;
      const w = x1 - x0 - 7;
      let s = Math.min(size, (y1 - y0) * 0.75);
      while (s > min && f.widthOfTextAtSize(str, s) > w) s -= 0.25;
      while (str.length > 1 && f.widthOfTextAtSize(str, s) > w) str = str.slice(0, -1);
      const tw = f.widthOfTextAtSize(str, s);
      const x = align === 'center' ? x0 + (x1 - x0 - tw) / 2 : x0 + 2;
      const y = y0 + (y1 - y0 - s * 0.7) / 2;
      page.drawText(str, { x, y, size: s, font: f, color });
    },
    // Text an fester x-Position, rechts- oder linksbündig
    at(str, x, y0, y1, { size = 8, right = false } = {}) {
      str = clean(str);
      const tw = font.widthOfTextAtSize(str, size);
      page.drawText(str, { x: right ? x - tw : x, y: y0 + (y1 - y0 - size * 0.7) / 2, size, font, color });
    },
    vtext(str, x0, x1, y0, y1, size = 6) {
      str = clean(str).trim();
      if (!str) return;
      let s = Math.min(size, (x1 - x0) * 0.8);
      while (s > 3 && font.widthOfTextAtSize(str, s) > y1 - y0 - 3) s -= 0.25;
      page.drawText(str, { x: x0 + (x1 - x0 + s * 0.7) / 2, y: y0 + 1.5, size: s, font, color, rotate: degrees(90) });
    },
    check(x0, x1, y0, y1) {
      const h = Math.min(y1 - y0, x1 - x0) * 0.5;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const p1 = { x: cx - h * 0.45, y: cy }, p2 = { x: cx - h * 0.1, y: cy - h * 0.38 }, p3 = { x: cx + h * 0.5, y: cy + h * 0.42 };
      page.drawLine({ start: p1, end: p2, thickness: 1.2, color });
      page.drawLine({ start: p2, end: p3, thickness: 1.2, color });
    },
  };
}

function fillDsa(pen, L, ex, b, chunk, bold) {
  const n = b.disciplines.length;
  const [, cName, cVor] = L.cols;
  const discCols = L.cols.slice(3, 3 + n);
  const [, cDatum, cPruefer] = L.cols.slice(3 + n);
  const h = L.header;
  if (ex.nr) pen.text(ex.nr, h.nr[0], h.nr[2], h.nr[1], h.nr[3], { size: 10, align: 'center', f: bold });
  if (ex.ort) pen.text(ex.ort, h.ort[0], h.ort[2], h.ort[1], h.ort[3], { size: 9 });
  chunk.forEach((c, i) => {
    const [y0, y1] = L.rows[i];
    pen.text(c.name, cName[0], cName[1], y0, y1, { size: 9 });
    pen.text(c.vorname, cVor[0], cVor[1], y0, y1, { size: 9 });
    b.disciplines.forEach((d, j) => {
      const r = c.results[d.id];
      if (!r || !r.ok) return;
      const [x0, x1] = discCols[j];
      const colon = PRINTED_COLON_X[b.id];
      if (d.recordTime && r.time != null && colon) {
        const [m, s] = fmtTime(r.time, false).split(':');
        pen.at(m, colon - 1.8, y0, y1, { size: 8.5, right: true });
        pen.at(s, colon + 2.4, y0, y1, { size: 8.5 });
      } else if (d.recordTime && r.time != null) pen.text(fmtTime(r.time, false), x0, x1, y0, y1, { size: 8, align: 'center' });
      else pen.check(x0, x1, y0, y1);
    });
    if (achieved(c, b).length) {
      pen.text(fmtDate(lastDate(c), true), cDatum[0], cDatum[1], y0, y1, { size: 8, align: 'center' });
      pen.text(examiners(c), cPruefer[0], cPruefer[1], y0, y1, { size: 7 });
    }
  });
}

function fillDrsa(pen, L, ex, b, chunk) {
  const n = b.disciplines.length;
  const discCols = L.cols.slice(0, n);
  const [cCardIn, cCardOut] = L.cols.slice(n, n + 2);
  const h = L.header;
  const hd = (key, val, opts) => { const r = h[key]; if (r && val) pen.text(val, r[0], r[2], r[1], r[3], opts); };
  hd('von', fmtDate(ex.von), { size: 9, align: 'center' });
  hd('bis', fmtDate(ex.bis || ex.von), { size: 9, align: 'center' });
  hd('nr', ex.nr, { size: 9, align: 'center' });
  hd('ort', ex.ort, { size: 9 });
  hd('leiter', [ex.leiter, ex.leiterLic ? `(Lehrschein-Nr. ${ex.leiterLic})` : ''].filter(Boolean).join(' '), { size: 9 });

  const notes = [];
  chunk.forEach((c, i) => {
    const [y0, y1] = L.rows[i];
    pen.text([c.name, c.vorname].filter(Boolean).join(', '), L.name[0], L.name[1], y0, y1, { size: 9 });
    b.disciplines.forEach((d, j) => {
      const r = c.results[d.id];
      if (r && r.note) notes.push(r.note);
      if (!r || !r.ok) return;
      const [x0, x1] = discCols[j];
      pen.text(fmtDate(r.date, true), x0, x1, y0, y1, { size: 7, align: 'center' });
    });
    if (c.cardReceived) pen.text(fmtDate(c.cardReceived, true), cCardIn[0], cCardIn[1], y0, y1, { size: 7, align: 'center' });
    if (c.cardSubmitted) pen.text(fmtDate(c.cardSubmitted, true), cCardOut[0], cCardOut[1], y0, y1, { size: 7, align: 'center' });
  });
  if (h.note && notes.length) pen.vtext([...new Set(notes)].join(', '), h.note[0], h.note[2], h.note[1], h.note[3]);
}

function pdfFileName(ex, b, idx, total) {
  const part = total > 1 ? `_Liste_${idx + 1}_von_${total}` : '';
  return `Pruefungsliste_${b.name.replace(/[^\wäöüÄÖÜß]+/g, '_')}_${ex.von || today()}${part}.pdf`;
}

async function exportPdf(ex, b, share) {
  const blobs = await buildOriginalPdfs(ex, b);
  const files = blobs.map((blob, i) => new File([blob], pdfFileName(ex, b, i, blobs.length), { type: 'application/pdf' }));
  if (share) {
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files, title: files.length > 1 ? `${b.name}: ${files.length} Listen` : files[0].name }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  for (let i = 0; i < files.length; i++) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(files[i]);
    a.download = files[i].name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    // Browser blockieren sonst teils mehrere Downloads direkt hintereinander
    if (i < files.length - 1) await new Promise((r) => setTimeout(r, 400));
  }
  if (files.length > 1) toast(`${files.length} Listen erstellt (je ${FORM_LAYOUT[b.id].rows.length} Teilnehmer).`);
}
