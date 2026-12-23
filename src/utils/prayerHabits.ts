import { isRepeating, pruneDoneDates, pruneSkippedDates } from './occurrence';
import type { RepeatRule, Task } from '../types';
import type { UserSnapshot } from './userData';

/** Дело, привязанное к намазу, — привычка: повторяется каждый день, настраивать не нужно */
export const HABIT_REPEAT: RepeatRule = { kind: 'daily' };

/**
 * Разовое дело намаза → ежедневная привычка. Дата остаётся датой начала; выполненное раньше
 * становится отметкой того дня, а само дело снова открыто. Уже повторяющееся не меняется.
 */
export function toHabit(task: Task, today: string): Task {
  if (isRepeating(task)) return task;
  const next: Task = { ...task, repeat: HABIT_REPEAT };
  const skippedDates = pruneSkippedDates(next, today);
  if (skippedDates) next.skippedDates = skippedDates;else
  delete next.skippedDates;
  if (task.status !== 'done') return next;
  next.status = 'open';
  delete next.completedAt;
  delete next.completedOn;
  const doneDates = pruneDoneDates([...(task.doneDates ?? []), task.completedOn], today);
  if (doneDates) next.doneDates = doneDates;else
  delete next.doneDates;
  return next;
}

/** «  Азкары  Утренние » и «азкары утренние» — одно и то же название */
const titleKey = (title: string) => (title ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');

/** Одинаковыми считаются дела одного намаза с одним названием, родителем и повтором */
const sameKey = (t: Task): string | null =>
t.prayerId && t.status !== 'cancelled' && titleKey(t.title) ?
JSON.stringify([t.prayerId, t.parentId ?? '', titleKey(t.title), t.repeat]) :
null;

/** раньше началось — выше; при равенстве решает ручной порядок */
const earlier = (a: Task, b: Task) => (a.date ?? '').localeCompare(b.date ?? '') || (a.order ?? 0) - (b.order ?? 0);

/** id убранного дубля → id оставшегося дела */
function findDuplicates(tasks: Task[]): Map<string, string> {
  const groups = new Map<string, Task[]>();
  tasks.forEach((t) => {
    const key = sameKey(t);
    if (key) groups.set(key, [...(groups.get(key) ?? []), t]);
  });
  const replaced = new Map<string, string>();
  groups.forEach((group) => {
    const [keep, ...rest] = [...group].sort(earlier);
    rest.forEach((t) => replaced.set(t.id, keep.id));
  });
  return replaced;
}

/** Склеивает один уровень дублей; пункты и заметка дубля не теряются, ссылки на него переходят к оставшемуся */
function mergeDuplicates(snap: UserSnapshot, today: string): UserSnapshot {
  const replaced = findDuplicates(snap.tasks);
  if (replaced.size === 0) return snap;
  const anchor = (id: string) => id.startsWith('task:') && replaced.has(id.slice(5)) ? `task:${replaced.get(id.slice(5))}` : id;
  const copiesOf = (id: string) => snap.tasks.filter((t) => replaced.get(t.id) === id);

  const tasks = snap.tasks.
  filter((t) => !replaced.has(t.id)).
  map((t) => {
    const next = { ...t };
    if (t.parentId && replaced.has(t.parentId)) next.parentId = replaced.get(t.parentId);
    if (t.after) next.after = anchor(t.after);
    const copies = copiesOf(t.id);
    if (copies.length > 0) {
      const doneDates = pruneDoneDates([t, ...copies].flatMap((c) => c.doneDates ?? []), today);
      if (doneDates) next.doneDates = doneDates;
      // выполнено хотя бы в одном из дублей — значит, не пропущено
      const skipped = [t, ...copies].flatMap((c) => c.skippedDates ?? []).filter((d) => !doneDates?.includes(d));
      if (skipped.length > 0) next.skippedDates = [...new Set(skipped)].sort();else
      delete next.skippedDates;
      const note = t.description ?? copies.find((c) => c.description)?.description;
      if (note) next.description = note;
    }
    return next;
  });

  const checklists = { ...snap.checklists };
  replaced.forEach((keep, gone) => {
    const items = checklists[gone];
    if (!items) return;
    const own = checklists[keep] ?? [];
    const titles = new Set(own.map((i) => titleKey(i.title)));
    checklists[keep] = [...own, ...items.filter((i) => !titles.has(titleKey(i.title)))];
    delete checklists[gone];
  });

  return {
    ...snap,
    tasks,
    checklists,
    sections: snap.sections.map((s) => s.today?.afterId ? { ...s, today: { afterId: anchor(s.today.afterId) } } : s)
  };
}

/**
 * При каждой загрузке: разовые дела намазов становятся ежедневными, дубли сводятся в одно.
 * Повторный запуск ничего не меняет; дела без prayerId и отменённые не трогаются.
 */
export function normalizePrayerHabits(snap: UserSnapshot, today: string): UserSnapshot {
  let next: UserSnapshot = {
    ...snap,
    tasks: snap.tasks.map((t) => t.prayerId && t.status !== 'cancelled' ? toHabit(t, today) : t)
  };
  // склеили родителей — у оставшегося могли появиться одинаковые подзадачи
  for (let size = -1; size !== next.tasks.length;) {
    size = next.tasks.length;
    next = mergeDuplicates(next, today);
  }
  return next;
}
