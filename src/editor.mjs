import { dateFields, startFromDate, startFromDuration } from './time.mjs';
import { createWidget, normalizeWebPhoto, PHOTO_KEYS, THEMES, themeColors } from './widget.mjs';
import { decodeWidget, encodeWidget, MAX_WIDGET_BYTES, mergeWidget } from './sync.mjs?v=shared-1';
import { optimizeUpload } from './photos.mjs';
import { showPhoto } from './view.mjs';

const byId = id => document.getElementById(id);
const editor = byId('editor');
const workspace = byId('workspace');
const tabs = [...editor.querySelectorAll('[role="tab"]')];
const settingsButton = byId('settings-button');
const date = byId('start-date');
const time = byId('start-time');
const durationForm = byId('duration-form');
const durationFields = ['days', 'hours', 'minutes'].map(unit => [unit, byId(`duration-${unit}`)]);
const selectors = {
  'style-font': 'font', 'style-shape': 'shape', 'style-density': 'density',
  'timer-format': 'format', 'timer-clock': 'clock', 'cover-position': 'coverPosition',
};
const textFields = [
  [byId('input-first'), 36, (widget, value) => { widget.names[0] = value; }],
  [byId('input-second'), 36, (widget, value) => { widget.names[1] = value; }],
  [byId('input-title'), 44, (widget, value) => { widget.title = value; }],
  [byId('input-note'), 140, (widget, value) => { widget.note = value; }],
];
const colorFields = [...editor.querySelectorAll('[data-color]')];
const blockFields = [...editor.querySelectorAll('[data-block]')];
const photoTitles = { first: 'Первый аватар', second: 'Второй аватар', cover: 'Общее фото' };
const themeButtons = new Map();
const photoSlots = new Map();
const saveButton = byId('save-widget');
const saveStatus = byId('save-status');

let draft = createWidget();
let editorOpen = false;
let startMode = 'date';
let durationPending = false;
let onPreview;
let onSave;
let base;
let conflict;
let editSession = 0;
let edits = 0;
let saving = false;

function changed() {
  ++edits;
  if (conflict) clearConflict();
  if (!saving) saveStatus.textContent = 'Есть несохранённые изменения';
  onPreview(draft);
}

function setEditor(open) {
  editorOpen = open;
  editor.hidden = !editorOpen;
  workspace.dataset.editor = editorOpen ? 'open' : 'closed';
  delete workspace.dataset.preview;
  byId('back-editor').hidden = true;
  settingsButton.setAttribute('aria-expanded', String(editorOpen));
}

function switchTab(panel, focus = false) {
  for (const tab of tabs) {
    const selected = tab.dataset.tab === panel;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId(tab.getAttribute('aria-controls')).hidden = !selected;
    if (selected && focus) tab.focus({ preventScroll: true });
  }
}

