import { isDoneOn, isOpenOn, isRepeating, isSkippedOn, occursOn } from './occurrence';
import { sectionTasksOn, todaySections } from './sectionPlacement';
import { compareOrder } from './taskOptions';
import { buildTaskTree } from './taskTree';
import type { Section, Task } from '../types';

/**
 * Закрытое за день — выполненное и пропущенное («Не выполнено»): у повторов — отмеченное вхождение, у обычных — completedOn (в старых
 * данных без него — дела на этот день). Выполненные раньше подзадачи идут вместе с родителем.
 */
export function closedOn(tasks: Task[], day: string): Task[] {
  const own = new Set(
    tasks.
    filter((t) =>
    t.status !== 'cancelled' && (
    Boolean(t.skippedDates?.includes(day)) || (
    isRepeating(t) ? isDoneOn(t, day) : t.status === 'done' && (t.completedOn ? t.completedOn === day : occursOn(t, day))))
    ).
    map((t) => t.id)
  );
  return tasks.filter((t) => own.has(t.id) || t.status !== 'cancelled' && Boolean(t.parentId && own.has(t.parentId)) && (isDoneOn(t, day) || isSkippedOn(t, day)));
}

/** Элемент «Истории» дня: раздел со всеми делами — один элемент, подзадачи — внутри своего дела */
export type HistoryItem =
{kind: 'prayer';id: string;name: string;timeLabel: string;} |
{kind: 'dayEnd';} |
{kind: 'section';section: Section;tasks: Task[];} |
{kind: 'task';task: Task;children: Task[];};

/**
 * Разделы «Сегодня», в которых на этот день всё сделано: есть хотя бы одно закрытое дело и ни одного
 * открытого (вместе с подзадачами). Пустой раздел сюда не попадает — он остаётся на экране.
 */
export function closedSections(tasks: Task[], sections: Section[], day: string): Section[] {
  const closed = closedOn(tasks, day);
  return todaySections(sections).filter((s) => {
    const inside = new Set(tasks.filter((t) => t.todaySectionId === s.id && !t.prayerId).map((t) => t.id));
    const openInside = sectionTasksOn(tasks, s.id, day).length > 0 ||
    tasks.some((t) => t.parentId && inside.has(t.parentId) && !inside.has(t.id) && isOpenOn(t, day));
    return !openInside && closed.some((t) => inside.has(t.id));
  });
}

interface DayHistoryInput {
  tasks: Task[];
  sections: Section[];
  day: string;
  prayers: {id: string;name: string;timeLabel: string;}[];
  dayEnd: boolean;
}

/** Всё закрытое за день: намазы, «Завершение дня», разделы целиком и отдельные дела */
export function dayHistory({ tasks, sections, day, prayers, dayEnd }: DayHistoryInput): HistoryItem[] {
  const closed = closedOn(tasks, day).sort(compareOrder);
  const whole = closedSections(tasks, sections, day);
  const nodes = buildTaskTree(closed, tasks);
  const sectionOf = (t: Task) => t.prayerId ? undefined : whole.find((s) => s.id === t.todaySectionId);
  return [
  ...prayers.map((p) => ({ kind: 'prayer' as const, id: p.id, name: p.name, timeLabel: p.timeLabel })),
  ...(dayEnd ? [{ kind: 'dayEnd' as const }] : []),
  ...whole.map((section) => ({
    kind: 'section' as const,
    section,
    tasks: nodes.filter((n) => sectionOf(n.task) === section).flatMap((n) => [n.task, ...n.children])
  })),
  ...nodes.filter((n) => !sectionOf(n.task)).map((n) => ({ kind: 'task' as const, task: n.task, children: n.children }))];
}
