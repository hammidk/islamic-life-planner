import { isDoneOn, isRepeating, toggleDoneDate, withDefaultDate } from './occurrence';
import { taskAnchor } from './planAnchors';
import { toHabit } from './prayerHabits';
import { collectSubtree } from './taskTree';
import type { Task } from '../types';

/** Отметка одного дела: у повторяющегося — день в doneDates, у обычного — статус. Уже отмеченное не меняется */
function setDone(task: Task, done: boolean, day: string, stamp: string): Task {
  if (isDoneOn(task, day) === done) return task;
  if (isRepeating(task)) return { ...task, doneDates: toggleDoneDate(task.doneDates, day) };
  return done ?
  { ...task, status: 'done', completedAt: stamp, completedOn: day } :
  { ...task, status: 'open', completedAt: undefined, completedOn: undefined };
}

/** Дело и все его подзадачи, кроме отменённых */
const familyIds = (tasks: Task[], id: string): Set<string> =>
new Set(collectSubtree(tasks, id).filter((t) => t.id === id || t.status !== 'cancelled').map((t) => t.id));

/**
 * Отметить (или снять отметку) дела вместе с его подзадачами за день day. На родителя отметка
 * подзадачи не влияет.
 */
export function setDoneWithChildren(tasks: Task[], id: string, done: boolean, day: string, stamp: string): Task[] {
  const ids = familyIds(tasks, id);
  return tasks.map((t) => ids.has(t.id) ? setDone(t, done, day, stamp) : t);
}

/** Правка самого дела: привязанное к намазу повторяется каждый день, время и повтор требуют даты */
function patchTask(task: Task, patch: Partial<Omit<Task, 'id'>>, today: string): Task {
  let next = { ...task, ...patch };
  if (next.prayerId) {
    // пока дело привязано к намазу, повтор не меняется
    const bound = next.prayerId === task.prayerId;
    next = toHabit({ ...next, repeat: bound ? task.repeat : undefined }, today);
  }
  // время или повтор появились, а даты нет — дело начинается сегодня
  return 'time' in patch || 'repeat' in patch || 'date' in patch || 'prayerId' in patch ? withDefaultDate(next, today) : next;
}

/** опора подзадачи без времени: дело со временем держит её сам, иначе — та же, что у родителя */
const childAnchor = (parent: Task) => parent.time ? taskAnchor(parent.id) : parent.after;

/**
 * Правка дела. Перенос (сфера, раздел, намаз, дата, место на «Сегодня») забирает подзадачи с собой;
 * дата уже выполненных подзадач не меняется.
 */
export function patchWithChildren(tasks: Task[], id: string, patch: Partial<Omit<Task, 'id'>>, today: string): Task[] {
  const before = tasks.find((t) => t.id === id);
  if (!before) return tasks;
  const after = patchTask(before, patch, today);
  const move: Partial<Omit<Task, 'id'>> = {};
  if (after.sphere !== before.sphere || after.sectionId !== before.sectionId) {
    move.sphere = after.sphere;
    move.sectionId = after.sectionId;
  }
  if (after.prayerId !== before.prayerId) move.prayerId = after.prayerId;
  if (childAnchor(after) !== childAnchor(before)) move.after = childAnchor(after);
  const dated = after.date !== before.date;
  const children = Object.keys(move).length > 0 || dated ? new Set(collectSubtree(tasks, id).map((t) => t.id)) : new Set<string>();
  return tasks.map((t) => {
    if (t.id === id) return after;
    if (!children.has(t.id)) return t;
    return patchTask(t, dated && t.status !== 'done' ? { ...move, date: after.date } : move, today);
  });
}
