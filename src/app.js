import './style.css';
import './reference.css';
import './equipment.css';
import { CHECKLIST_KINDS, inferKind, normalizeKind, checklistFields, readChecklist, checklistSummary } from './checklist.js';
import catalog from './catalog.json';
import {
  DAY, time, wib, rupiah, outstanding, paid, deposit, amount, status, payStatus,
  suggested, openHours, available, validateLines, addReturn, recordRefund,
  canReschedule, scheduleChanged, lineLateFee, orderLateFee, lineRate6, unitLateFee,
  MAX_RESCHEDULES, LATE_HOURLY_LIMIT,
} from './domain.js';
import { dayLabel, periods, report } from './report.js';

const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dialog');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const id = () => crypto.randomUUID(), now = () => wib(Date.now()), slot = (offset, hh) => `${wib(Date.now() + offset * DAY).slice(0, 10)}T${hh}`;
const date = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)} · ${s.slice(11)}` : '', key = 'acam-buku-rental-v1';
const methods = ['Tunai', 'Transfer', 'QRIS'];
const guaranteePresets = ['KTP', 'SIM', 'PASPOR', 'ID KANTOR', 'NPWP', 'BPJS', 'KTM/KTS'];
const person = () => role === 'owner' ? 'Owner Demo' : 'Admin Demo';
const staffCode = () => role === 'owner' ? 'OWN-01' : 'ADM-01';
const makeLine = (itemId, start, end, qty, price, kind, rate6 = 0) => ({ id: id(), item: itemId, start, end, qty, price, rate6, status: kind, kit: [], returns: [] });

function seed() {
  const items = structuredClone(catalog), cable = items.find(x => x.name === 'Kabel HDMI 20 Meter');
  cable.total = 3;
  cable.minDP = 10000;
  const sku = items.find(x => x.name === 'Sony FX30 (I)') || items[0];
  const cases = [
    ['Penyewa Demo A', cable, slot(0, '16:30'), slot(1, '10:00'), 3, 'booking', 30000],
    ['Penyewa Demo B', sku, slot(-1, '09:00'), slot(-1, '15:00'), 1, 'rented', sku.rates[6]],
    ['Penyewa Demo C', items[1], slot(-1, '13:30'), slot(0, '21:00'), 1, 'rented', 50000],
  ];
  const orders = cases.map(([name, a, start, end, qty, kind, p], i) => ({
    id: id(),
    number: `${invoicePrefix()}00${i + 1}`,
    name,
    phone: '',
    guarantee: 'KTP',
    note: '',
    adminCode: 'ADM-01',
    lines: [makeLine(a.id, start, end, qty, a.rates[6], kind, a.rates[6])],
    payments: [{ kind: kind === 'booking' ? 'DP' : 'Bayar', amount: p, method: 'Tunai' }],
    created: now(),
    discount: 0,
    fee: 0,
    reschedules: 0,
  }));
  return { items, orders, role: '', audit: [], buffer: 30, showFinance: false, counter: 3 };
}

function invoicePrefix() {
  const t = now();
  return `INV-${t.slice(8, 10)}${t.slice(5, 7)}${t.slice(2, 4)}-`;
}

let storeError = '';
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    return data?.orders && data?.items ? data : seed();
  } catch {
    storeError = 'Data lokal tidak terbaca. Sesi ini memakai data contoh baru.';
    return seed();
  }
}

let state = load(), role = state.role, page = 'home', query = '', filter = '', payFilter = '', stockCategory = '', editor = null, selected = null, tab = 'audit', tick;
let period = 'month';
const item = n => state.items.find(x => x.id === n), order = n => state.orders.find(o => o.id === n);

function save() {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    storeError = 'Browser tidak bisa menyimpan data. Perubahan hanya berlaku di sesi ini.';
  }
}

function log(actionName, detailText) {
  state.audit.unshift({ id: id(), at: now(), actor: person(), action: actionName, detail: detailText });
  save();
}

function say(textValue) {
  clearTimeout(tick);
  $('#notice').textContent = textValue;
  tick = setTimeout(() => $('#notice').textContent = '', 4500);
}

const paths = { home: 'Dashboard', new: 'Buat Nota', history: 'Riwayat', stock: 'Stok Alat', owner: 'Panel Owner' };
const glyphs = {
  home: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  new: 'M5 3h11l3 3v15H5z M12 9v8 M8 13h8',
  history: 'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5',
  stock: 'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  owner: 'M12 2l8 4v6c0 4-3 7-8 10-5-3-8-6-8-10V6z M8 12l3 3 5-6',
};
const icon = k => `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="${glyphs[k]}"/></svg>`;
const btn = (label, act, data = '', style = '') => `<button type="button" class="${style}" data-act="${act}" data-id="${esc(data)}">${label}</button>`;
const badge = (label, tone = '') => `<span class="badge ${tone}">${esc(label)}</span>`;
const field = (label, content, cls = '') => `<label class="field ${cls}"><span>${label}</span>${content}</label>`;
const text = (name, value = '', extra = '', type = 'text') => `<input name="${name}" type="${type}" value="${esc(value)}" ${extra}>`;
const number = (n, v = 0, extra = '') => text(n, v, `min="0" step="1" ${extra}`, 'number');
const options = (list, v = '') => list.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
const method = (x = 'Tunai') => field('Metode pembayaran', `<select name="method">${options(methods, x)}</select>`);
const empty = s => `<p class="empty">${s}</p>`;
const title = (k, h, p, actions = '') => `<header class="page-head"><div><p class="eyeline">${k}</p><h1>${h}</h1><p>${p}</p></div>${actions}</header>`;

function go(next) {
  if (next === 'owner' && role !== 'owner') return;
  if (next === 'new') editor = makeEditor();
  page = next;
  query = '';
  filter = '';
  payFilter = '';
  stockCategory = '';
  selected = null;
  render();
  window.scrollTo(0, 0);
}

function render() {
  if (!role) {
    app.innerHTML = `<main id="main" class="welcome"><img src="/aceh-logo.webp" width="74" height="74" fetchpriority="high" alt="Logo Aceh Camera"><p class="eyeline">ACEH CAMERA / BANDA ACEH</p><h1>Buku rental.</h1><p>Coba alur kasir atau lihat pengaturan Owner. Semua perubahan tersimpan lokal di browser ini.</p><div class="role-pick">${btn('Masuk sebagai Admin', 'role', 'admin', 'primary')}${btn('Masuk sebagai Owner', 'role', 'owner')}</div><p class="faint">Mode demo · Tidak memakai akun atau data penyewa sungguhan.</p></main>`;
    return;
  }
  const active = page === 'detail' ? 'history' : page;
  app.innerHTML = `<div class="shell"><aside class="rail"><a class="brand" href="#home" data-nav="home"><img src="/aceh-logo.webp" width="40" height="40" alt=""><span><strong>Aceh Camera</strong><small>Buku rental</small></span></a><nav aria-label="Menu utama">${Object.entries(paths).filter(([k]) => k !== 'owner' || role === 'owner').map(([k, label]) => `<a href="#${k}" data-nav="${k}" ${active === k ? 'aria-current="page"' : ''}>${icon(k)}<span>${label}</span></a>`).join('')}</nav><p class="rail-note">Banda Aceh <span>WIB</span></p></aside><div class="body"><header class="top"><span class="demo-label">Demo lokal<span class="top-extra"> · Bukan data transaksi nyata</span></span>${btn(`${person()} · Ganti peran`, 'switch')}</header><main id="main">${storeError ? `<p class="alert" role="alert">${storeError}</p>` : ''}${({ home: dashboard, new: invoice, history, stock, detail, owner: ownerPage }[page])()}</main></div></div>`;
}

function dashboard() {
  const d = now().slice(0, 10), current = Date.now(), lists = [[], [], []];
  for (const o of state.orders) {
    if (o.cancelled) continue;
    for (const l of o.lines) {
      if (l.status === 'rented' && outstanding(l)) {
        if (time(l.end) < current) lists[0].push([o, l]);
        else if (l.end.startsWith(d)) lists[1].push([o, l]);
      }
      if (l.status === 'booking' && l.start.startsWith(d)) lists[2].push([o, l]);
    }
  }
  const radar = lists.map((rows, i) => `<section class="radar ${i === 0 ? 'urgent' : ''}"><header><h2>${['Telat kembali', 'Jatuh tempo hari ini', 'Booking diambil hari ini'][i]}</h2><strong class="count">${rows.length}</strong></header>${rows.length ? rows.map(([o, l]) => {
    const late = i === 0 ? lineLateFee(l, state.items, current) : null;
    const lateMeta = late ? ` · Telat ${late.activeHours} jam · Denda auto ${rupiah(late.activeFee)}` : '';
    return `<div class="radar-row"><div><strong>${esc(item(l.item).name)}</strong><small>${esc(o.name)} · ${outstanding(l)} unit · ${date(i === 2 ? l.start : l.end)}${lateMeta}</small></div>${btn('Lihat nota', 'detail', o.id)}</div>`;
  }).join('') : empty(['Tidak ada alat yang telat.', 'Tidak ada pengembalian tersisa hari ini.', 'Tidak ada booking untuk diambil hari ini.'][i])}</section>`).join('');
  const visible = role === 'owner' || state.showFinance;
  return title('', 'Dashboard', 'Pantau sewa, booking, dan pengembalian alat.', btn('+ Buat Nota Baru', 'nav', 'new', 'primary'))
    + (visible ? financePanel() : '')
    + `<section class="operations"><div class="section-head"><div><h2>Operasional hari ini</h2><p>Jadwal keluar dan masuk dalam WIB.</p></div><span class="badge">${dayLabel(d)}</span></div><div class="dash-layout"><div class="radars">${radar}</div><aside class="brief"><h3>Jam toko</h3><p>Senin-Jumat mulai 09.00<br>Sabtu-Minggu mulai 08.00<br>Tutup 22.00 WIB</p><p class="faint">Istirahat 12.30-13.30 dan 18.30-19.30.</p><hr><h3>Aturan cepat</h3><p class="faint">Denda telat otomatis: Rp10.000/jam/unit (maksimal 3 jam), lewat 3 jam berlaku tarif 6 jam. Reschedule booking dibatasi maksimal 1 kali.</p></aside></div></section>${recentPanel(visible)}`;
}

function financePanel() {
  const r = report(state.orders, period, Date.now(), state.items), peak = Math.max(1, ...r.trend.map(([, v]) => v));
  const cards = [
    ['Total omzet', rupiah(r.turnover), 'Nilai nota aktif dan selesai', 'history'],
    ['Uang masuk', rupiah(r.inflow), r.refunds ? `Pengembalian ${rupiah(r.refunds)}` : 'Sebelum dikurangi refund', 'stock'],
    ['Sisa tagihan', rupiah(r.due), 'Saldo nota yang belum lunas', 'new'],
    ['Nota aktif', String(r.active), 'Booking dan sewa berjalan', 'owner'],
  ];
  return `<section class="finance" aria-labelledby="finance-title"><div class="section-head"><div><h2 id="finance-title">${period === 'month' ? 'Rekap bulan ini' : 'Rekap keuangan'}</h2><p>Angka dihitung dari transaksi demo, termasuk denda keterlambatan otomatis.</p></div><div class="periods" role="group" aria-label="Periode rekap">${Object.entries(periods).map(([k, v]) => `<button type="button" data-act="period" data-id="${k}" aria-pressed="${period === k}">${v}</button>`).join('')}</div></div><div class="metrics">${cards.map(([label, value, noteText, g]) => `<article class="panel metric"><div><h3>${label}</h3><span class="metric-icon">${icon(g)}</span></div><strong>${value}</strong><p>${noteText}</p></article>`).join('')}</div><div class="finance-detail"><article class="panel chart"><h3>Pemasukan per metode bayar</h3><p>Untuk periode yang dipilih.</p><ul class="payment-mix">${r.methods.map(([m, v]) => { const pct = r.inflow ? Math.round(v / r.inflow * 100) : 0; return `<li><div><strong>${m}</strong><span>${rupiah(v)} (${pct}%)</span></div><div aria-hidden="true" class="mix-track"><span style="width:${pct}%"></span></div></li>`; }).join('')}</ul></article><article class="panel chart"><h3>Uang masuk 7 hari terakhir</h3><p>Penerimaan harian sebelum refund, dalam WIB.</p><ol class="bars">${r.trend.map(([d, v]) => `<li title="${rupiah(v)}"><div class="bar-track" aria-hidden="true"><span style="height:${v ? Math.max(5, v / peak * 100) : 2}%"></span></div><span>${dayLabel(d)}</span><strong>${v >= 1000 ? `${Math.round(v / 1000)} rb` : v}<span class="sr">, ${rupiah(v)}</span></strong></li>`).join('')}</ol></article></div></section>`;
}

function recentPanel(visible) {
  const rows = state.orders.slice(0, 5);
  return `<section class="panel recent"><div class="section-head"><div><h2>Nota terbaru</h2><p>Buka detail untuk melanjutkan proses sewa.</p></div>${btn('Lihat Semua', 'nav', 'history')}</div>${rows.length ? rows.map(o => `<article class="recent-row"><div><strong>${esc(o.name)}</strong> ${badge(status(o))}${visible ? ' ' + badge(payStatus(o, state.items)) : ''}<small>${o.number} · ${esc(o.lines.map(l => item(l.item).name).join(', '))}</small></div>${visible ? `<strong class="recent-amount">${rupiah(amount(o, state.items))}</strong>` : ''}<div class="recent-actions">${btn('PDF', 'print', o.id)}${btn('Buka nota', 'detail', o.id)}</div></article>`).join('') : empty('Belum ada nota. Pilih Buat Nota Baru untuk menambah transaksi.')}</section>`;
}

function makeEditor(o) {
  const start = slot(0, '16:30');
  return o ? {
    edit: o.id,
    name: o.name,
    phone: o.phone,
    guarantee: o.guarantee,
    note: o.note || '',
    adminCode: o.adminCode || staffCode(),
    discount: o.discount,
    fee: o.fee,
    kind: o.lines[0].status,
    payment: 0,
    method: 'Tunai',
    lines: o.lines.map(l => ({ ...structuredClone(l), pack: 'custom', search: item(l.item).name })),
    bypass: false,
  } : {
    name: '',
    phone: '',
    guarantee: '',
    note: '',
    adminCode: staffCode(),
    discount: 0,
    fee: 0,
    kind: 'booking',
    payment: 0,
    method: 'Tunai',
    bypass: false,
    lines: [{ ...makeLine('', start, suggested(start, '6'), 1, 0, 'booking'), pack: '6', search: '' }],
  };
}

function stockFor(l, a) {
  const extra = editor.lines.filter(other => other !== l && other.item === a.id && time(other.end) > time(other.start));
  return available(state, a, l.start, l.end, { exclude: editor.edit, bypass: role === 'owner' && editor.bypass, extra });
}

function picker(l, i, disabled) {
  return `<div class="picker"><label class="field" for="alat-${i}"><span>Cari alat</span>${text('search', l.search, `id="alat-${i}" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" placeholder="Ketik nama kamera, lensa, atau aksesoris" ${disabled ? 'disabled' : ''}`)}</label><div class="picker-results"></div></div>`;
}

function openResults(input) {
  const i = Number(input.closest('[data-line]').dataset.line), l = editor.lines[i], q = input.value.trim().toLowerCase(), host = input.closest('.picker').querySelector('.picker-results');
  input.removeAttribute('aria-activedescendant');
  if (!q) { closeResults(input); return; }
  const matches = state.items.filter(a => q.split(/\s+/).every(part => a.name.toLowerCase().includes(part))).slice(0, 16);
  const list = `alat-options-${i}`;
  host.innerHTML = `<div class="picker-menu"><div id="${list}" role="listbox" aria-label="Hasil pencarian alat">${matches.map((a, j) => {
    const n = stockFor(l, a), ok = time(l.end) > time(l.start) && n >= Math.max(1, l.qty);
    return `<div id="${list}-${j}" role="option" aria-selected="false" aria-disabled="${!ok}" data-act="pick" data-id="${a.id}"><strong>${esc(a.name)}</strong><small>${a.category} · ${n} tersedia${ok ? '' : time(l.end) > time(l.start) ? ' · Stok tidak cukup' : ' · Jadwal belum valid'}</small></div>`;
  }).join('')}</div>${matches.length ? '' : '<p role="status">Tidak ada alat yang cocok.</p>'}</div>`;
  input.setAttribute('aria-controls', list);
  input.setAttribute('aria-expanded', 'true');
}

function closeResults(input) {
  input.closest('.picker').querySelector('.picker-results').innerHTML = '';
  input.removeAttribute('aria-controls');
  input.removeAttribute('aria-activedescendant');
  input.setAttribute('aria-expanded', 'false');
}

function pick(input, target) {
  if (!target || target.getAttribute('aria-disabled') === 'true') return;
  const l = editor.lines[Number(input.closest('[data-line]').dataset.line)], a = item(target.dataset.id);
  if (l.item !== a.id) { l.kit = []; delete l.kindName; delete l.checkOut; delete l.checkPlan; }
  l.item = a.id;
  l.search = a.name;
  l.rate6 = a.rates[6];
  if (l.pack !== 'custom') {
    const v = Number(l.pack);
    l.price = a.rates[v] ?? a.rates[24] * (v / 24);
  }
  renderFocus(input);
}

const kindFor = l => normalizeKind(l.kindName ?? inferKind(item(l.item)));
const checklistText = (c, legacy = []) => c ? checklistSummary(c) : legacy.length ? esc(legacy.join(', ')) : 'Belum dicek';

function editorChecklist(l, a, i) {
  if (!a) return '';
  const k = kindFor(l), locked = editor.edit && editor.kind === 'rented';
  return `<fieldset class="kit-panel" ${locked ? 'disabled' : ''}><legend>${editor.kind === 'booking' ? 'Rencana kelengkapan' : 'Kelengkapan keluar'}</legend>${field('Jenis alat', `<select name="kindName">${options(['', ...CHECKLIST_KINDS], k)}</select>`)}${k ? checklistFields(k, l.checkPlan || l.checkOut, `line-${i}`) : '<p class="field-note">Pilih jenis alat untuk membuka checklist.</p>'}</fieldset>`;
}

function lineView(l, i, scheduleLocked) {
  const a = item(l.item), locked = editor.edit && (l.returns?.length > 0);
  const sisa = a && stockFor(l, a);
  const lockSchedule = locked || scheduleLocked;
  return `<fieldset class="line" data-line="${i}"><legend>Alat ${i + 1}</legend>${editor.lines.length > 1 && !locked && editor.kind !== 'rented' ? btn('Hapus baris', 'removeLine', i, 'quiet') : ''}${picker(l, i, locked || (editor.edit && editor.kind === 'rented'))}${a ? `<p class="field-note" data-availability>${sisa} tersedia di jadwal ini · Minimum DP ${rupiah(a.minDP)}/unit · Tarif 6 jam ${rupiah(a.rates[6])}${a.kit.length ? ` · Termasuk ${esc(a.kit.join(', '))}` : ''}</p>` : ''}<div class="grid four">${field('Jumlah', number('qty', l.qty, `data-line-field ${locked || (editor.edit && editor.kind === 'rented') ? 'disabled' : ''}`))}${field('Paket', `<select name="pack" data-line-field ${lockSchedule ? 'disabled' : ''}>${[['6', '6 jam'], ['12', '12 jam'], ['24', '24 jam'], ['48', '2 × 24 jam'], ['72', '3 × 24 jam'], ['custom', 'Custom']].map(([v, s]) => `<option value="${v}" ${v === l.pack ? 'selected' : ''}>${s}</option>`).join('')}</select>`)}${field('Harga per unit (Rp)', number('price', l.price, `data-line-field ${locked ? 'disabled' : ''}`))}${field('Ambil (WIB)', text('start', l.start, `data-line-field ${lockSchedule || (editor.edit && editor.kind === 'rented') ? 'disabled' : ''}`, 'datetime-local'))}${field('Kembali (WIB)', text('end', l.end, `data-line-field ${lockSchedule ? 'disabled' : ''}`, 'datetime-local'))}</div>${!openHours(l.start) || !openHours(l.end) ? `<p class="warning">Jadwal di luar jam buka. Jadwal tetap bisa disimpan bila stok cukup.</p>` : ''}${editorChecklist(l, a, i)}</fieldset>`;
}

function invoice() {
  const e = editor;
  const old = e.edit && order(e.edit);
  const scheduleLocked = Boolean(old && e.kind === 'booking' && !canReschedule(old));
  const autoLate = old ? orderLateFee({ ...old, lines: e.lines }, state.items) : 0;
  return title('TRANSAKSI', e.edit ? 'Ubah nota' : 'Buat nota', 'Cek jadwal dan jumlah alat sebelum menyimpan.')
    + `<form id="invoice" class="invoice-layout" novalidate><div class="panel form-panel"><h2>Data transaksi</h2><div class="grid two">${field('Tipe transaksi', `<select name="kind" ${e.edit ? 'disabled' : ''}><option value="booking" ${e.kind === 'booking' ? 'selected' : ''}>Booking</option><option value="rented" ${e.kind === 'rented' ? 'selected' : ''}>Sewa langsung</option></select>`)}${field('Kode Admin', text('adminCode', e.adminCode, 'required placeholder="Contoh: ADM-01"'))}${field('Nama penyewa', text('name', e.name, 'required placeholder="Nama penyewa"'))}${field('WhatsApp (opsional)', text('phone', e.phone, 'placeholder="Nomor WhatsApp (opsional)"', 'tel'))}${field('Jaminan', `${text('guarantee', e.guarantee, 'list="guarantee-options" placeholder="KTP, SIM, PASPOR, KTM/KTS..."')}<datalist id="guarantee-options">${options(guaranteePresets)}</datalist>`)}${field('Catatan nota (opsional)', text('note', e.note, 'placeholder="Catatan tambahan untuk nota atau serah terima"'))}</div><h2 class="section-start">Alat dan jadwal</h2>${scheduleLocked ? `<p class="warning" role="status">Batas reschedule ${MAX_RESCHEDULES} kali sudah terpakai untuk booking ini. Jadwal ambil dan kembali dikunci sistem; koreksi data penyewa atau tukar alat di jadwal yang sama tetap bisa disimpan.</p>` : ''}${e.lines.map((l, i) => lineView(l, i, scheduleLocked)).join('')}${!e.edit || e.kind === 'booking' ? btn('Tambah baris alat', 'addLine') : ''}</div><aside class="panel checkout"><h2>Tagihan</h2>${field('Diskon (Rp)', number('discount', e.discount))}${field('Biaya tambahan (Rp)', number('fee', e.fee))}${autoLate ? `<p class="late-copy">Denda keterlambatan otomatis: <strong>${rupiah(autoLate)}</strong></p>` : ''}${!e.edit ? field(e.kind === 'booking' ? 'DP diterima (Rp)' : 'Pembayaran diterima (Rp)', number('payment', e.payment)) + method(e.method) : ''}${role === 'owner' ? `<label class="check"><input type="checkbox" name="bypass" ${e.bypass ? 'checked' : ''}> Abaikan jeda persiapan</label>` : ''}<p class="total">Total nota <strong id="invoice-total">${rupiah(amount(e, state.items))}</strong></p><p class="form-error" role="alert"></p><button class="primary" type="submit">${e.edit ? 'Simpan perubahan' : 'Simpan nota'}</button></aside></form>`;
}

function history() {
  const q = query.trim().toLowerCase();
  const rows = state.orders.filter(o => (!filter || status(o) === filter) && (!payFilter || payStatus(o, state.items) === payFilter) && `${o.name} ${o.number}`.toLowerCase().includes(q));
  return title('TRANSAKSI', 'Riwayat nota', 'Cari nota untuk mengambil, mengembalikan, atau memperbarui alat.', btn('Buat nota', 'nav', 'new', 'primary'))
    + `<section class="panel"><div class="filters">${field('Cari nama atau nomor nota', text('query', query, 'id="query" placeholder="Ketik nama penyewa atau nomor nota"'))}${field('Status sewa', `<select id="filter">${options(['', 'Booking', 'Disewa', 'Kembali sebagian', 'Selesai', 'Batal'], filter)}</select>`)}${field('Status bayar', `<select id="payFilter">${options(['', 'Belum bayar', 'DP', 'Sebagian', 'Lunas'], payFilter)}</select>`)}</div>${rows.length ? `<div class="ledger">${rows.map(o => `<article class="ledger-row"><div><strong>${esc(o.name)}</strong><small>${o.number} · ${date(o.created)} WIB</small></div><div>${badge(status(o))} ${badge(payStatus(o, state.items))}</div><strong>${rupiah(amount(o, state.items))}</strong>${btn('Buka nota', 'detail', o.id)}</article>`).join('')}</div>` : empty('Tidak ada nota yang cocok. Hapus pencarian atau ubah filter.')}</section>`;
}

function stock() {
  const rows = state.items.filter(a => (!stockCategory || a.category === stockCategory) && a.name.toLowerCase().includes(query.toLowerCase())), shown = rows.slice(0, state.stockLimit || 18);
  return title('INVENTARIS', 'Stok alat', 'Katalog Aceh Camera; jumlah dan minimum DP dapat diubah untuk simulasi.')
    + `<section class="panel"><div class="filters">${field('Cari alat', text('query', query, 'id="query" placeholder="Contoh: HDMI, FX30, Sigma"'))}${field('Kategori', `<select id="category">${options(['', 'Kamera', 'Lensa', 'Aksesoris'], stockCategory)}</select>`)}</div><p class="result-count">${shown.length} dari ${rows.length} alat</p>${shown.length ? `<div class="ledger">${shown.map(a => { const t = now(); const free = available(state, a, t, wib(Date.now() + 60000), { buffer: 0 }); return `<article class="ledger-row stock-row"><div><strong>${esc(a.name)}</strong><small>${a.category} · mulai ${rupiah(a.rates[6])} / 6 jam</small></div><div><strong>${free} tersedia</strong><small>${a.total} fisik · ${a.damaged} servis</small></div><div><small>Minimum DP</small><strong>${rupiah(a.minDP)}</strong></div>${btn('Ubah stok', 'editStock', a.id)}</article>`; }).join('')}</div>${rows.length > shown.length ? btn('Tampilkan lebih banyak', 'more', '', 'load-more') : ''}` : empty('Alat tidak ditemukan. Coba nama atau kategori lain.')}</section>`;
}

function detail() {
  const o = order(selected);
  if (!o) return empty('Nota tidak ditemukan. Buka kembali dari riwayat.');
  const active = !o.cancelled, booking = active && o.lines.some(l => l.status === 'booking'), pending = active && o.lines.some(l => l.status === 'rented' && outstanding(l)), anyBack = o.lines.some(l => l.returns.length);
  const autoLate = orderLateFee(o, state.items);
  const total = amount(o, state.items);
  const subtotal = o.lines.reduce((n, l) => n + l.qty * l.price, 0);
  const rescheduleAllowed = canReschedule(o);
  const editLabel = booking ? (rescheduleAllowed ? 'Ubah jadwal / tukar alat' : 'Tukar alat / ubah data') : 'Perpanjang / ubah nota';
  return title(o.number, esc(o.name), `Nota demo · ${date(o.created)} WIB · Kode Admin: ${esc(o.adminCode || staffCode())}${o.guarantee ? ` · Jaminan: ${esc(o.guarantee)}` : ''}`, btn('Kembali ke riwayat', 'nav', 'history'))
    + `<div class="invoice-layout"><section class="panel detail-panel"><div class="detail-actions">${badge(status(o))}${badge(payStatus(o, state.items))}${booking ? badge(`Reschedule: ${o.reschedules || 0}/${MAX_RESCHEDULES}${rescheduleAllowed ? '' : ' (maksimal)'}`, rescheduleAllowed ? '' : 'warn') : ''}${booking ? btn('Barang diambil', 'pickup', o.id, 'primary') : ''}${active && (booking || pending) && !anyBack ? btn(editLabel, 'edit', o.id) : ''}${booking ? btn('Batalkan booking', 'cancel', o.id) : ''}${pending ? btn('Kembalikan semua', 'returnAll', o.id) : ''}</div>${o.note ? `<p class="field-note">Catatan nota: ${esc(o.note)}</p>` : ''}<h2>Alat dalam nota</h2>${o.lines.map(l => {
      const late = lineLateFee(l, state.items);
      const lateNote = late.fee > 0 ? `<p class="late-copy"><strong>Denda keterlambatan otomatis: ${rupiah(late.fee)}</strong>${late.activeHours ? ` · Telat ${late.activeHours} jam (${late.activeHours <= LATE_HOURLY_LIMIT ? 'Rp10.000/jam/unit' : 'tarif 6 jam/unit'})` : ''}</p>` : '';
      return `<article class="detail-line"><div><h3>${esc(item(l.item).name)} × ${l.qty}</h3><p>${date(l.start)} s.d. ${date(l.end)} WIB · ${rupiah(l.price)}/unit</p><p>${esc(kindFor(l) || 'Jenis belum dipilih')}</p><p>${l.status === 'booking' ? 'Rencana kelengkapan' : 'Kelengkapan keluar'}: ${checklistText(l.checkOut || l.checkPlan, l.kit)}</p>${l.status === 'rented' ? `<p><strong>${outstanding(l)} masih dibawa</strong> · ${l.qty - outstanding(l)} kembali</p>` : ''}${lateNote}${l.returns.map(r => `<p class="return-note">${date(r.at)} · ${r.qty} kembali · ${esc(r.condition)}${r.lateFee ? ` · Telat ${r.lateHours} jam (denda ${rupiah(r.lateFee)})` : ''}${r.note ? ' · ' + esc(r.note) : ''}${r.checkIn || r.kit?.length ? ' · Kelengkapan masuk: ' + checklistText(r.checkIn, r.kit) : ''}${r.actor ? ' · ' + esc(r.actor) : ''}</p>`).join('')}</div>${pending && l.status === 'rented' && outstanding(l) ? btn('Catat retur', 'return', l.id) : ''}</article>`;
    }).join('')}</section><aside class="panel checkout"><h2>Pembayaran</h2><dl><dt>Subtotal alat</dt><dd>${rupiah(subtotal)}</dd>${o.discount ? `<dt>Diskon</dt><dd>-${rupiah(o.discount)}</dd>` : ''}${autoLate ? `<dt>Denda telat (otomatis)</dt><dd>${rupiah(autoLate)}</dd>` : ''}${o.fee ? `<dt>Biaya tambahan</dt><dd>${rupiah(o.fee)}</dd>` : ''}<dt>Total nota</dt><dd>${rupiah(total)}</dd><dt>Uang bersih diterima</dt><dd>${rupiah(paid(o))}</dd><dt>Sisa bayar</dt><dd>${rupiah(active ? Math.max(0, total - paid(o)) : 0)}</dd></dl>${o.payments.map(p => `<p class="payment-line">${p.kind} · ${p.method} <strong>${rupiah(p.amount)}</strong></p>`).join('')}${active ? btn('Catat pembayaran / biaya', 'payment', o.id) : ''}${paid(o) > 0 ? btn('Catat refund', 'refund', o.id) : ''}<hr>${btn('Cetak PDF', 'print', o.id, 'primary')}${btn('Ringkasan WhatsApp', 'wa', o.id)}</aside></div>`;
}

function ownerPage() {
  return title('PENGATURAN', 'Panel Owner', 'Kelola preferensi demo dan lihat jejak perubahan dari sesi ini.')
    + `<section class="panel form-panel"><div class="tabs" aria-label="Pilihan panel">${['audit', 'settings'].map((x, i) => `<button type="button" data-act="tab" data-id="${x}" aria-pressed="${tab === x}">${['Riwayat perubahan', 'Pengaturan demo'][i]}</button>`).join('')}</div>${tab === 'audit' ? `<h2>Riwayat perubahan</h2>${state.audit.length ? state.audit.map(e => `<article class="detail-line"><div><strong>${esc(e.action)}</strong><p>${esc(e.detail)}</p></div><small>${e.actor} · ${date(e.at)}</small></article>`).join('') : empty('Belum ada perubahan. Buat nota atau ubah stok untuk melihat catatannya di sini.')}` : `<form id="settings"><h2>Pengaturan demo</h2>${field('Jeda persiapan antarsewa (menit)', number('buffer', state.buffer, 'max="1440" required'))}<label class="check"><input type="checkbox" name="finance" ${state.showFinance ? 'checked' : ''}> Tampilkan rekap keuangan ke Admin</label><button class="primary" type="submit">Simpan pengaturan</button></form><hr><h2>Mulai ulang demo</h2><p>Ini hanya menghapus perubahan simulasi di browser ini.</p>${btn('Reset data demo', 'reset', '', 'danger')}`}</section>`;
}

function dialog(dialogTitle, body, submit = 'Simpan') {
  dlg.innerHTML = `<form id="action-form" class="dialog-form"><header><h2 id="dialog-title">${dialogTitle}</h2>${btn('Tutup', 'close')}</header><div class="dialog-body">${body}<p class="form-error" role="alert"></p></div>${submit ? `<footer><button type="submit" class="primary">${submit}</button></footer>` : ''}</form>`;
  if (!dlg.open) dlg.showModal();
}

let action = null;
function handoverFields(l, prefix) {
  const k = kindFor(l);
  return k ? checklistFields(k, {}, prefix) : '<p class="field-note">Jenis alat belum dipilih. Pilih jenis dari nota sebelum mencatat kelengkapan.</p>';
}
function memoryError(check) { return check?.answers.memori === 'Ya' && !check.memory; }

function modal(type, x) {
  action = { type, x };
  const o = order(x) || order(selected);
  if (type === 'editStock') {
    const a = item(x);
    return dialog('Ubah stok', `<p>${esc(a.name)}</p>${field('Jumlah fisik', number('total', a.total, 'required'))}${field('Rusak atau servis', number('damaged', a.damaged, 'required'))}${field('Minimum DP per unit (Rp)', number('minDP', a.minDP, 'required'))}`);
  }
  if (type === 'pickup') {
    return dialog('Barang diambil', o.lines.map(l => `<fieldset class="line"><legend>${esc(item(l.item).name)}</legend><p class="handover-copy">Rencana: ${checklistText(l.checkPlan, l.kit)}. Isi sesuai yang benar-benar diserahkan.</p>${handoverFields(l, `out-${l.id}`)}</fieldset>`).join(''), 'Konfirmasi pengambilan');
  }
  if (type === 'return' || type === 'returnAll') {
    const lines = type === 'return' ? o.lines.filter(l => l.id === x) : o.lines.filter(l => l.status === 'rented' && outstanding(l));
    return dialog(type === 'return' ? 'Catat retur' : 'Kembalikan semua', lines.map(l => {
      const p = `in-${l.id}`;
      const late = lineLateFee(l, state.items);
      const perUnitLate = late.activeHours ? unitLateFee(late.activeHours, lineRate6(l, state.items)) : 0;
      const lateBanner = late.activeHours ? `<p class="late-copy">Telat ${late.activeHours} jam: denda otomatis <strong>${rupiah(perUnitLate)}/unit</strong> akan dikunci saat retur disimpan.</p>` : '';
      return `<fieldset class="line"><legend>${esc(item(l.item).name)}</legend><p>${outstanding(l)} masih dibawa</p>${lateBanner}<p class="handover-copy">Saat keluar: ${checklistText(l.checkOut, l.kit)}</p>${type === 'return' ? field('Jumlah kembali', number(`${p}-qty`, 1, `max="${outstanding(l)}" required`)) : ''}${field('Kondisi', `<select name="${p}-condition"><option>Normal</option><option>Rusak</option></select>`)}${field('Catatan kondisi', text(`${p}-conditionNote`))}${handoverFields(l, p)}</fieldset>`;
    }).join(''), 'Simpan retur');
  }
  if (type === 'payment') {
    const autoLate = orderLateFee(o, state.items);
    const remaining = Math.max(0, amount(o, state.items) - paid(o));
    return dialog('Pembayaran dan biaya', `<p>Sisa tagihan saat ini: <strong>${rupiah(remaining)}</strong>${autoLate ? ` (termasuk denda otomatis ${rupiah(autoLate)})` : ''}.</p>${field('Pembayaran diterima (Rp)', number('value', 0))}${method()}${field('Biaya tambahan lain (Rp)', number('fee', o.fee))}<p class="field-note">Denda keterlambatan dihitung otomatis: Rp10.000/jam/unit untuk 3 jam pertama, lewat 3 jam berlaku tarif 6 jam.</p>`);
  }
  if (type === 'refund' || type === 'cancel') {
    return dialog(type === 'cancel' ? 'Batalkan booking' : 'Catat refund', `<p>Saldo bisa dikembalikan: <strong>${rupiah(paid(o))}</strong>.</p>${type === 'cancel' ? '<p>H-2 hanya panduan. Membatalkan booking langsung melepas stok saat ini juga. Masukkan refund hanya jika uang sudah benar-benar dikembalikan, atau isi 0 jika belum/tanpa refund.</p>' : ''}${field('Nominal refund (Rp)', number('value', 0, `max="${paid(o)}"`))}${method()}${field('Alasan / catatan', text('note'))}`, type === 'cancel' ? 'Batalkan booking' : 'Simpan refund');
  }
  if (type === 'reset') return dialog('Reset data demo?', '<p>Nota dan perubahan simulasi di browser ini akan kembali ke kondisi awal.</p>', 'Reset sekarang');
  if (type === 'wa') {
    const autoLate = orderLateFee(o, state.items);
    const total = amount(o, state.items);
    const msg = `[DEMO] Aceh Camera | ${o.number} | Kode Admin: ${o.adminCode || staffCode()}\nPenyewa: ${o.name}\n${o.lines.map(l => `${item(l.item).name} × ${l.qty}: ${date(l.start)}-${date(l.end)} WIB`).join('\n')}${autoLate ? `\nDenda telat otomatis: ${rupiah(autoLate)}` : ''}\nTotal: ${rupiah(total)}\nTercatat dibayar: ${rupiah(paid(o))}\nSisa bayar: ${rupiah(o.cancelled ? 0 : Math.max(0, total - paid(o)))}`;
    return dialog('Ringkasan WhatsApp', `${field('Pesan demo', `<textarea id="wa-message" rows="8" readonly>${esc(msg)}</textarea>`)}${btn('Salin ringkasan', 'copy')}`, null);
  }
}

function fail(formEl, msg) { formEl.querySelector('.form-error').textContent = msg; }

function submitInvoice(formEl) {
  const e = editor;
  const old = e.edit && order(e.edit);
  const lines = e.lines.map(({ pack, search, ...l }) => {
    const a = item(l.item);
    return {
      ...l,
      rate6: Number.isFinite(l.rate6) && l.rate6 > 0 ? l.rate6 : (a?.rates?.[6] ?? 0),
      kindName: kindFor(l),
      status: e.kind,
      ...(!e.edit && e.kind === 'rented' ? { checkOut: l.checkPlan, checkPlan: undefined } : {}),
    };
  });
  if (!e.name.trim()) return fail(formEl, 'Isi nama penyewa.');
  if (lines.some(l => l.item && !l.kindName)) return fail(formEl, 'Pilih jenis alat untuk setiap baris.');
  if (lines.some(l => memoryError(l.checkOut || l.checkPlan))) return fail(formEl, 'Pilih kapasitas memori pada checklist.');
  if ([e.discount, e.fee, e.payment].some(v => !Number.isInteger(v) || v < 0)) return fail(formEl, 'Nilai pembayaran, diskon, dan biaya harus berupa angka rupiah non-negatif.');
  const rescheduled = Boolean(old && e.kind === 'booking' && scheduleChanged(old.lines, lines));
  if (rescheduled && !canReschedule(old)) {
    return fail(formEl, `Batas reschedule ${MAX_RESCHEDULES} kali untuk booking ini sudah terpakai. Jadwal tidak dapat diubah lagi.`);
  }
  const err = validateLines(state, lines, { exclude: e.edit, bypass: role === 'owner' && e.bypass });
  if (err) return fail(formEl, err);
  const cost = amount({ ...e, lines }, state.items);
  const min = lines.reduce((n, l) => n + (item(l.item)?.minDP || 0) * l.qty, 0);
  const p = old ? deposit(old) : e.payment;
  if (e.kind === 'booking' && (p <= 0 || p < min)) return fail(formEl, `Booking perlu DP diterima minimal ${rupiah(Math.max(1, min))}.`);
  if (!old && e.payment > cost) return fail(formEl, 'Pembayaran tidak boleh melebihi total nota.');
  const patch = { name: e.name.trim(), phone: e.phone, guarantee: e.guarantee, note: e.note.trim(), adminCode: (e.adminCode || staffCode()).trim(), discount: e.discount, fee: e.fee, lines };
  let o = old;
  if (old) {
    Object.assign(old, patch);
    if (rescheduled) old.reschedules = (old.reschedules || 0) + 1;
  } else {
    if (state.prefix !== invoicePrefix()) {
      state.counter = state.orders.filter(v => v.number.startsWith(invoicePrefix())).length;
      state.prefix = invoicePrefix();
    }
    o = {
      ...patch,
      id: id(),
      number: invoicePrefix() + String(++state.counter).padStart(3, '0'),
      created: now(),
      reschedules: 0,
      payments: e.payment ? [{ kind: e.kind === 'booking' ? 'DP' : 'Bayar', amount: e.payment, method: e.method }] : [],
    };
    state.orders.unshift(o);
  }
  log(
    old ? (rescheduled ? 'Booking di-reschedule' : 'Nota diperbarui') : 'Nota dibuat',
    `${o.number} · ${o.name}${rescheduled ? ` · Reschedule ${o.reschedules}/${MAX_RESCHEDULES}` : ''}${e.bypass ? ' · Jeda diabaikan' : ''}`,
  );
  selected = o.id;
  page = 'detail';
  render();
  window.scrollTo(0, 0);
  say('Nota tersimpan di browser ini.');
}

function handleAction(formEl) {
  const f = new FormData(formEl), n = k => Number(f.get(k) || 0), s = k => String(f.get(k) || ''), { type, x } = action, o = order(x) || order(selected);
  let err = '';
  if (type === 'editStock') {
    const a = item(x);
    const used = state.orders.filter(z => !z.cancelled).flatMap(z => z.lines).filter(l => l.item === x && l.status === 'rented').reduce((m, l) => m + outstanding(l), 0);
    if (['total', 'damaged', 'minDP'].some(k => !Number.isInteger(n(k)) || n(k) < 0) || n('damaged') + used > n('total')) {
      err = 'Stok fisik harus cukup untuk unit rusak dan unit yang masih dibawa.';
    } else {
      Object.assign(a, { total: n('total'), damaged: n('damaged'), minDP: n('minDP') });
      log('Stok diperbarui', a.name);
    }
  }
  if (type === 'pickup') {
    const at = now();
    const candidates = o.lines.map(l => ({ ...l, kindName: kindFor(l), start: l.start < at ? l.start : at, status: 'rented', checkOut: readChecklist(f, kindFor(l), `out-${l.id}`) }));
    err = candidates.some(l => memoryError(l.checkOut)) ? 'Pilih kapasitas memori pada checklist.' : validateLines(state, candidates, { exclude: o.id });
    if (!err) { o.lines = candidates; log('Barang diambil', o.number); }
  }
  if (type === 'return' || type === 'returnAll') {
    const lines = o.lines.filter(l => type === 'return' ? l.id === x : l.status === 'rented' && outstanding(l));
    const changes = lines.map(l => {
      const p = `in-${l.id}`;
      return [l, { qty: type === 'return' ? n(`${p}-qty`) : outstanding(l), condition: s(`${p}-condition`), note: s(`${p}-conditionNote`), checkIn: readChecklist(f, kindFor(l), p), at: now(), actor: person() }];
    });
    for (const [l, r] of changes) {
      err = memoryError(r.checkIn) ? 'Pilih kapasitas memori pada checklist.' : addReturn(structuredClone(item(l.item)), structuredClone(l), r);
      if (err) break;
    }
    if (!err) {
      for (const [l, r] of changes) addReturn(item(l.item), l, r);
      log(type === 'return' ? 'Retur dicatat' : 'Seluruh sisa unit kembali', `${o.number} · ${changes.reduce((v, [, r]) => v + r.qty, 0)} unit`);
    }
  }
  if (type === 'payment') {
    const total = amount({ ...o, fee: n('fee') }, state.items);
    if (!Number.isInteger(n('fee')) || n('fee') < 0 || !Number.isInteger(n('value')) || n('value') < 0 || n('value') > Math.max(0, total - paid(o))) {
      err = 'Isi nominal yang valid dan tidak melebihi sisa tagihan.';
    } else {
      o.fee = n('fee');
      if (n('value')) o.payments.push({ kind: 'Bayar', amount: n('value'), method: s('method'), at: now() });
      log('Pembayaran / biaya diperbarui', o.number);
    }
  }
  if (type === 'refund' || type === 'cancel') {
    err = recordRefund(o, n('value'), s('method'));
    if (!err) {
      if (type === 'cancel') o.cancelled = true;
      log(type === 'cancel' ? 'Booking dibatalkan' : 'Refund dicatat', `${o.number} · ${rupiah(n('value'))}${s('note') ? ' · ' + s('note') : ''}`);
    }
  }
  if (type === 'reset') { state = seed(); state.role = role; save(); go('home'); }
  if (err) return fail(formEl, err);
  dlg.close();
  render();
  say(type === 'reset' ? 'Data demo sudah direset.' : 'Perubahan tersimpan.');
}

function renderFocus(el) {
  const name = el.name, elId = el.id, li = el.closest('[data-line]')?.dataset.line, pos = el.selectionStart;
  render();
  const target = elId ? $(`#${elId}`) : li !== undefined ? $(`[data-line="${li}"] [name="${name}"]`) : $(`#invoice [name="${name}"]`);
  target?.focus({ preventScroll: true });
  if (pos !== null && target?.setSelectionRange) try { target.setSelectionRange(pos, pos); } catch {}
}

