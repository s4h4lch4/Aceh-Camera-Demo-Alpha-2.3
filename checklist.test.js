import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';
import catalog from './src/catalog.json' with { type: 'json' };

const moduleFile = './src/checklist.js';

test('infers checklist display types from the catalogue, not the brand or kit alone', async () => {
  const { inferKind } = await import(moduleFile);
  const examples = [
    ['Sony FX30 (I)', 'Kamera non-Camcorder'],
    ['Sony NX200 Camcorder', 'Camcorder'],
    ['Sony FDR-AX43 HandyCam', 'Camcorder'],
    ['DJI Osmo Action 5 Pro', 'Action Cam'],
    ['Insta360 Ace Pro 2', 'Action Cam'],
    ['Canon 18-55mm f3.5 (kit)', 'Lensa'],
    ['DJI Osmo Mobile SE', 'Aksesoris'],
  ];
  for (const [name, kind] of examples) {
    const item = catalog.find(entry => entry.name === name);
    assert.ok(item, name);
    assert.equal(inferKind(item), kind, name);
  }
  assert.equal(inferKind({ category: 'Kamera', name: 'Sony NX200' }), 'Camcorder');
  assert.equal(inferKind({ category: 'Kamera', name: 'DJI Mini 4 Pro' }), '');
  assert.equal(inferKind({ name: 'Unknown' }), '');
  assert.equal(inferKind(), '');
});

test('renders native labeled controls with exact checklist labels and memory options', async () => {
  const { checklistFields } = await import(moduleFile);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const cases = [
      ['Kamera non-Camcorder', ['Lensa kit', 'tutup cover lensa', 'tutup cover body', 'dock charger single', 'dock charger double', 'baterai 2 pcs', 'kabel charger', 'memori', 'tas kamera'], ['16 GB', '32 GB', '64 GB', '128 GB']],
      ['Camcorder', ['Charger', 'memori', 'dock charger direct to camera', 'baterai NPF 970 mAh 2 pcs', 'tutup lensa', 'tas kamera'], ['64 GB', '128 GB']],
      ['Action Cam', ['Charger set kabel', 'memori', 'baterai 2 pcs', 'underwater case', 'bumper case', 'strap safety', 'bobber underwater', 'selfie stick'], ['32 GB', '64 GB', '128 GB']],
      ['Lensa', ['Pouch', 'hood lensa', 'cover depan lensa', 'cover belakang lensa'], []],
      ['Aksesoris', ['Unit Utama', 'Baterai / Kabel Power', 'Charger / Case', 'Mounting / Plate', 'Tas / Hardcase'], []],
    ];
    for (const [kind, labels, capacities] of cases) {
      await page.setContent(`<form>${checklistFields(kind)}</form>`);
      assert.equal(await page.getByRole('group', { name: 'Checklist kelengkapan' }).count(), 1);
      assert.deepEqual(await page.getByRole('textbox', { name: 'Catatan', exact: true }).count(), 1);
      for (const label of labels) {
        const select = page.getByRole('combobox', { name: label, exact: true });
        assert.deepEqual(await select.locator('option').evaluateAll(options => options.map(o => [o.value, o.text])), [
          ['', 'Belum dicek'], ['Ya', 'Ya'], ['Tidak', 'Tidak'],
        ]);
        assert.equal(await select.inputValue(), '');
      }
      const memory = page.getByRole('combobox', { name: 'Kapasitas memori', exact: true });
      if (capacities.length) {
        assert.deepEqual(await memory.locator('option').evaluateAll(options => options.map(o => o.value)), ['', ...capacities]);
      } else {
        assert.equal(await memory.count(), 0);
      }
    }
    assert.equal(checklistFields('constructor'), '');
  } finally {
    await browser.close();
  }
});

test('round-trips independent form prefixes and discards unverified or invalid input', async () => {
  const { checklistFields, readChecklist } = await import(moduleFile);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const prefix = 'out "&<';
    const note = '  <b>Catatan & kondisi</b>  ';
    const value = { answers: { Charger: 'Tidak', memori: 'Ya', 'tas kamera': 'maybe' }, note, memory: '64 GB' };
    await page.setContent(`<form>${checklistFields('Camcorder', value, prefix)}${checklistFields('Lensa', {}, 'in')}</form>`);
    const form = page.locator('form');
    assert.equal(await page.getByRole('textbox', { name: 'Catatan' }).first().inputValue(), note);
    assert.equal(await page.locator('b').count(), 0);
    await page.getByRole('combobox', { name: 'Pouch', exact: true }).selectOption('Ya');
    const formData = new FormData();
    for (const [key, field] of await form.evaluate(el => [...new FormData(el)])) formData.append(key, field);
    assert.deepEqual(readChecklist(formData, 'Camcorder', prefix), { answers: { Charger: 'Tidak', memori: 'Ya' }, memory: '64 GB', note: note.trim() });
    assert.deepEqual(readChecklist(formData, 'Lensa', 'in'), { answers: { Pouch: 'Ya' }, memory: '', note: '' });
    assert.deepEqual(readChecklist(formData, 'Unknown', prefix), { answers: {}, memory: '', note: '' });
    formData.set(`${prefix}-answer-1`, 'Tidak');
    formData.set(`${prefix}-answer-2`, 'invalid');
    assert.deepEqual(readChecklist(formData, 'Camcorder', prefix), { answers: { Charger: 'Tidak', memori: 'Tidak' }, memory: '', note: note.trim() });
    formData.set(`${prefix}-answer-1`, 'Ya');
    formData.set(`${prefix}-memory`, '32 GB');
    assert.equal(readChecklist(formData, 'Camcorder', prefix).memory, '');
  } finally {
    await browser.close();
  }
});

test('summarizes verified answers, memory and notes as safe HTML text', async () => {
  const { checklistSummary } = await import(moduleFile);
  assert.equal(checklistSummary(), 'Belum dicek');
  assert.equal(checklistSummary({ answers: { Pouch: '', 'hood lensa': 'invalid' }, memory: '', note: ' ' }), 'Belum dicek');
  assert.equal(checklistSummary({ note: 'Hanya catatan' }), 'Belum dicek · Catatan: Hanya catatan');
  assert.equal(checklistSummary({ answers: { '<b>pouch</b>': 'Tidak', memori: 'Ya' }, memory: '64 GB', note: '<img src=x> & aman' }), '&lt;b&gt;pouch&lt;/b&gt;: Tidak · memori: Ya · Kapasitas memori: 64 GB · Catatan: &lt;img src=x&gt; &amp; aman');
});
