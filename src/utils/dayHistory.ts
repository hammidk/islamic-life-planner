import { isDoneOn, isRepeating, occursOn } from './occurrence';
import type { Task } from '../types';

/**
 * Выполненное за день: у повторов — отмеченное вхождение, у обычных — completedOn (в старых
 * данных без него — дела на этот день). Выполненные раньше подзадачи идут вместе с родителем.
 */
export function closedOn(tasks: Task[], day: string): Task[] {
  const own = new Set(
    tasks.
    filter((t) =>
    isRepeating(t) ?
    t.status !== 'cancelled' && isDoneOn(t, day) :
    t.status === 'done' && (t.completedOn ? t.completedOn === day : occursOn(t, day))
    ).
    map((t) => t.id)
  );
  return tasks.filter((t) => own.has(t.id) || Boolean(t.parentId && own.has(t.parentId)) && isDoneOn(t, day));
}
