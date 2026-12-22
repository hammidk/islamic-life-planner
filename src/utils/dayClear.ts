import { isOpenOn, isRepeating } from './occurrence';
import type { Task } from '../types';

/** блоки «Удел» и «Прочее» на «Сегодня»: дела без времени, на этот день или без даты */
const inTodayList = (t: Task) =>
(t.sphere === 'rizq' || t.sphere === 'other') && !t.prayerId && !t.time && !t.date && !isRepeating(t) && t.status === 'open';

/**
 * Невыполненное на этот день: вхождения дел (в том числе задачи намазов), дела «Удела» и «Прочего»
 * и дела разделов «Сегодня» (sectionIds) — они видны независимо от даты
 */
export function openForDay(tasks: Task[], day: string, sectionIds: Set<string> = new Set()): Task[] {
  return tasks.filter(
    (t) =>
    isOpenOn(t, day) ||
    inTodayList(t) ||
    Boolean(t.sectionId && sectionIds.has(t.sectionId)) && !t.prayerId && !isRepeating(t) && t.status === 'open'
  );
}

export interface DayClearInput {
  /** отмечен ли каждый намаз расписания дня (в том числе Тахаджуд) */
  prayersDone: boolean[];
  /** «Завершение дня» выполнено */
  dayEndDone: boolean;
  /** сколько дел дня ещё не выполнено (openForDay) */
  openTasks: number;
}

/** На «Сегодня» ничего не осталось: все намазы отмечены, день завершён, открытых дел нет */
export function isDayClear({ prayersDone, dayEndDone, openTasks }: DayClearInput): boolean {
  return prayersDone.length > 0 && prayersDone.every(Boolean) && dayEndDone && openTasks === 0;
}
