import { isPrayerId } from '../data/appData';
import { insertTaskAfter } from './insertAfter';
import { isDoneOn, isRepeating, isSkippedOn } from './occurrence';
import { childAnchor } from './taskFamily';
import { compareOrder } from './taskOptions';
import type { ChecklistItem, Task } from '../types';
import type { UserSnapshot } from './userData';

/** id подзадачи, в которую превратился пункт: одинаковый при каждом запуске */
export const convertedTaskId = (taskId: string, itemId: string) => `ct_${taskId}_${itemId}`;

/** Дело верхнего уровня: подзадачи подзадач не нужны. parentId может указывать и на цель — это не дело */
function topOf(tasks: Task[], task: Task): Task {
  const seen = new Set([task.id]);
  let top = task;
  for (;;) {
    const parent = tasks.find((t) => t.id === top.parentId);
    if (!parent || seen.has(parent.id)) return top;
    seen.add(parent.id);
    top = parent;
  }
}

/** Пункт → подзадача; owner — дело с пунктами, parent — дело, под которым она встанет */
function toSubtask(item: ChecklistItem, owner: Task, parent: Task, today: string): Task {
  const task: Task = {
    id: convertedTaskId(owner.id, item.id),
    title: item.title.trim() || 'Без названия',
    sphere: parent.sphere,
    period: parent.period,
    status: 'open',
    parentId: parent.id
  };
  if (item.note) task.description = item.note;
  if (parent.sectionId) task.sectionId = parent.sectionId;
  if (parent.todaySectionId) task.todaySectionId = parent.todaySectionId;
  if (parent.todayBlock) task.todayBlock = parent.todayBlock;
  if (parent.prayerId) task.prayerId = parent.prayerId;
  if (parent.date) task.date = parent.date;
  if (parent.repeat) task.repeat = parent.repeat;

  const day = isRepeating(owner) ? today : owner.completedOn ?? owner.date ?? today;
  if (item.done) {
    // когда отметили пункт, не записывалось: у повтора — сегодня, у обычного дела — день самого дела
    if (isRepeating(task)) return { ...task, doneDates: [today] };
    // разовое дело намаза сейчас станет ежедневным — его отметка тоже должна получить день
    const completedOn = owner.completedOn ?? (task.prayerId ? today : undefined);
    return completedOn ? { ...task, status: 'done', completedOn } : { ...task, status: 'done' };
  }
  if (owner.status === 'cancelled' || owner.status === 'postponed') return { ...task, status: owner.status };
  // само дело уже закрыто — неотмеченный пункт не должен снова стать открытым делом
  if (isDoneOn(owner, today) || isSkippedOn(owner, today)) return { ...task, skippedDates: [day] };
  return task;
}

/**
 * Пункты с галочками у дел становятся подзадачами (один уровень), исходный список очищается.
 * Пункты намазов (ключ — id намаза) и пункты, чьего дела нет, не трогаются. Повторный запуск
 * ничего не меняет.
 */
export function migrateTaskChecklists(snap: UserSnapshot, today: string): UserSnapshot & {converted: number;} {
  const checklists = { ...snap.checklists };
  let tasks = snap.tasks;
  let converted = 0;
  Object.entries(snap.checklists).forEach(([targetId, items]) => {
    const owner = isPrayerId(targetId) ? undefined : tasks.find((t) => t.id === targetId);
    if (!owner) return;
    const parent = topOf(tasks, owner);
    const children = tasks.filter((t) => t.parentId === parent.id).sort(compareOrder);
    // пункты самого дела — после его подзадач, пункты подзадачи — сразу под ней
    let above = owner === parent ? children[children.length - 1] ?? parent : owner;
    items.forEach((item) => {
      if (!item.title.trim() && !item.note?.trim()) return;
      const next = toSubtask(item, owner, parent, today);
      // опора — как у соседних подзадач, иначе на «Сегодня» собьётся их порядок
      const after = above === parent ? childAnchor(parent) : above.after;
      if (after) next.after = after;
      if (tasks.some((t) => t.id === next.id)) return;
      const from = children.findIndex((t) => t.id === above.id);
      tasks = insertTaskAfter(tasks, next, { id: above.id, following: from === -1 ? undefined : children.slice(from + 1).map((t) => t.id) });
      above = next;
      converted += 1;
    });
    delete checklists[targetId];
  });
  return { ...snap, tasks, checklists, converted };
}
