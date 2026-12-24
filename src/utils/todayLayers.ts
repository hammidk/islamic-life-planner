import { closedSections } from './dayHistory';
import { applyChildren, applyLoose, looseTasks } from './looseTasks';
import { isOpenOn, isSkippedOn, occursOn } from './occurrence';
import { applyAnchors } from './planAnchors';
import { taskAxisMinutes } from './prayer';
import { applySectionPlacement, todaySections } from './sectionPlacement';
import type { LayerWindow } from './sectionPlacement';
import { compareOrder } from './taskOptions';
import { buildTodayPlan } from './todayPlan';
import type { PlanInput } from './todayPlan';
import { pinnedTo } from './todayPlace';
import type { Section, Task } from '../types';

export const byTime = (a: Task, b: Task) =>
taskAxisMinutes(a.time as string) - taskAxisMinutes(b.time as string) || compareOrder(a, b);

type LiveInput = Omit<PlanInput, 'timedTasks' | 'busyTasks'>;

/** Дела вне разделов «Сегодня» */
export function beyondSections(tasks: Task[], sections: Section[]): Task[] {
  const ids = new Set(todaySections(sections).map((s) => s.id));
  return tasks.filter((t) => !t.todaySectionId || !ids.has(t.todaySectionId));
}

/** Разделы, которые стоят в расписании: где на сегодня всё выполнено — ушли в «Историю» */
export function shownSections(tasks: Task[], sections: Section[], date: string): Section[] {
  const finished = new Set(closedSections(tasks, sections, date).map((s) => s.id));
  return sections.filter((s) => !finished.has(s.id));
}

/**
 * Расписание «Сегодня» до ручного порядка — слои поверх buildTodayPlan: дела дня без времени,
 * стоящие под намазом или делом, подзадачи, разделы. Дела разделов и закреплённые в «Уделе» и
 * «Прочем» строками не стоят, но своё время занимают. null — времена намазов неизвестны.
 */
export function todayLayers(tasks: Task[], sections: Section[], date: string, live: LiveInput): LayerWindow[] | null {
  // задачи намазов живут в своём блоке, пропущенное время не занимает
  const timed = tasks.filter((t) => t.time && !t.prayerId && occursOn(t, date) && !isSkippedOn(t, date));
  const outside = beyondSections(tasks, sections).filter((t) => !pinnedTo(t, sections));
  const inWindows = new Set(outside.map((t) => t.id));
  const raw = buildTodayPlan({
    ...live,
    // при одинаковом времени — ручной порядок
    timedTasks: timed.filter((t) => inWindows.has(t.id) && isOpenOn(t, date)).sort(byTime),
    busyTasks: timed
  });
  if (!raw) return null;
  const loose = looseTasks(outside, new Set(), date);
  const { plan, placed } = applyAnchors(applyLoose(raw, loose.filter((t) => !t.after)), outside, date);
  // опору не найти — в конце текущего окна
  const lost = loose.filter((t) => t.after && !placed.has(t.id));
  return applySectionPlacement(applyChildren(applyLoose(plan, lost), outside, date), shownSections(tasks, sections, date), tasks);
}
