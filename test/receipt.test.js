import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { generateReceiptBytes } from '../src/receipt.js';

const order = {
  number: 'INV-041226-001',
  name: 'Penyewa Contoh',
  phone: '08123456789',
  guarantee: 'KTP',
  note: 'Ambil sore, lengkap dengan baterai cadangan',
  adminCode: 'ADM-01',
  created: '2026-12-04T10:00',
  lines: [{
    item: 'cam', qty: 2, price: 200000, rate6: 180000, status: 'booking',
    start: '2026-12-04T11:00', end: '2026-12-05T11:00',
  }],
  payments: [{ kind: 'DP', method: 'QRIS', amount: 250000 }],
  discount: 20000,
  fee: 10000,
};
const catalog = [{ id: 'cam', name: 'Sony FX3', category: 'Kamera' }];

function pdfContent(bytes) {
  const raw = Buffer.from(bytes).toString('latin1');
  return [...raw.matchAll(/<<(.*?)>>\r?\nstream\r?\n(.*?)\r?\nendstream/gs)]
    .filter(([, header]) => !header.includes('/Subtype /Image'))
    .map(([, header, stream]) => header.includes('/FlateDecode')
      ? inflateSync(Buffer.from(stream, 'latin1')).toString('latin1') : stream)
    .join('\n');
}

test('generates an A4 formal kwitansi with Kode Admin, guarantee checkboxes, WIB schedule, and zero signature block', () => {
  const bytes = generateReceiptBytes(order, catalog, 'ADM-01');
  assert.ok(bytes instanceof Uint8Array);
  const raw = Buffer.from(bytes).toString('latin1');
  assert.match(raw, /^%PDF-\d\.\d/);
  assert.match(raw, /\/MediaBox \[0 0 595\.\d+ 841\.\d+\]/);
  assert.match(raw, /%%EOF\s*$/);
  const content = pdfContent(bytes);
  for (const value of [
    'ACEH CAMERA', 'Jalan Kebun Raja No. 14 Ulee Kareng, Banda Aceh',
    'KWITANSI', 'INV-041226-001', 'Kode Admin: ADM-01',
    'Telah Terima Dari', 'Penyewa Contoh', 'Untuk Pembayaran', 'Metode Pembayaran',
    'Jaminan', 'KTP', 'SIM', 'PASPOR', 'ID KANTOR', 'NPWP', 'BPJS', 'KTM/KTS',
    'Terbilang: # Dua Ratus Lima Puluh Ribu Rupiah #',
    'Sony FX3', '04/12/2026', '05/12/2026', '11:00 WIB',
    'Subtotal', '390.000', '250.000', '140.000', 'QRIS',
    'TOTAL TAGIHAN', 'JUMLAH DITERIMA', 'SISA TAGIHAN',
    'Ketentuan & tanggung jawab penyewa',
  ]) {
    assert.ok(content.includes(value), `Missing ${value}`);
  }
  for (const forbidden of ['Tanda tangan', 'Tanda Tangan', 'Pelanggan / Penyetor', 'Tanda Penyewa']) {
    assert.ok(!content.includes(forbidden), `Signature text must be removed: ${forbidden}`);
  }
});

test('prints actual, planned and legacy kit details without conflating them', () => {
  const [base] = order.lines;
  const lines = [
    {
      ...base, name: 'Snapshot FX3', kindName: 'Kamera non-Camcorder', status: 'rented',
      checkOut: { answers: { Baterai: 'Ya', Charger: 'Tidak' }, memory: '128 GB', note: 'Gores tipis' },
      checkPlan: { answers: { 'Rencana lama': 'Ya' } },
    },
    { ...base, checkPlan: { answers: { Strap: 'Tidak' }, memory: '64 GB', note: 'Siapkan kartu cadangan' } },
    { ...base, name: 'Unit Lama', status: 'rented', kit: ['Tutup depan'] },
  ];
  const content = pdfContent(generateReceiptBytes({ ...order, lines }, catalog, 'ADM-02'));
  for (const value of [
    'Snapshot FX3', 'Kamera non-Camcorder', 'Draf', 'Serah terima', 'Checklist keluar',
    'Baterai', 'Ya', 'Charger', 'Tidak', '128 GB', 'Gores tipis', 'Rencana checklist',
    'Strap', '64 GB', 'Siapkan kartu cadangan', 'Unit Lama', 'Tutup depan',
  ]) assert.ok(content.includes(value), `Missing ${value}`);
  assert.ok(!content.includes('Rencana lama'));
});

test('includes automatic late fee in PDF total and payment summary', () => {
  const lateOrder = {
    number: 'INV-051226-009', name: 'Penyewa Telat', adminCode: 'OWN-01', created: '2026-12-04T09:00',
    lines: [{
      item: 'cam', qty: 1, price: 200000, rate6: 180000, status: 'rented',
      start: '2026-12-04T09:00', end: '2026-12-04T15:00', returns: [],
    }],
    payments: [{ kind: 'Bayar', method: 'Tunai', amount: 200000 }],
    discount: 0, fee: 0,
  };
  const twoHoursLate = Date.parse('2026-12-04T17:00:00+07:00');
  const content = pdfContent(generateReceiptBytes(lateOrder, catalog, 'OWN-01', { now: twoHoursLate }));
  for (const value of ['Denda keterlambatan otomatis', '20.000', '220.000', 'Kode Admin: OWN-01']) {
    assert.ok(content.includes(value), `Missing ${value}`);
  }
});

test('exports the asynchronous browser download entry point', async () => {
  const { downloadReceipt } = await import('../src/receipt.js');
  assert.equal(typeof downloadReceipt, 'function');
  await assert.rejects(downloadReceipt(order, catalog, 'ADM-01'), /browser/i);
});
