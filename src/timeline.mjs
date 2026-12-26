import { visibleMoments } from './moments.mjs';
import { anniversary, dateFields } from './time.mjs';

const byId = id => document.getElementById(id);
const dialog = byId('moment-dialog');
const form = byId('moment-form');
const status = byId('timeline-status');
const list = byId('moment-list');
const filters = document.querySelectorAll('[data-filter]');
const dateLabel = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const empty = {
  all: 'Добавьте первое свидание, любимую поездку или план на выходные.',
  plans: 'Здесь появятся события с будущей датой.',
  memories: 'Здесь будут ваши воспоминания.',
  hearts: 'Нажми на сердечко у события, чтобы отметить его.',
};
let session;
let rows = [];
let filter = 'all';
let limit = 8;
let editing;
let initial;
let day;
let loading;
let errorText;

function today() {
  return dateFields(Date.now(), session.widget.zone).date;
}

function card(row) {
  const node = byId('moment-template').content.firstElementChild.cloneNode(true);
  const time = node.querySelector('time');
  time.dateTime = row.date;
  const when = dateLabel.format(new Date(`${row.date}T00:00:00Z`));
  time.textContent = row.date === day ? `Сегодня · ${when}` : row.date > day ? `В планах · ${when}` : when;
  node.querySelector('h3').textContent = row.title;
  node.querySelector('p').textContent = row.note;
  const mine = row.author === session.uid;
  node.querySelector('small').textContent = mine ? 'Твоя запись' : 'Запись партнёра';
  const edit = node.querySelector('[data-edit]');
  if (mine) edit.addEventListener('click', () => show(row));
  else edit.remove();
  const heart = node.querySelector('[data-heart]');
  const liked = session.uid === session.pairId ? row.ownerHeart : row.partnerHeart;
  const count = Number(row.ownerHeart) + Number(row.partnerHeart);
  heart.querySelector('span').textContent = count || '';
  heart.setAttribute('aria-pressed', String(liked));
  heart.setAttribute('aria-label', `${liked ? 'Убрать сердечко' : 'Поставить сердечко'} · ${count}`);
  heart.disabled = session.pending.has(row.id);
  heart.addEventListener('click', async () => {
    const current = session;
    current.pending.add(row.id);
    heart.disabled = true;
    try {
      await current.cloud.toggleHeart(current.pairId, row.id);
    } catch (error) {
      if (current === session) status.textContent = current.explain(error);
    } finally {
      current.pending.delete(row.id);
      if (session === current) {
        const button = list.querySelector(`[data-row="${CSS.escape(row.id)}"] [data-heart]`);
        if (button) button.disabled = false;
      }
    }
  });
  node.dataset.row = row.id;
  return node;
}

function render() {
  if (!session) return;
  day = today();
  for (const button of filters) button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  const visible = visibleMoments(rows, filter, day);
  status.textContent = errorText || (loading ? 'Загрузка…' : visible.length ? '' : empty[filter]);
  list.replaceChildren(...visible.slice(0, limit).map(card));
  byId('more-moments').hidden = visible.length <= limit;
}

function values() {
  return Object.fromEntries(new FormData(form));
}

function show(row, preset = {}) {
  editing = row;
  byId('moment-heading').textContent = row ? 'Изменить событие' : 'Новое событие';
  byId('moment-title').value = row?.title ?? preset.title ?? '';
  byId('moment-date').value = row?.date ?? preset.date ?? today();
  byId('moment-note').value = row?.note ?? '';
  byId('moment-error').textContent = '';
  byId('delete-moment').hidden = !row;
  initial = JSON.stringify(values());
  dialog.showModal();
}

export function momentChanged() {
  return dialog.open && initial !== JSON.stringify(values());
}

function close() {
  if (form.inert || (momentChanged() && !window.confirm('Закрыть событие без сохранения?'))) return;
  dialog.close();
  form.reset();
  initial = editing = null;
}

async function submit(remove) {
  if (!session || form.inert) return;
  if (remove && (!editing || !window.confirm('Удалить событие из общей истории?'))) return;
  const current = session;
  byId('moment-error').textContent = '';
  form.inert = true;
  try {
    const fields = values();
    if (remove) await current.cloud.deleteMoment(current.pairId, editing);
    else await current.cloud.saveMoment(current.pairId, editing, fields);
    if (current !== session) return;
    if (!remove) {
      if (filter !== 'all') filter = fields.date > today() ? 'plans' : 'memories';
      const index = visibleMoments(rows, filter, today()).findIndex(item => item.date === fields.date && item.title === fields.title.trim());
      limit = Math.max(8, index + 1);
    }
    dialog.close();
    form.reset();
    initial = editing = null;
    render();
  } catch (error) {
    if (current === session) byId('moment-error').textContent = current.explain(error);
  } finally {
    if (current === session) form.inert = false;
  }
}

for (const button of filters) button.addEventListener('click', () => {
  filter = button.dataset.filter;
  limit = 8;
  render();
});
byId('more-moments').addEventListener('click', () => { limit += 8; render(); });
byId('add-moment').addEventListener('click', () => show(null));
byId('add-anniversary').addEventListener('click', () => {
  const { start, zone } = session.widget;
  const now = Date.now();
  const next = anniversary(start, now, zone);
  show(null, { title: 'Наша годовщина', date: dateFields(next.today ? now : next.next, zone).date });
});
byId('close-moment').addEventListener('click', close);
dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
form.addEventListener('submit', event => { event.preventDefault(); submit(false); });
byId('delete-moment').addEventListener('click', () => submit(true));

export function refreshTimeline(widget) {
  if (!session) return;
  session.widget = widget;
  if (day !== today()) render();
}

export function startTimeline(cloud, pairId, uid, widget, explain) {
  const current = session = { cloud, pairId, uid, widget, explain, pending: new Set() };
  loading = true;
  errorText = '';
  byId('timeline').hidden = byId('add-anniversary').hidden = false;
  render();
  const stop = cloud.watchMoments(pairId, data => {
    if (current !== session) return;
    loading = false;
    rows = data;
    render();
  }, error => {
    if (current !== session) return;
    rows = [];
    errorText = `Не удалось загрузить историю. ${explain(error)}`;
    render();
  });
  return () => {
    stop();
    session = editing = initial = null;
    rows = [];
    filter = 'all';
    limit = 8;
    form.inert = false;
    if (dialog.open) dialog.close();
    form.reset();
    list.replaceChildren();
    status.textContent = byId('moment-error').textContent = '';
    byId('timeline').hidden = byId('add-anniversary').hidden = true;
  };
}