function startError(message) {
  const status = byId('start-error');
  status.hidden = !message;
  status.textContent = message;
  for (const input of [date, time, ...durationFields.map(([, field]) => field)]) {
    if (message && (startMode === 'date') === (input === date || input === time)) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
}

function selectStartMode(mode) {
  if (mode === 'date' && startMode !== mode) syncDate();
  startMode = mode;
  const useDate = mode === 'date';
  byId('date-fields').hidden = !useDate;
  durationForm.hidden = useDate;
  editor.querySelector(`input[name="start-mode"][value="${mode}"]`).checked = true;
  startError('');
  byId('start-hint').textContent = useDate ? `Часовой пояс — ${draft.zone}. Без времени считаем с полуночи.` : 'Продолжим отсчёт с введённого времени.';
}

function syncDate() {
  date.max = dateFields(Date.now(), draft.zone).date;
  const fields = draft.start === null ? { date: '', time: '' } : dateFields(draft.start, draft.zone);
  date.value = fields.date;
  time.value = fields.time;
}

function dateInputIssue() {
  if (date.validity.badInput) return 'Введи дату начала целиком.';
  if (time.validity.badInput) return 'Введи время целиком или оставь поле пустым.';
  return '';
}

function applyDate() {
  const issue = dateInputIssue();
  if (issue) {
    startError(issue);
    return;
  }
  try {
    draft.start = startFromDate(date.value, time.value, draft.zone);
    startError('');
    changed();
  } catch (error) {
    startError(error.message);
  }
}

function applyDuration(event) {
  event.preventDefault();
  if (durationFields.some(([, field]) => field.validity.badInput)) {
    startError('Длительность нужно ввести целыми числами от нуля.');
    return;
  }
  try {
    draft.start = startFromDuration(Object.fromEntries(durationFields.map(([unit, field]) => [unit, field.value])));
    draft.format = 'days';
    byId('timer-format').value = draft.format;
    durationPending = false;
    startError('');
    syncDate();
    byId('start-hint').textContent = 'Отсчёт идёт с введённого времени.';
    changed();
  } catch (error) {
    startError(error.message);
  }
}

function syncColors() {
  for (const input of colorFields) input.value = draft.colors[input.dataset.color];
  for (const [theme, button] of themeButtons) {
    const selected = theme === draft.theme && Object.keys(draft.colors).every(key => draft.colors[key] === THEMES[theme][key]);
    button.setAttribute('aria-pressed', String(selected));
  }
}

function makeThemes() {
  for (const [theme, colors] of Object.entries(THEMES)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme';
    const swatch = document.createElement('span');
    swatch.className = 'theme-swatch';
    swatch.setAttribute('aria-hidden', 'true');
    swatch.style.setProperty('--swatch-bg', colors.background);
    swatch.style.setProperty('--swatch-accent', colors.accent);
    button.append(swatch, colors.label);
    button.addEventListener('click', () => {
      draft.theme = theme;
      draft.colors = themeColors(theme);
      syncColors();
      changed();
    });
    themeButtons.set(theme, button);
    byId('theme-list').append(button);
  }
}

function photoMessage(slot, message) {
  slot.status.hidden = !message;
  slot.status.textContent = message;
}

function refreshPhoto(key) {
  const slot = photoSlots.get(key);
  const value = draft.photos[key];
  showPhoto(slot.image, value);
  slot.remove.hidden = !value;
  slot.label.textContent = value ? 'Заменить' : 'Загрузить';
  slot.file.setAttribute('aria-label', `${slot.label.textContent}: ${photoTitles[key].toLocaleLowerCase('ru')}`);
  slot.url.value = value.startsWith('https:') ? value : '';
}

function setPhoto(key, value) {
  const slot = photoSlots.get(key);
  ++slot.revision;
  slot.busy = false;
  draft.photos[key] = value;
  photoMessage(slot, '');
  refreshPhoto(key);
  changed();
}

async function readPhoto(key, slot) {
  const file = slot.file.files[0];
  if (!file) return;
  slot.file.value = '';
  const owner = draft;
  const revision = ++slot.revision;
  slot.busy = true;
  photoMessage(slot, 'Подготавливаем фото…');
  try {
    const result = await optimizeUpload(file, key);
    if (slot.revision === revision && draft === owner) setPhoto(key, result);
  } catch (error) {
    if (slot.revision === revision && draft === owner) photoMessage(slot, error.message);
  } finally {
    if (slot.revision === revision) slot.busy = false;
  }
}

function makePhotoSlots() {
  for (const key of PHOTO_KEYS) {
    const block = byId('photo-slot-template').content.firstElementChild.cloneNode(true);
    block.querySelector('[data-photo-title]').textContent = photoTitles[key];
    const slot = {
      image: block.querySelector('img'), label: block.querySelector('[data-upload-label]'),
      status: block.querySelector('[data-photo-message]'), remove: block.querySelector('[data-remove]'),
      file: block.querySelector('input[type="file"]'), url: block.querySelector('input[type="url"]'),
      revision: 0, busy: false,
    };
    slot.file.id = `file-${key}`;
    slot.url.setAttribute('aria-label', `HTTPS-ссылка: ${photoTitles[key].toLocaleLowerCase('ru')}`);
    slot.file.addEventListener('change', () => readPhoto(key, slot));
    slot.remove.addEventListener('click', () => setPhoto(key, ''));
    block.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const remote = normalizeWebPhoto(slot.url.value);
      if (remote) setPhoto(key, remote);
      else photoMessage(slot, 'Вставь прямой адрес изображения, который начинается с https://.');
    });
    photoSlots.set(key, slot);
    byId('photo-slots').append(block);
  }
}

