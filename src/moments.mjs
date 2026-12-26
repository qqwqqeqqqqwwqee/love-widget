export function momentFields({ date, title, note = '' }) {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1900-01-01' || !Number.isFinite(parsed.getTime())
      || parsed.toISOString().slice(0, 10) !== date) {
    throw new RangeError('Укажи существующую дату с 1900 года.');
  }
  title = title.trim();
  note = note.trim();
  if (!title || title.length > 80) throw new RangeError('Введи название до 80 символов.');
  if (note.length > 500) throw new RangeError('Сократи заметку до 500 символов.');
  return { date, title, note };
}

export function visibleMoments(rows, filter, today) {
  const plans = [];
  const memories = [];
  for (const row of rows) {
    if (filter === 'hearts' && !row.ownerHeart && !row.partnerHeart) continue;
    if (row.date > today) plans.push(row);
    else memories.push(row);
  }
  const byDay = (a, b) => a.date.localeCompare(b.date);
  if (filter === 'plans') return plans.sort(byDay);
  memories.sort((a, b) => byDay(b, a));
  return filter === 'memories' ? memories : [...plans.sort(byDay), ...memories];
}
