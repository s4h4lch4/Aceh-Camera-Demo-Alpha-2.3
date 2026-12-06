import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { HOUR, amount, orderLateFee, paid, payStatus, rupiah, status, time, wib } from './domain.js';
import { inferKind, normalizeKind } from './checklist.js';

const margin = 15;
const teal = [22, 94, 87];
const mint = [234, 244, 242];
const ink = [26, 35, 42];
const muted = [92, 106, 120];
const rule = [206, 214, 222];
const GUARANTEES = ['KTP', 'SIM', 'PASPOR', 'ID KANTOR', 'NPWP', 'BPJS', 'KTM/KTS'];

const money = value => rupiah(value).replace(/\s/g, ' ');
const words = ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];

function spelling(n) {
  if (n < 12) return words[n];
  if (n < 20) return `${words[n - 10]} belas`;
  for (const [unit, label, single] of [[1e12, 'triliun'], [1e9, 'miliar'], [1e6, 'juta'], [1000, 'ribu', 'seribu'], [100, 'ratus', 'seratus'], [10, 'puluh']]) {
    if (n < unit) continue;
    const count = Math.floor(n / unit), rest = n % unit;
    return (count === 1 && single ? single : `${spelling(count)} ${label}`) + (rest ? ` ${spelling(rest)}` : '');
  }
}

function titleCase(str) {
  return str.replace(/\b\w/g, c => c.toUpperCase());
}

function dateParts(value) {
  const local = typeof value === 'number' ? wib(value) : value;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(local || '');
  return m ? { date: `${m[3]}/${m[2]}/${m[1]}`, clock: `${m[4]} WIB`, full: `${m[3]}/${m[2]}/${m[1]} ${m[4]} WIB` } : { date: '-', clock: '-', full: '-' };
}

function durationLabel(start, end) {
  const ms = time(end) - time(start);
  if (!Number.isFinite(ms) || ms <= 0) return '-';
  const hours = Math.round((ms / HOUR) * 10) / 10;
  if (hours >= 24 && hours % 24 === 0) return `${hours / 24} × 24 jam`;
  return `${hours} jam`;
}

function parseGuarantees(raw) {
  const tokens = String(raw || '')
    .split(/[,+/&;]+/)
    .map(s => s.trim())
    .filter(Boolean);
  const checked = new Set();
  const others = [];
  for (const token of tokens) {
    const upper = token.toUpperCase().replace(/\s+/g, ' ');
    const match = GUARANTEES.find(g => g === upper || (g === 'KTM/KTS' && (upper === 'KTM' || upper === 'KTS')));
    if (match) checked.add(match);
    else others.push(token);
  }
  return { checked, otherText: others.join(', ') };
}

