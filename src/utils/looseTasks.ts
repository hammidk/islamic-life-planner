import type { PlanItem, PlanWindow } from './todayPlan';
import type { Task } from '../types';

/**
 * Дела на сегодня без времени и без своего места (не в блоке, не в разделе, не под опорой):
 * в конце текущего окна, ниже дел со временем. Слой поверх buildTodayPlan, порядок — как передан;
 * подзадачи стоят сразу за своим делом.
 */
export function applyLoose(plan: PlanWindow[], loose: Task[]): PlanWindow[] {
  if (loose.length === 0 || plan.length === 0) return plan;
  const ids = new Set(loose.map((t) => t.id));
  const nested = (t: Task) => Boolean(t.parentId && t.parentId !== t.id && ids.has(t.parentId));
  const ordered = loose.filter((t) => !nested(t)).flatMap((t) => [t, ...loose.filter((c) => nested(c) && c.parentId === t.id)]);
  const active = Math.max(0, plan.findIndex((w) => w.isActive));
  return plan.map((w, i) =>
  i === active ?
  { ...w, items: [...w.items, ...ordered.map((task): PlanItem => ({ kind: 'task', task, start: w.start }))] } :
  w
  );
}
