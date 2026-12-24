import { isOpenOn, isPending } from './occurrence';
import { compareOrder } from './taskOptions';
import type { PlanItem, PlanWindow } from './todayPlan';
import type { Task } from '../types';

/**
 * Дела на сегодня без времени и без своего места (не в блоке, не в разделе, не под опорой):
 * в конце текущего окна, ниже дел со временем. Слой поверх buildTodayPlan, порядок — как передан.
 */
export function applyLoose(plan: PlanWindow[], loose: Task[]): PlanWindow[] {
  if (loose.length === 0 || plan.length === 0) return plan;
  const active = Math.max(0, plan.findIndex((w) => w.isActive));
  return plan.map((w, i) =>
  i === active ?
  { ...w, items: [...w.items, ...loose.map((task): PlanItem => ({ kind: 'task', task, start: w.start }))] } :
  w
  );
}

/** Дело на этот день без времени, которое само по себе стоит в расписании; подзадачи — у своего дела */
export function looseTasks(tasks: Task[], placed: Set<string>, day: string): Task[] {
  const open = new Set(tasks.filter((t) => isOpenOn(t, day)).map((t) => t.id));
  return tasks.
  filter((t) => open.has(t.id) && !t.prayerId && !t.time && !placed.has(t.id) && !(t.parentId && open.has(t.parentId))).
  sort(compareOrder);
}

/** Открытые подзадачи без времени — сразу под своим делом, где бы оно ни стояло; даты у них может не быть */
export function applyChildren(plan: PlanWindow[], tasks: Task[], day: string): PlanWindow[] {
  const shown = new Set(plan.flatMap((w) => w.items.flatMap((i) => i.kind === 'task' ? [i.task.id] : [])));
  const missing = tasks.
  filter((t) => t.parentId && shown.has(t.parentId) && !shown.has(t.id) && !t.prayerId && !t.time && (t.date || t.repeat ? isOpenOn(t, day) : isPending(t))).
  sort(compareOrder);
  if (missing.length === 0) return plan;
  return plan.map((w) => {
    const items: PlanItem[] = [];
    w.items.forEach((item, i) => {
      items.push(item);
      if (item.kind !== 'task') return;
      // после последней уже стоящей под делом подзадачи
      const own = item.task.parentId && w.items.some((x) => x.kind === 'task' && x.task.id === item.task.parentId) ? item.task.parentId : item.task.id;
      const next = w.items[i + 1];
      if (next?.kind === 'task' && next.task.parentId === own) return;
      missing.filter((t) => t.parentId === own).forEach((task) => items.push({ kind: 'task', task, start: item.start }));
    });
    return { ...w, items };
  });
}
