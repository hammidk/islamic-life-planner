import { isDoneOn, isRepeating, isSkippedOn, toggleDoneDate, withDefaultDate } from './occurrence';
import { taskAnchor } from './planAnchors';
import { toHabit } from './prayerHabits';
import { isBlockSphere } from './todayPlace';
import { collectSubtree } from './taskTree';
import type { Task } from '../types';

/** Отметка одного дела: у повторяющегося — день в doneDates, у обычного — статус. Уже отмеченное не меняется */
function setDone(task: Task, done: boolean, day: string, stamp: string): Task {
  if (isDoneOn(task, day) === done) return task;
  if (done && isSkippedOn(task, day)) return setDone(setSkipped(task, false, day), true, day, stamp);
  if (isRepeating(task)) return { ...task, doneDates: toggleDoneDate(task.doneDates, day) };
  return done ?
  { ...task, status: 'done', completedAt: stamp, completedOn: day } :
  { ...task, status: 'open', completedAt: undefined, completedOn: undefined };
}

/** Пропуск одного дела за день; отметка выполнения этого дня при этом снимается */
function setSkipped(task: Task, skipped: boolean, day: string): Task {
  if (isSkippedOn(task, day) === skipped) return task;
  const next = skipped ? { ...setDone(task, false, day, '') } : { ...task };
  if (skipped) next.skippedDates = isRepeating(task) ? [...(task.skippedDates ?? []), day].sort() : [day];else {
    const rest = isRepeating(task) ? task.skippedDates?.filter((d) => d !== day) : undefined;
    if (rest?.length) next.skippedDates = rest;else
    delete next.skippedDates;
  }
  return next;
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
  const target = tasks.find((t) => t.id === id);
  // подзадачу пометили «Не выполнено» отдельно — отметка дела не делает её выполненной
  const keepsSkip = (t: Task) => t.id !== id && isSkippedOn(t, day) && Boolean(target && !isSkippedOn(target, day));
  return tasks.map((t) => ids.has(t.id) && !keepsSkip(t) ? setDone(t, done, day, stamp) : t);
}

/** «Не выполнено» для дела и его подзадач за день day; уже выполненные подзадачи остаются выполненными */
export function setSkippedWithChildren(tasks: Task[], id: string, skipped: boolean, day: string): Task[] {
  const ids = familyIds(tasks, id);
  return tasks.map((t) => ids.has(t.id) && (t.id === id || !isDoneOn(t, day)) ? setSkipped(t, skipped, day) : t);
}

/** Правка самого дела: привязанное к намазу повторяется каждый день, время и повтор требуют даты */
function patchTask(task: Task, patch: Partial<Omit<Task, 'id'>>, today: string): Task {
  let next = { ...task, ...patch };
  if (next.prayerId) {
    // пока дело привязано к намазу, повтор не меняется
    const bound = next.prayerId === task.prayerId;
    next = toHabit({ ...next, repeat: bound ? task.repeat : undefined }, today);
  }
  // обычное дело перенесли на другой день или сняли повтор — оно снова в работе
  if (next.skippedDates && !isRepeating(next) && (next.date !== task.date || isRepeating(task))) {
    next = { ...next };
    delete next.skippedDates;
  }
  // сменили время — дело встаёт по нему, прежняя опора не нужна
  if (next.time !== task.time && !('after' in patch) && next.after) next = { ...next, after: undefined };
  // отложенному («Перенести») дали новый день или время — оно снова в работе
  if (task.status === 'postponed' && !('status' in patch) && (next.date !== task.date || next.time !== task.time)) next = { ...next, status: 'open' };
  // блок сферы: закреплённое дело переехало из «Удела» в «Прочее» или обратно — вместе с закреплением
  if (next.todayBlock && next.sphere !== task.sphere && task.todayBlock === task.sphere && next.todayBlock === task.todayBlock && isBlockSphere(next.sphere)) next = { ...next, todayBlock: next.sphere };
  // в разделе «Сегодня» и в блоке намаза закрепления нет
  if (next.todayBlock && (next.prayerId || next.todaySectionId)) next = { ...next, todayBlock: undefined };
  // время или повтор появились, а даты нет — дело начинается сегодня
  return 'time' in patch || 'repeat' in patch || 'date' in patch || 'prayerId' in patch ? withDefaultDate(next, today) : next;
}

/** опора подзадачи без времени: дело со временем держит её сам, иначе — та же, что у родителя */
export const childAnchor = (parent: Task) => parent.time ? taskAnchor(parent.id) : parent.after;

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
  if (after.todaySectionId !== before.todaySectionId) move.todaySectionId = after.todaySectionId;
  if (after.todayBlock !== before.todayBlock) move.todayBlock = after.todayBlock;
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