function restoreEditor() {
  const values = [...draft.names, draft.title, draft.note];
  textFields.forEach(([input], index) => { input.value = values[index]; });
  syncDate();
  for (const [, input] of durationFields) input.value = '';
  durationPending = false;
  selectStartMode('date');
  for (const [id, key] of Object.entries(selectors)) byId(id).value = draft[key];
  for (const input of blockFields) input.checked = draft.blocks[input.dataset.block];
  syncColors();
  for (const key of PHOTO_KEYS) {
    const slot = photoSlots.get(key);
    ++slot.revision;
    slot.busy = false;
    photoMessage(slot, '');
    refreshPhoto(key);
  }
  updateCount();
}

export function resetEditor() {
  ++editSession;
  draft = createWidget();
  base = null;
  edits = 0;
  clearConflict();
  editor.inert = false;
  saving = false;
  saveButton.disabled = false;
  saveStatus.textContent = '';
  for (const section of editor.querySelectorAll('details')) section.open = false;
  restoreEditor();
  setEditor(false);
}

export function showEditor(widget, revision, importing = false) {
  if (!editorOpen) {
    draft = structuredClone(widget);
    base = { widget, revision };
    restoreEditor();
    switchTab('couple');
    saveStatus.textContent = revision ? '' : 'Укажи дату или введи время вместе.';
  }
  setEditor(true);
  tabs.find(tab => tab.getAttribute('aria-selected') === 'true').focus({ preventScroll: true });
  if (importing) {
    changed();
    saveStatus.textContent = 'Проверь старый виджет и нажми «Сохранить».';
  } else onPreview(draft);
}

export function unsavedEditorChanges() {
  return editorOpen && (edits > 0 || !byId('start-error').hidden || (startMode === 'duration' && durationPending)
    || [...photoSlots.values()].some(slot => slot.busy));
}

export function remoteUpdate(data) {
  if (!editorOpen || saving || data.revision <= base.revision) return;
  if (unsavedEditorChanges()) {
    saveStatus.textContent = 'Виджет изменился. При сохранении сверим ваши правки.';
    return;
  }
  base = data;
  draft = structuredClone(data.widget);
  restoreEditor();
  onPreview(draft);
  saveStatus.textContent = 'Загружены свежие изменения.';
}

function clearConflict() {
  conflict = null;
  byId('editor-conflict').hidden = true;
  byId('conflict-fields').textContent = '';
}

const fieldNames = {
  'names.0': 'первое имя', 'names.1': 'второе имя', start: 'дата и время', theme: 'цвета',
  title: 'заголовок', note: 'подпись', font: 'шрифт', shape: 'форма аватаров', density: 'плотность',
  coverPosition: 'кадр обложки', format: 'формат счётчика', clock: 'часы',
  'photos.first': 'первый аватар', 'photos.second': 'второй аватар', 'photos.cover': 'обложка',
};

function resolveConflict(useRemote) {
  if (!conflict) return;
  draft = useRemote ? mergeWidget(base.widget, conflict.remote, draft).widget : conflict.widget;
  base = { widget: conflict.remote, revision: conflict.revision };
  clearConflict();
  restoreEditor();
  changed();
  saveStatus.textContent = 'Проверь результат и нажми «Сохранить».';
}
byId('accept-remote').addEventListener('click', () => resolveConflict(true));
byId('keep-local').addEventListener('click', () => resolveConflict(false));

function updateCount() {
  byId('note-count').textContent = `${Array.from(byId('input-note').value).length} / 140`;
}
byId('input-note').addEventListener('input', updateCount);

async function saveDraft() {
  if (saving || !editorOpen) return;
  const dateIssue = startMode === 'date' ? dateInputIssue() : '';
  if (draft.start === null || draft.start > Date.now() || dateIssue || !byId('start-error').hidden || (startMode === 'duration' && durationPending)) {
    switchTab('couple', true);
    if (draft.start > Date.now()) startError('Дата начала не может быть в будущем.');
    else if (dateIssue) startError(dateIssue);
    else if (byId('start-error').hidden) startError(startMode === 'date' ? 'Укажи дату начала.' : 'Сначала примени длительность.');
    (startMode === 'date' ? date : durationFields[0][1]).focus();
    return;
  }
  if ([...photoSlots.values()].some(slot => slot.busy)) {
    switchTab('couple', true);
    editor.querySelector('.photo-settings').open = true;
    saveStatus.textContent = 'Подожди загрузки фотографии.';
    return;
  }
  const version = editSession;
  saving = saveButton.disabled = editor.inert = true;
  saveStatus.textContent = 'Сохраняем…';
  try {
    const result = await onSave(structuredClone(draft), base);
    if (version !== editSession) return;
    if (result?.conflicts) {
      conflict = result;
      byId('conflict-fields').textContent = result.conflicts.map(key => fieldNames[key] || 'блоки').join(', ');
      byId('editor-conflict').hidden = false;
      saveStatus.textContent = '';
      byId('editor-conflict').scrollIntoView({ block: 'nearest' });
      return;
    }
    resetEditor();
    onPreview(null);
    settingsButton.focus();
  } catch (error) {
    if (version === editSession) saveStatus.textContent = error.message;
  } finally {
    if (version === editSession) saving = saveButton.disabled = editor.inert = false;
  }
}