function receiptDocument(o, items, adminCode, logo, now = Date.now()) {
  const doc = new jsPDF({ format: 'a4', orientation: 'portrait', unit: 'mm', compress: true });
  const catalog = new Map(items.map(item => [item.id, item]));
  const lineName = l => l.name || catalog.get(l.item)?.name || l.item || '-';
  const kindName = l => normalizeKind(l.kindName ?? (inferKind(catalog.get(l.item)) || catalog.get(l.item)?.category || '-')) || '-';
  const pageWidth = doc.internal.pageSize.getWidth();
  const width = pageWidth - 2 * margin;
  const rightX = margin + width;
  const code = o.adminCode || adminCode || '-';
  const subtotal = o.lines.reduce((sum, l) => sum + l.qty * l.price, 0);
  const autoLate = orderLateFee(o, items, now);
  const total = amount(o, items, now);
  const net = paid(o);
  const balance = o.cancelled ? 0 : Math.max(0, total - net);
  const paymentLabel = payStatus(o, items, now);
  const created = dateParts(o.created);
  let y = margin;

  function ensureSpace(heightNeeded) {
    if (y + heightNeeded > 276) {
      doc.addPage();
      y = margin;
    }
  }

  function drawCheckbox(x, topY, checked, label) {
    const size = 3.2;
    doc.setDrawColor(...(checked ? teal : muted)).setLineWidth(0.3);
    doc.rect(x, topY, size, size);
    if (checked) {
      doc.setDrawColor(...teal).setLineWidth(0.55);
      doc.line(x + 0.65, topY + 1.75, x + 1.35, topY + 2.55);
      doc.line(x + 1.35, topY + 2.55, x + 2.65, topY + 0.75);
      doc.setLineWidth(0.25);
    }
    doc.setFont('helvetica', checked ? 'bold' : 'normal').setFontSize(8.8).setTextColor(...ink);
    doc.text(label, x + size + 1.6, topY + 2.65);
    return x + size + 1.6 + doc.getTextWidth(label) + 4.5;
  }

  function dashedLine(yPos) {
    doc.setDrawColor(...rule).setLineWidth(0.25);
    doc.setLineDashPattern([1.2, 1.2], 0);
    doc.line(margin, yPos, rightX, yPos);
    doc.setLineDashPattern([], 0);
  }

  function metaRow(label, renderValue, minHeight = 7.2) {
    const labelCol = 42;
    const valX = margin + labelCol;
    const rowTop = y;
    doc.setFont('helvetica', 'bold').setFontSize(9.2).setTextColor(...teal);
    doc.text(label, margin, rowTop + 4.6);
    const bottomY = renderValue(valX, rowTop, width - labelCol);
    y = Math.max(rowTop + minHeight, bottomY + 1.8);
    dashedLine(y);
  }

  doc.setProperties({ title: `Kwitansi ${o.number}`, author: 'Aceh Camera' });

  // Header: brand details left, KWITANSI + receipt metadata right.
  const logoSize = logo ? 19 : 0;
  if (logo) doc.addImage(logo, 'WEBP', margin, y, logoSize, logoSize);
  const brandX = logo ? margin + logoSize + 4 : margin;
  doc.setFont('helvetica', 'bold').setFontSize(14.5).setTextColor(...ink);
  doc.text('ACEH CAMERA', brandX, y + 4.8);
  doc.setFont('helvetica', 'bold').setFontSize(8.8).setTextColor(...teal);
  doc.text('Atas Bawah Creative Hub', brandX, y + 9.2);
  doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(...muted);
  doc.text('Jalan Kebun Raja No. 14 Ulee Kareng, Banda Aceh', brandX, y + 13.3);
  doc.text('Deretan Pertokoan Belakang Solong Ulee Kareng', brandX, y + 17.0);
  doc.text('Telp / WA: 0852-3311-2405 | acehkamera@gmail.com', brandX, y + 20.7);

  doc.setFont('times', 'bold').setFontSize(22).setTextColor(...teal);
  doc.text('KWITANSI', rightX, y + 6.5, { align: 'right' });
  doc.setFont('helvetica', 'bold').setFontSize(9.2).setTextColor(...ink);
  doc.text(`No: ${o.number}`, rightX, y + 12.0, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(8.6).setTextColor(...muted);
  doc.text(`Tanggal: ${created.full}`, rightX, y + 16.2, { align: 'right' });
  doc.setFont('helvetica', 'bold').setFontSize(8.8).setTextColor(...teal);
  doc.text(`Kode Admin: ${code}`, rightX, y + 20.5, { align: 'right' });

  y += 24.5;
  doc.setDrawColor(...teal).setLineWidth(0.75);
  doc.line(margin, y, rightX, y);
  doc.setLineWidth(0.25);
  y += 3;

  // Formal metadata rows with dashed dividers matching reference layout.
  metaRow('Telah Terima Dari', (valX, rowTop, maxW) => {
    const primary = o.payer && o.payer !== o.name ? `${o.payer} (Penyewa: ${o.name})` : o.name;
    const contact = o.phone ? ` (${o.phone})` : '';
    doc.setFont('helvetica', 'bold').setFontSize(9.4).setTextColor(...ink);
    const lines = doc.splitTextToSize(`${primary}${contact}`, maxW);
    lines.forEach((line, idx) => doc.text(line, valX, rowTop + 4.6 + idx * 4.2));
    return rowTop + 4.6 + (lines.length - 1) * 4.2;
  });

  metaRow('Untuk Pembayaran', (valX, rowTop, maxW) => {
    const desc = `Sewa peralatan Aceh Camera sesuai rincian di bawah ini (${status(o)} · Status bayar: ${paymentLabel})`;
    doc.setFont('helvetica', 'normal').setFontSize(9.2).setTextColor(...ink);
    const lines = doc.splitTextToSize(desc, maxW);
    lines.forEach((line, idx) => doc.text(line, valX, rowTop + 4.6 + idx * 4.2));
    return rowTop + 4.6 + (lines.length - 1) * 4.2;
  });

  const usedMethods = new Set(o.payments.filter(p => p.kind !== 'Refund').map(p => p.method));
  metaRow('Metode Pembayaran', (valX, rowTop) => {
    let cx = valX;
    cx = drawCheckbox(cx, rowTop + 1.9, usedMethods.has('Tunai'), 'Tunai');
    cx = drawCheckbox(cx, rowTop + 1.9, usedMethods.has('Transfer'), 'Transfer Bank');
    drawCheckbox(cx, rowTop + 1.9, usedMethods.has('QRIS'), 'QRIS');
    return rowTop + 5.6;
  });

  const { checked: guaranteeSet, otherText } = parseGuarantees(o.guarantee);
  metaRow('Jaminan', (valX, rowTop) => {
    let cx = valX;
    let cy = rowTop + 1.9;
    const row1 = ['KTP', 'SIM', 'PASPOR', 'ID KANTOR'];
    const row2 = ['NPWP', 'BPJS', 'KTM/KTS'];
    for (const g of row1) cx = drawCheckbox(cx, cy, guaranteeSet.has(g), g);
    cx = valX;
    cy += 5.1;
    for (const g of row2) cx = drawCheckbox(cx, cy, guaranteeSet.has(g), g);
    drawCheckbox(cx, cy, Boolean(otherText), otherText ? `Lainnya: ${otherText}` : 'Lainnya: -');
    return cy + 3.8;
  }, 12.2);

  // Terbilang ribbon with teal left accent bar, reflecting net received amount.
  y += 4.5;
  const terbilangText = `Terbilang: # ${titleCase(spelling(Math.max(0, net)))} Rupiah #`;
  doc.setFont('helvetica', 'bolditalic').setFontSize(9.4);
  const terbilangLines = doc.splitTextToSize(terbilangText, width - 8);
  const ribbonH = Math.max(9.5, terbilangLines.length * 4.5 + 4.5);
  ensureSpace(ribbonH + 4);
  doc.setFillColor(...mint).rect(margin, y, width, ribbonH, 'F');
  doc.setFillColor(...teal).rect(margin, y, 1.35, ribbonH, 'F');
  doc.setTextColor(...teal);
  terbilangLines.forEach((line, idx) => doc.text(line, margin + 4.5, y + 6.0 + idx * 4.5));
  y += ribbonH + 5;

  // Main 5-column item table matching reference proportions with full rental schedule.
  const rows = o.lines.map((l, idx) => {
    const startP = dateParts(l.start);
    const endP = dateParts(l.end);
    const unitState = o.cancelled ? 'Batal' : l.status === 'rented' ? 'Serah terima' : 'Draf: belum diambil';
    const detailText = [
      lineName(l),
      `Jenis: ${kindName(l)} | Durasi: ${durationLabel(l.start, l.end)} | ${unitState}`,
      `Ambil: ${startP.full} | Kembali: ${endP.full}`,
    ].join('\n');
    return [String(idx + 1), detailText, `${l.qty} unit`, money(l.price), money(l.qty * l.price)];
  });

  autoTable(doc, {
    startY: y,
    head: [['No', 'Rincian Item / Jadwal Sewa', 'Qty', 'Harga Satuan', 'Jumlah']],
    body: rows,
    theme: 'grid',
    margin: { top: margin, left: margin, right: margin, bottom: 18 },
    styles: {
      font: 'helvetica',
      fontSize: 8.6,
      textColor: ink,
      cellPadding: { top: 2.6, right: 2.5, bottom: 2.6, left: 2.5 },
      lineColor: rule,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      fillColor: teal,
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 8.8,
      lineColor: teal,
    },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center' },
      1: { cellWidth: 97 },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 27, halign: 'right' },
      4: { cellWidth: 27, halign: 'right' },
    },
    rowPageBreak: 'avoid',
  });
  y = doc.lastAutoTable.finalY + 4;

  // Right-aligned payment summary mirroring reference receipt, plus DP/balance transparency.
  const summaryLines = [
    ['Subtotal', money(subtotal), false],
    ...(o.discount ? [['Diskon', `- ${money(o.discount)}`, false]] : []),
    ...(autoLate ? [['Denda keterlambatan otomatis', money(autoLate), false]] : []),
    ...(o.fee ? [['Biaya tambahan', money(o.fee), false]] : []),
  ];
  const paymentRows = o.payments.map(p => [`${p.kind} (${p.method})`, p.kind === 'Refund' ? `- ${money(p.amount)}` : money(p.amount)]);
  ensureSpace(summaryLines.length * 5.2 + paymentRows.length * 4.5 + 24);

  const sumLeft = margin + width * 0.48;
  for (const [label, value] of summaryLines) {
    doc.setFont('helvetica', 'normal').setFontSize(9.2).setTextColor(...muted);
    doc.text(label, sumLeft, y + 3.8);
    doc.setTextColor(...ink);
    doc.text(value, rightX, y + 3.8, { align: 'right' });
    y += 5.4;
  }

  doc.setDrawColor(...teal).setLineWidth(0.6);
  doc.line(sumLeft, y + 0.8, rightX, y + 0.8);
  doc.setLineWidth(0.25);
  y += 5.6;

  doc.setFont('helvetica', 'bold').setFontSize(10.2).setTextColor(...teal);
  doc.text('TOTAL TAGIHAN', sumLeft, y);
  doc.text(money(total), rightX, y, { align: 'right' });
  y += 5.4;

  doc.setFont('helvetica', 'bold').setFontSize(9.4).setTextColor(...ink);
  doc.text('JUMLAH DITERIMA', sumLeft, y);
  doc.text(money(net), rightX, y, { align: 'right' });
  y += 5.0;

  doc.setFont('helvetica', 'bold').setFontSize(9.4).setTextColor(...(balance > 0 ? [143, 42, 20] : teal));
  doc.text(`SISA TAGIHAN (${paymentLabel.toUpperCase()})`, sumLeft, y);
  doc.text(money(balance), rightX, y, { align: 'right' });
  y += 4.5;

  if (paymentRows.length) {
    doc.setFont('helvetica', 'normal').setFontSize(8.1).setTextColor(...muted);
    y += 1.2;
    for (const [label, value] of paymentRows) {
      y += 3.9;
      doc.text(label, sumLeft, y);
      doc.text(value, rightX, y, { align: 'right' });
    }
  }
  y += 5;

  // Catatan box (from Aceh Camera physical receipt).
  if (o.note) {
    const noteLines = doc.splitTextToSize(o.note, width - 6);
    const boxH = Math.max(11, noteLines.length * 4.2 + 7);
    ensureSpace(boxH + 4);
    doc.setDrawColor(...rule).setLineWidth(0.3).rect(margin, y, width, boxH);
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...teal);
    doc.text('Catatan:', margin + 3, y + 4.8);
    doc.setFont('helvetica', 'normal').setFontSize(8.6).setTextColor(...ink);
    noteLines.forEach((line, idx) => doc.text(line, margin + 3, y + 9.2 + idx * 4.2));
    y += boxH + 4.5;
  }

  // Per-item checklist details in compact 2-pair columns so typical receipts fit on one A4 page.
  o.lines.forEach((l, index) => {
    const checklist = l.checkOut ?? l.checkPlan;
    const details = checklist ? Object.entries(checklist.answers ?? {})
      .filter(([, answer]) => answer === 'Ya' || answer === 'Tidak')
      : (l.kit ?? []).map(label => [label, 'Ya']);
    if (checklist?.memory) details.push(['Kapasitas memori', checklist.memory]);
    const checkNote = checklist?.note?.trim();
    if (!details.length && !checkNote) return;
    const label = l.checkOut || (!l.checkPlan && l.status === 'rented') ? 'Checklist keluar' : 'Rencana checklist';
    const paired = [];
    for (let i = 0; i < details.length; i += 2) {
      const a = details[i], b = details[i + 1];
      paired.push([a[0], a[1], b ? b[0] : '', b ? b[1] : '']);
    }
    if (checkNote) paired.push(['Catatan', { content: checkNote, colSpan: 3 }]);
    ensureSpace(16);
    doc.setFont('helvetica', 'bold').setFontSize(9.0).setTextColor(...teal);
    doc.text(`${index + 1}. ${lineName(l)} | ${label}`, margin, y + 3.2);
    y += 4.6;
    autoTable(doc, {
      startY: y,
      head: [['Kelengkapan', 'Hasil', 'Kelengkapan', 'Hasil']],
      body: paired,
      theme: 'grid',
      margin: { top: margin, left: margin, right: margin, bottom: 18 },
      styles: { font: 'helvetica', fontSize: 8.1, textColor: ink, cellPadding: 1.7, lineColor: rule, lineWidth: 0.25 },
      headStyles: { fillColor: teal, textColor: 255, fontStyle: 'bold', fontSize: 8.2, lineColor: teal },
      columnStyles: {
        0: { cellWidth: 62 },
        1: { cellWidth: 28 },
        2: { cellWidth: 62 },
        3: { cellWidth: 28 },
      },
      rowPageBreak: 'avoid',
    });
    y = doc.lastAutoTable.finalY + 3.5;
  });

  if (!o.cancelled && o.lines.some(l => l.status !== 'rented')) {
    ensureSpace(8);
    doc.setFont('helvetica', 'italic').setFontSize(8.2).setTextColor(...muted);
    doc.text('Catatan: baris berstatus Draf belum diserahterimakan. Rencana checklist bukan konfirmasi kelengkapan keluar.', margin, y + 3.2);
    y += 6.5;
  }

  // Bottom two-column info block: responsibility statement (left) + bank accounts & Kode Admin (right).
  // No signature blocks are rendered per Owner decision.
  const colGap = 6;
  const leftW = width * 0.56;
  const rightW = width - leftW - colGap;
  const rightBoxX = margin + leftW + colGap;
  const boxHeight = 31;
  ensureSpace(boxHeight + 6);

  doc.setDrawColor(...rule).setLineWidth(0.3).rect(margin, y, leftW, boxHeight);
  doc.setFont('helvetica', 'bold').setFontSize(8.3).setTextColor(...teal);
  doc.text('Ketentuan & tanggung jawab penyewa:', margin + 3, y + 5.2);
  doc.setFont('helvetica', 'normal').setFontSize(7.9).setTextColor(...ink);
  const terms = [
    '• Kebenaran informasi yang tercantum pada nota ini.',
    '• Kelengkapan dan kehilangan unit yang disewa.',
    '• Kerusakan yang terjadi pada unit selama masa sewa.',
    '• Keterlambatan: denda otomatis Rp10.000/jam/unit (maks. 3 jam),',
    '  lewat 3 jam berlaku tarif 6 jam. Reschedule booking maks. 1 kali.',
  ];
  terms.forEach((line, idx) => doc.text(line, margin + 3, y + 9.8 + idx * 4.0));

  doc.setDrawColor(...rule).setLineWidth(0.3).rect(rightBoxX, y, rightW, boxHeight);
  doc.setFont('helvetica', 'bold').setFontSize(8.3).setTextColor(...teal);
  doc.text('Rekening pembayaran:', rightBoxX + 3, y + 5.2);
  doc.setFont('helvetica', 'normal').setFontSize(8.0).setTextColor(...ink);
  doc.text('BSI: 7309335807', rightBoxX + 3, y + 9.8);
  doc.setTextColor(...muted);
  doc.text('a.n. PT Atas Bawah Kreatif', rightBoxX + 3, y + 13.6);
  doc.setTextColor(...ink);
  doc.text('BCA Syariah: 0670072024', rightBoxX + 3, y + 18.2);
  doc.setTextColor(...muted);
  doc.text('a.n. Razif Maulana', rightBoxX + 3, y + 22.0);
  doc.setDrawColor(...rule).line(rightBoxX + 3, y + 24.4, rightBoxX + rightW - 3, y + 24.4);
  doc.setFont('helvetica', 'bold').setFontSize(8.4).setTextColor(...teal);
  doc.text(`Kode Admin: ${code}`, rightBoxX + 3, y + 28.6);

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i).setFont('helvetica', 'normal').setFontSize(8).setTextColor(...muted);
    doc.text(`Demo. Bukan bukti transaksi. | Kode Admin: ${code}`, margin, 288);
    doc.text(`Halaman ${i} dari ${pages}`, rightX, 288, { align: 'right' });
  }
  return doc;
}

export function generateReceiptBytes(o, items = [], adminCode, { logo, now } = {}) {
  return new Uint8Array(receiptDocument(o, items, adminCode, logo, now).output('arraybuffer'));
}

export async function downloadReceipt(o, items = [], adminCode) {
  if (typeof document === 'undefined') throw new Error('Unduhan nota hanya tersedia di browser.');
  const response = await fetch(`${import.meta.env?.BASE_URL ?? '/'}aceh-logo.webp`);
  if (!response.ok) throw new Error('Logo Aceh Camera tidak dapat dimuat.');
  const logo = new Uint8Array(await response.arrayBuffer());
  return receiptDocument(o, items, adminCode, logo).save(`${o.number}.pdf`, { returnPromise: true });
}
