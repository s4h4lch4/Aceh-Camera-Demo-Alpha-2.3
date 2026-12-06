const CAMERA = 'Kamera non-Camcorder';
const CAMCORDER = 'Camcorder';
const ACTION_CAM = 'Action Cam';
const LENS = 'Lensa';
const ACCESSORY = 'Aksesoris';

const templates = new Map([
  [CAMERA, {
    labels: ['Lensa kit', 'tutup cover lensa', 'tutup cover body', 'dock charger single', 'dock charger double', 'baterai 2 pcs', 'kabel charger', 'memori', 'tas kamera'],
    capacities: ['16 GB', '32 GB', '64 GB', '128 GB'],
  }],
  [CAMCORDER, {
    labels: ['Charger', 'memori', 'dock charger direct to camera', 'baterai NPF 970 mAh 2 pcs', 'tutup lensa', 'tas kamera'],
    capacities: ['64 GB', '128 GB'],
  }],
  [ACTION_CAM, {
    labels: ['Charger set kabel', 'memori', 'baterai 2 pcs', 'underwater case', 'bumper case', 'strap safety', 'bobber underwater', 'selfie stick'],
    capacities: ['32 GB', '64 GB', '128 GB'],
  }],
  [LENS, { labels: ['Pouch', 'hood lensa', 'cover depan lensa', 'cover belakang lensa'] }],
  [ACCESSORY, { labels: ['Unit Utama', 'Baterai / Kabel Power', 'Charger / Case', 'Mounting / Plate', 'Tas / Hardcase'] }],
]);

export const CHECKLIST_KINDS = Object.freeze([...templates.keys()]);
export const normalizeKind = kindName => kindName === 'Aksesoris lain' ? ACCESSORY : (kindName ?? '');

const cameraKinds = [
  [/^sony\s+(?:nx(?:100|200)|fdr-ax43)\b|\b(?:camcorder|handycam)\b/i, CAMCORDER],
  [/^dji\s+osmo\s+action\b|^insta360\s+(?:ace|x\d+)\b|^gopro\s+hero\b/i, ACTION_CAM],
  [/^dji\s+(?:flip|mini|air|mavic|avata)\b/i, ''],
];

export function inferKind(item) {
  const name = item?.name?.trim() ?? '';
  switch (item?.category) {
    case 'Kamera':
      return name ? (cameraKinds.find(([pattern]) => pattern.test(name))?.[1] ?? CAMERA) : '';
    case 'Lensa': return LENS;
    case 'Aksesoris':
    case 'Lighting':
    case 'Audio': return ACCESSORY;
    default: return '';
  }
}

const answerName = (prefix, index) => `${prefix}-answer-${index}`;
const validAnswer = answer => answer === 'Ya' || answer === 'Tidak';
const text = value => typeof value === 'string' ? value : '';
const escapeHtml = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function option(value, selected, label = value) {
  return `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;
}

export function checklistFields(kindName, value = {}, prefix = 'check') {
  const template = templates.get(normalizeKind(kindName));
  if (!template) return '';
  const answers = template.labels.map((label, index) => {
    const answer = value?.answers?.[label];
    const selected = validAnswer(answer) ? answer : '';
    return `<label class="field"><span>${escapeHtml(label)}</span><select aria-label="${escapeHtml(label)}" name="${escapeHtml(answerName(prefix, index))}">${option('', selected, 'Belum dicek')}${option('Ya', selected)}${option('Tidak', selected)}</select></label>`;
  }).join('');
  const memory = template.capacities ? `<label class="field"><span>Kapasitas memori</span><select name="${escapeHtml(`${prefix}-memory`)}">${option('', value?.memory, 'Pilih kapasitas')}${template.capacities.map(capacity => option(capacity, value?.memory)).join('')}</select></label>` : '';
  const note = `<label class="field"><span>Catatan</span><textarea name="${escapeHtml(`${prefix}-note`)}">\n${escapeHtml(text(value?.note))}</textarea></label>`;
  return `<fieldset class="checklist"><legend>Checklist kelengkapan</legend><div class="grid two">${answers}${memory}</div>${note}</fieldset>`;
}

export function readChecklist(formData, kindName, prefix = 'check') {
  const result = { answers: {}, memory: '', note: '' };
  const template = templates.get(normalizeKind(kindName));
  if (!template) return result;
  for (const [index, label] of template.labels.entries()) {
    const answer = formData.get(answerName(prefix, index));
    if (validAnswer(answer)) result.answers[label] = answer;
  }
  const memory = formData.get(`${prefix}-memory`);
  if (result.answers.memori === 'Ya' && template.capacities?.includes(memory)) result.memory = memory;
  result.note = text(formData.get(`${prefix}-note`)).trim();
  return result;
}

export function checklistSummary(value) {
  const parts = Object.entries(value?.answers ?? {})
    .filter(([, answer]) => validAnswer(answer))
    .map(([label, answer]) => `${label}: ${answer}`);
  if (!parts.length) parts.push('Belum dicek');
  const memory = text(value?.memory).trim();
  const note = text(value?.note).trim();
  if (value?.answers?.memori === 'Ya' && memory) parts.push(`Kapasitas memori: ${memory}`);
  if (note) parts.push(`Catatan: ${note}`);
  return escapeHtml(parts.join(' · '));
}