document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'query') { query = t.value; state.stockLimit = 18; renderFocus(t); return; }
  if (!t.closest('#invoice')) return;
  const lineEl = t.closest('[data-line]');
  if (lineEl) {
    const l = editor.lines[Number(lineEl.dataset.line)];
    if (t.name === 'search') {
      l.search = t.value;
      if (l.item) { l.item = ''; l.kit = []; l.rate6 = 0; delete l.kindName; delete l.checkOut; delete l.checkPlan; renderFocus(t); openResults($(`#${t.id}`)); }
      else openResults(t);
    } else if (t.name.startsWith(`line-${lineEl.dataset.line}-`)) {
      l.checkPlan = readChecklist(new FormData(t.form), kindFor(l), `line-${lineEl.dataset.line}`);
    } else if (['qty', 'price'].includes(t.name)) {
      l[t.name] = Number(t.value);
    }
  } else if (['discount', 'fee', 'payment'].includes(t.name)) {
    editor[t.name] = Number(t.value);
  } else if (['name', 'phone', 'guarantee', 'note', 'adminCode', 'method'].includes(t.name)) {
    editor[t.name] = t.value;
  }
  if ($('#invoice-total')) $('#invoice-total').textContent = rupiah(amount(editor, state.items));
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'filter' || t.id === 'payFilter' || t.id === 'category') {
    if (t.id === 'filter') filter = t.value;
    if (t.id === 'payFilter') payFilter = t.value;
    if (t.id === 'category') { stockCategory = t.value; state.stockLimit = 18; }
    renderFocus(t);
    return;
  }
  if (!t.closest('#invoice')) return;
  const row = t.closest('[data-line]');
  if (row && t.name === 'kindName') {
    const l = editor.lines[Number(row.dataset.line)];
    l.kindName = t.value;
    delete l.checkPlan;
    renderFocus(t);
    return;
  }
  if (row && ['pack', 'start', 'end'].includes(t.name)) {
    const l = editor.lines[Number(row.dataset.line)];
    l[t.name] = t.value;
    const a = item(l.item);
    if (t.name === 'pack' && a && l.pack !== 'custom') {
      const v = Number(l.pack);
      l.price = a.rates[v] ?? a.rates[24] * (v / 24);
    }
    if (['pack', 'start'].includes(t.name) && l.pack !== 'custom') l.end = suggested(l.start, l.pack);
    renderFocus(t);
  } else if (t.name === 'kind' || t.name === 'bypass') {
    if (t.name === 'kind') editor.kind = t.value;
    else editor.bypass = t.checked;
    renderFocus(t);
  }
});

