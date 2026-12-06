import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch();
const errors = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
page.on('pageerror', e => errors.push(e.message));
page.on('console', e => { if (e.type() === 'error') { errors.push(e.text()); console.error(e.text()); } });

const b = name => page.getByRole('button', { name, exact: true });
const nav = async k => page.locator(`nav [data-nav="${k}"]`).click();
const line = name => page.locator(`#invoice [data-line="0"] [name="${name}"]`);
const form = name => page.locator(`#invoice [name="${name}"]`);
const modal = name => page.locator(`dialog [name="${name}"],dialog [name$="-${name}"]`);
const pick = async name => { await line('search').fill(name); await page.getByRole('option').filter({ hasText: name }).first().click(); };
const pdf = async trigger => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 12000 }), trigger.click()]);
  assert.match(d.suggestedFilename(), /^INV-.+\.pdf$/);
  assert.equal(await d.failure(), null);
  const stream = await d.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  assert.match(Buffer.concat(chunks).subarray(0, 8).toString('latin1'), /^%PDF-\d\.\d/);
};

try {
  await page.goto('http://127.0.0.1:4173');
  await b('Masuk sebagai Admin').click();
  assert.equal(await page.getByText('Rekap bulan ini').count(), 0);
  // Overdue radar must show automatic late fee for Sony FX30 (I) (>3h late = 6h rate).
  assert.match(await page.locator('.radar.urgent').innerText(), /Denda auto/);
  await page.screenshot({ path: 'demo-desktop.png', fullPage: true });

  // Open overdue order and verify auto late fee is shown on detail and payment modal.
  await page.locator('.radar.urgent').getByRole('button', { name: 'Lihat nota' }).first().click();
  assert.match(await page.locator('.detail-line').innerText(), /Denda keterlambatan otomatis/);
  assert.match(await page.locator('.checkout').innerText(), /Denda telat \(otomatis\)/);
  await b('Catat pembayaran / biaya').click();
  assert.match(await page.locator('dialog').innerText(), /termasuk denda otomatis/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog').evaluate(e => e.open), false);

  // Return to dashboard and open today's booking (3x Kabel HDMI 20 Meter).
  await nav('home');
  await page.locator('.radar').nth(2).getByRole('button', { name: 'Lihat nota' }).click();
  assert.match(await page.locator('.detail-actions').innerText(), /Reschedule: 0\/1/);
  await b('Barang diambil').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog').evaluate(e => e.open), false);
  await b('Barang diambil').click();
  await page.getByLabel('Unit Utama', { exact: true }).selectOption('Ya');
  await page.getByLabel('Catatan', { exact: true }).fill('Kelengkapan keluar diperiksa');
  await b('Konfirmasi pengambilan').click();

  // Partial return 1 of 3 + damaged return 1 of remaining 2.
  await b('Catat retur').click();
  assert.match(await page.locator('dialog .handover-copy').innerText(), /Unit Utama: Ya/);
  await page.getByLabel('Unit Utama', { exact: true }).selectOption('Tidak');
  await b('Simpan retur').click();
  assert.equal(await page.getByText('2 masih dibawa').count(), 1);
  assert.match(await page.locator('.detail-line').innerText(), /Kelengkapan keluar: Unit Utama: Ya/);
  assert.match(await page.locator('.detail-line').innerText(), /Kelengkapan masuk: Unit Utama: Tidak/);

  await b('Catat retur').click();
  await modal('qty').fill('3');
  await b('Simpan retur').click();
  assert.equal(await page.locator('dialog').evaluate(e => e.open), true);
  await modal('qty').fill('1');
  await modal('condition').selectOption('Rusak');
  await b('Simpan retur').click();
  assert.match(await page.locator('dialog .form-error').textContent(), /catatan/);
  await modal('conditionNote').fill('Konektor longgar');
  await b('Simpan retur').click();
  assert.equal(await page.getByText('1 masih dibawa').count(), 1);

  await b('Ringkasan WhatsApp').click();
  assert.match(await page.locator('#wa-message').inputValue(), /\[DEMO\]/);
  await b('Tutup').click();
  await pdf(b('Cetak PDF'));

  await b('Catat refund').click();
  await modal('value').fill('40000');
  await b('Simpan refund').click();
  assert.equal(await page.locator('dialog').evaluate(e => e.open), true);
  await modal('value').fill('5000');
  await b('Simpan refund').click();
  assert.match(await page.locator('.payment-line').last().innerText(), /Refund/);

  // Create booking with 12h slot, verify DP gate, then test item swap vs reschedule 1x hard block.
  await nav('new');
  await form('name').fill('Booking QA');
  await form('note').fill('Ambil sore hari');
  await pick('Canon EOS M100');
  await line('pack').selectOption('12');
  assert.match(await line('end').inputValue(), /T10:00$/);
  await b('Simpan nota').click();
  assert.match(await page.locator('#invoice .form-error').innerText(), /perlu DP/);
  await form('payment').fill('10000');
  await b('Simpan nota').click();
  assert.equal(await page.getByRole('heading', { name: 'Booking QA' }).count(), 1);
  assert.match(await page.locator('.detail-actions').innerText(), /DP/);

  // Swapping item on same schedule must NOT consume the 1x reschedule quota.
  await b('Ubah jadwal / tukar alat').click();
  await pick('Canon EOS M2');
  await b('Simpan perubahan').click();
  assert.match(await page.locator('.detail-line').first().innerText(), /Canon EOS M2/);
  assert.match(await page.locator('.detail-actions').innerText(), /Reschedule: 0\/1/);

  // First reschedule (changing schedule to +3 days) succeeds and marks quota 1/1.
  await b('Ubah jadwal / tukar alat').click();
  const futureStart = await line('start').inputValue();
  const d3 = new Date(Date.parse(`${futureStart}:00+07:00`) + 3 * 86400000 + 7 * 3600000).toISOString().slice(0, 16);
  await line('pack').selectOption('6');
  await line('start').fill(d3);
  await b('Simpan perubahan').click();
  assert.match(await page.locator('.detail-actions').innerText(), /Reschedule: 1\/1 \(maksimal\)/);

  // Attempting to edit again locks schedule fields (hard block) while allowing non-schedule edits.
  await b('Tukar alat / ubah data').click();
  assert.match(await page.locator('#invoice').innerText(), /Batas reschedule 1 kali sudah terpakai/);
  assert.equal(await line('start').isDisabled(), true);
  assert.equal(await line('end').isDisabled(), true);
  assert.equal(await line('pack').isDisabled(), true);
  await b('Simpan perubahan').click();

  // While Canon EOS M2 is booked at +3 days, it must still be rentable today (non-conflicting interval).
  await nav('new');
  await line('search').fill('Canon EOS M2');
  assert.equal(await page.getByRole('listbox').getByRole('option').first().getAttribute('aria-disabled'), 'false');

  // Cancel the booking and verify status Batal.
  await nav('history');
  await page.locator('#query').fill('Booking QA');
  assert.equal(await page.locator('.ledger-row').count(), 1);
  await b('Buka nota').click();
  await b('Batalkan booking').click();
  await b('Batalkan booking').last().click();
  assert.equal(await page.getByText('Batal', { exact: true }).count(), 1);

  // Conflict check on currently overdue Sony FX30 (I).
  await nav('new');
  await form('name').fill('Bentrok QA');
  await line('search').fill('Sony FX30 (I)');
  assert.equal(await page.getByRole('listbox').getByRole('option').first().getAttribute('aria-disabled'), 'true');
  await b('Simpan nota').click();
  assert.match(await page.locator('#invoice .form-error').innerText(), /Pilih alat/);

  // Stock edit and reload persistence.
  await nav('stock');
  await page.locator('#query').fill('HDMI 20');
  assert.equal(await page.locator('.ledger-row').count(), 1);
  await b('Ubah stok').click();
  await modal('minDP').fill('12000');
  await b('Simpan').click();
  assert.match(await page.locator('.stock-row').innerText(), /12\.000/);
  await page.reload();
  await nav('stock');
  await page.locator('#query').fill('HDMI 20');
  assert.match(await page.locator('.stock-row').innerText(), /12\.000/);

  // Owner role: finance KPIs, period switching, audit trail, settings, responsive check, reset.
  await b('Admin Demo · Ganti peran').click();
  await b('Masuk sebagai Owner').click();
  assert.equal(await page.getByText('Rekap bulan ini').count(), 1);
  await b('Hari Ini').click();
  assert.equal(await b('Hari Ini').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#finance-title').innerText(), 'Rekap keuangan');
  assert.equal(await page.locator('.metric').count(), 4);
  assert.equal(await page.locator('.bars li').count(), 7);
  assert.equal(await page.locator('.payment-mix li').count(), 3);
  await b('Bulan Ini').click();
  await page.screenshot({ path: 'demo-owner-reference.png', fullPage: true });
  await pdf(page.locator('.recent-actions button').first());

  await nav('owner');
  assert.equal(await page.getByText('Booking di-reschedule', { exact: true }).count(), 1);
  assert.equal(await page.getByText('Retur dicatat', { exact: true }).count(), 2);
  await b('Pengaturan demo').click();
  await page.locator('[name="buffer"]').fill('45');
  await b('Simpan pengaturan').click();
  assert.equal(await page.locator('[name="buffer"]').inputValue(), '45');

  // Verify zero horizontal overflow across 5 breakpoints (phone, tablet, laptop, desktop).
  for (const width of [360, 430, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    for (const k of ['home', 'new', 'history', 'stock', 'owner']) {
      await nav(k);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${k} width ${width}`);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await nav('home');
  await page.screenshot({ path: 'demo-mobile.png', fullPage: true });

  await nav('owner');
  await b('Pengaturan demo').click();
  await b('Reset data demo').click();
  await b('Reset sekarang').click();
  await nav('history');
  assert.equal(await page.locator('.ledger-row').count(), 3);

  assert.deepEqual(errors, []);
  console.log('PASS Chromium v2.4: roles, auto late fees, reschedule 1x hard block, future booking non-conflict, Escape, pickup, partial/damaged returns, invalid qty/refund, PDF/WA, DP gate, conflict, cancellation, history, stock, reload, audit, settings, reset, 5 viewports, 0 JS errors.');
} finally {
  await browser.close();
}