function downloadBackup() {
  try {
    const url = URL.createObjectURL(new Blob([encodeWidget(draft)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'love-widget.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    saveStatus.textContent = error.message;
  }
}

async function uploadBackup(event) {
  const input = event.currentTarget;
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const version = editSession;
  try {
    if (file.size > MAX_WIDGET_BYTES) throw new Error('Размер файла виджета превышен.');
    const widget = decodeWidget(await file.text());
    if (version !== editSession || saving) return;
    if (unsavedEditorChanges() && !window.confirm('Заменить несохранённые изменения резервной копией?')) return;
    draft = widget;
    restoreEditor();
    changed();
    saveStatus.textContent = 'Копия открыта. Нажми «Сохранить», чтобы обновить общий виджет.';
  } catch (error) {
    if (version === editSession) saveStatus.textContent = error.message;
  }
}

byId('close-editor').addEventListener('click', () => {
  if (saving || (unsavedEditorChanges() && !window.confirm('Закрыть настройки без сохранения?'))) return;
  resetEditor();
  onPreview(null);
  settingsButton.focus();
});
byId('to-preview').addEventListener('click', () => {
  workspace.dataset.preview = 'true';
  byId('back-editor').hidden = false;
  settingsButton.setAttribute('aria-expanded', 'false');
  settingsButton.focus();
  window.scrollTo(0, 0);
});
byId('back-editor').addEventListener('click', () => {
  setEditor(true);
  tabs.find(tab => tab.getAttribute('aria-selected') === 'true').focus();
});
byId('reset-changes').addEventListener('click', () => {
  if (!base || !window.confirm('Вернуть настройки к исходному состоянию?')) return;
  draft = structuredClone(base.widget);
  edits = base.revision ? 0 : 1;
  clearConflict();
  restoreEditor();
  onPreview(draft);
  saveStatus.textContent = 'Изменения отменены.';
});

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  tab.addEventListener('keydown', event => {
    const destinations = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 };
    if (!Object.hasOwn(destinations, event.key)) return;
    event.preventDefault();
    switchTab(tabs[destinations[event.key]].dataset.tab, true);
  });
}
for (const [input, max, write] of textFields) {
  input.addEventListener('input', event => {
    if (event.isComposing) return;
    const visible = Array.from(input.value).slice(0, max).join('');
    if (visible !== input.value) input.value = visible;
    write(draft, visible.trim());
    changed();
  });
}
for (const rf of editor.querySelectorAll('input[name="start-mode"]')) rf.addEventListener('change', () => selectStartMode(rf.value));
date.addEventListener('focus', () => { date.max = dateFields(Date.now(), draft.zone).date; });
date.addEventListener('change', applyDate);
time.addEventListener('change', applyDate);
durationForm.addEventListener('submit', applyDuration);
durationForm.addEventListener('input', () => {
  durationPending = true;
  startError('');
  byId('start-hint').textContent = 'Нажми «Применить длительность», чтобы обновить отсчёт.';
});
for (const [id, key] of Object.entries(selectors)) {
  const field = byId(id);
  field.addEventListener('change', () => {
    draft[key] = field.value;
    changed();
  });
}
for (const input of colorFields) input.addEventListener('input', () => {
  draft.colors[input.dataset.color] = input.value;
  syncColors();
  changed();
});
for (const input of blockFields) input.addEventListener('change', () => {
  draft.blocks[input.dataset.block] = input.checked;
  changed();
});

saveButton.addEventListener('click', saveDraft);
byId('download-backup').addEventListener('click', downloadBackup);
byId('backup-input').addEventListener('change', uploadBackup);

export function configureEditor({ preview, save }) {
  onPreview = preview;
  onSave = save;
  makeThemes();
  makePhotoSlots();
}