document.addEventListener('pointerdown', e => {
  if (e.target.closest('[data-act="pick"]')) e.preventDefault();
  else for (const input of document.querySelectorAll('.picker input[aria-expanded="true"]')) if (!input.closest('.picker').contains(e.target)) closeResults(input);
});

document.addEventListener('focusout', e => {
  if (e.target.matches('.picker input') && !e.target.closest('.picker').contains(e.relatedTarget)) closeResults(e.target);
});

document.addEventListener('keydown', e => {
  const input = e.target;
  if (!input.matches('.picker input')) return;
  if (e.key === 'Escape') { closeResults(input); return; }
  if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
  if (input.getAttribute('aria-expanded') === 'false') {
    if (e.key === 'Enter') return;
    openResults(input);
  }
  const list = [...input.closest('.picker').querySelectorAll('[role="option"][aria-disabled="false"]')];
  const j = list.findIndex(x => x.id === input.getAttribute('aria-activedescendant'));
  e.preventDefault();
  if (e.key === 'Enter') { pick(input, list[j]); return; }
  if (!list.length) return;
  const next = list[j < 0 ? (e.key === 'ArrowDown' ? 0 : list.length - 1) : (j + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length];
  list.forEach(x => x.setAttribute('aria-selected', String(x === next)));
  input.setAttribute('aria-activedescendant', next.id);
  next.scrollIntoView({ block: 'nearest' });
});

document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'invoice') submitInvoice(f);
  if (f.id === 'action-form' && action) handleAction(f);
  if (f.id === 'settings' && role === 'owner') {
    const d = new FormData(f);
    state.buffer = Number(d.get('buffer'));
    state.showFinance = d.has('finance');
    log('Pengaturan demo diperbarui', `${state.buffer} menit jeda`);
    render();
    say('Pengaturan tersimpan.');
  }
});

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act],[data-nav]');
  if (!el) return;
  const a = el.dataset.act, x = el.dataset.id;
  if (el.dataset.nav) { e.preventDefault(); go(el.dataset.nav); return; }
  if (a === 'role') { role = x; state.role = x; save(); go('home'); }
  else if (a === 'switch') { role = ''; state.role = ''; save(); render(); }
  else if (a === 'nav') go(x);
  else if (a === 'period') { period = x; render(); $(`[data-act="period"][data-id="${x}"]`)?.focus(); }
  else if (a === 'detail') { selected = x; page = 'detail'; render(); window.scrollTo(0, 0); }
  else if (a === 'addLine') {
    const last = editor.lines.at(-1);
    const old = editor.edit && order(editor.edit);
    const lockSchedule = Boolean(old && editor.kind === 'booking' && !canReschedule(old));
    editor.lines.push({
      ...makeLine('', last.start, lockSchedule ? last.end : suggested(last.start, '6'), 1, 0, editor.kind),
      pack: lockSchedule ? 'custom' : '6',
      search: '',
    });
    render();
    $(`[data-line="${editor.lines.length - 1}"] [name="search"]`)?.focus();
  }
  else if (a === 'removeLine') { editor.lines.splice(Number(x), 1); render(); }
  else if (a === 'edit') { editor = makeEditor(order(x)); page = 'new'; render(); window.scrollTo(0, 0); }
  else if (a === 'pick') pick(el.closest('.picker').querySelector('input'), el);
  else if (a === 'more') { state.stockLimit = (state.stockLimit || 18) + 18; render(); }
  else if (a === 'tab') { tab = x; render(); $(`[data-act="tab"][data-id="${x}"]`)?.focus(); }
  else if (a === 'close') dlg.close();
  else if (a === 'print') {
    const label = el.textContent;
    el.disabled = true;
    el.textContent = 'Menyiapkan PDF...';
    try {
      const { downloadReceipt } = await import('./receipt.js');
      const targetOrder = order(x);
      await downloadReceipt(targetOrder, state.items, targetOrder?.adminCode || staffCode());
      say('PDF kwitansi diunduh.');
    } catch (error) {
      console.error('Pembuatan kwitansi gagal:', error);
      say('PDF belum bisa diunduh. Coba lagi.');
    } finally {
      el.disabled = false;
      el.textContent = label;
    }
  }
  else if (a === 'copy') {
    const t = $('#wa-message');
    try {
      await navigator.clipboard.writeText(t.value);
      dlg.close();
      say('Ringkasan disalin. Tidak ada pesan yang dikirim.');
    } catch {
      t.select();
      say('Teks dipilih. Gunakan Salin untuk menyalin ringkasan.');
    }
  }
  else modal(a, x);
});

render();
