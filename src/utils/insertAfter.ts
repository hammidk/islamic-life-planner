import type { Task } from '../types';

/** «Под каким делом» создаётся новое (Enter при правке или цепочка Enter) */
export interface InsertAfter {
  id: string;
  /** соседи того же уровня, стоящие в списке ниже, — у них может быть тот же order */
  following?: string[];
  /** список идёт по времени: новое дело держится под текущим, только если время то же */
  keepTime?: boolean;
}

/**
 * Ставит дело сразу под after.id: всё, что ниже, сдвигается на 2, новое встаёт в промежуток.
 * Взаимный порядок остальных дел не меняется ни в одном списке, и место не кончается,
 * сколько бы дел подряд ни вставили.
 */
export function insertTaskAfter(tasks: Task[], task: Task, after: InsertAfter): Task[] {
  const anchor = tasks.find((t) => t.id === after.id);
  if (!anchor) return [...tasks, task];
  const base = anchor.order ?? 0;
  const following = new Set(after.following);
  return [
  ...tasks.map((t) => {
    const order = t.order ?? 0;
    return order > base || order === base && following.has(t.id) ? { ...t, order: order + 2 } : t;
  }),
  { ...task, order: base + 1 }];

}
