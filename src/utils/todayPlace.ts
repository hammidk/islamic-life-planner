import { isOpenOn, isPending, isRepeating, occursOn } from './occurrence';
import { compareOrder } from './taskOptions';
import { todaySections } from './sectionPlacement';
import type { MovableBlock } from './blockPlacement';
import type { Section, Task } from '../types';

type Patch = Partial<Omit<Task, 'id'>>;

/** раздел «Сегодня», в котором стоит дело; удалённый раздел не считается */
export const todaySectionOf = (task: Task, sections: Section[]): Section | undefined =>
task.prayerId ? undefined : todaySections(sections).find((s) => s.id === task.todaySectionId);

/** дело показывается на «Сегодня» — в разделе или само по себе */
export const isOnToday = (task: Task, sections: Section[], today: string): boolean =>
Boolean(todaySectionOf(task, sections) || pinnedTo(task, sections)) || occursOn(task, today);

/** «Добавить на «Сегодня»» в раздел: сфера, её раздел и дата остаются как есть */
export const putInTodaySection = (sectionId: string): Patch => ({ todaySectionId: sectionId });

/** «Без раздела»: дело стоит в расписании, не в блоке; чтобы его было видно, обычному делу нужна сегодняшняя дата */
export const putOnToday = (task: Task, today: string): Patch => ({
  todaySectionId: undefined,
  todayBlock: undefined,
  ...(occursOn(task, today) || isRepeating(task) ? null : { date: today })
});

/** «Убрать с «Сегодня»»; дело со временем или повтором остаётся в своём дне */
export const takeOffToday = (task: Task, today: string): Patch => ({
  todaySectionId: undefined,
  todayBlock: undefined,
  ...(task.date === today && !task.time && !isRepeating(task) ? { date: undefined } : null)
});

/** Дело закреплено в блоке «Удел»/«Прочее»; дела разделов «Сегодня» и намазов закрепления не имеют */
export const pinnedTo = (task: Task, sections: Section[]): MovableBlock | undefined =>
task.prayerId || todaySectionOf(task, sections) ? undefined : task.todayBlock;

/** Можно ли закрепить дело кнопкой: это дела сфер «Удел» и «Прочее» */
export const canPin = (task: Task, sections: Section[]): boolean =>
!task.prayerId && !todaySectionOf(task, sections) && (Boolean(task.todayBlock) || isBlockSphere(task.sphere));

export const isBlockSphere = (sphere: string): sphere is MovableBlock => sphere === 'rizq' || sphere === 'other';

/** «Показывать на «Сегодня»»: блок своей сферы; повторное нажатие открепляет */
export const togglePin = (task: Task): Patch => ({
  todayBlock: task.todayBlock ? undefined : isBlockSphere(task.sphere) ? task.sphere : 'other'
});

/** Что стоит в блоке: закреплённые открытые дела, каждый день, пока не выполнены; повтор — в свой день */
export const blockTasksOn = (tasks: Task[], sections: Section[], block: MovableBlock, day: string): Task[] =>
tasks.filter((t) => pinnedTo(t, sections) === block && (isRepeating(t) ? isOpenOn(t, day) : isPending(t))).sort(compareOrder);

/**
 * Дело, созданное на «Сегодня» без даты и времени, не должно пропасть с экрана: «Удел» и «Прочее» —
 * закреплено в своём блоке, остальные сферы и дела под опорой — на сегодня.
 */
export function placeNewToday(task: Pick<Task, 'sphere' | 'date' | 'time' | 'repeat' | 'todayBlock' | 'todaySectionId' | 'prayerId' | 'parentId' | 'after'>, today: string): Patch {
  if (task.date || task.time || isRepeating(task) || task.todayBlock || task.todaySectionId || task.prayerId || task.parentId) return {};
  return !task.after && isBlockSphere(task.sphere) ? { todayBlock: task.sphere } : { date: today };
}

/** Дело положили в блок: сфера не меняется, прежнее место под намазом или делом больше не нужно */
export const pinTo = (block: MovableBlock): Patch => ({ todayBlock: block, todaySectionId: undefined, after: undefined });
