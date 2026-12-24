import { isRepeating, occursOn } from './occurrence';
import { todaySections } from './sectionPlacement';
import type { Section, Task } from '../types';

type Patch = Partial<Omit<Task, 'id'>>;

/** раздел «Сегодня», в котором стоит дело; удалённый раздел не считается */
export const todaySectionOf = (task: Task, sections: Section[]): Section | undefined =>
task.prayerId ? undefined : todaySections(sections).find((s) => s.id === task.todaySectionId);

/** дело показывается на «Сегодня» — в разделе или само по себе */
export const isOnToday = (task: Task, sections: Section[], today: string): boolean =>
Boolean(todaySectionOf(task, sections)) || occursOn(task, today);

/** «Добавить на «Сегодня»» в раздел: сфера, её раздел и дата остаются как есть */
export const putInTodaySection = (sectionId: string): Patch => ({ todaySectionId: sectionId });

/** «Без раздела»: дело стоит в расписании; чтобы его было видно, обычному делу нужна сегодняшняя дата */
export const putOnToday = (task: Task, today: string): Patch => ({
  todaySectionId: undefined,
  ...(occursOn(task, today) || isRepeating(task) ? null : { date: today })
});

/** «Убрать с «Сегодня»»; дело со временем или повтором остаётся в своём дне */
export const takeOffToday = (task: Task, today: string): Patch => ({
  todaySectionId: undefined,
  ...(task.date === today && !task.time && !isRepeating(task) ? { date: undefined } : null)
});
