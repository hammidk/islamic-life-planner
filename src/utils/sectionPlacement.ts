import { isOpenOn, isRepeating } from './occurrence';
import { spotAfter } from './planAnchors';
import type { PlanItem, PlanWindow } from './todayPlan';
import type { Section, Task } from '../types';

/** Раздел в расписании «Сегодня» */
export interface SectionItem {
  kind: 'section';
  section: Section;
}

export type LayerWindow = Omit<PlanWindow, 'items'> & {items: (PlanItem | SectionItem)[];};

/** разделы, которые показываются на «Сегодня» */
export const todaySections = (sections: Section[]) => sections.filter((s) => s.today);

/** Дела раздела на «Сегодня»: открытые независимо от даты, повторяющиеся — если есть в этот день */
export const sectionTasksOn = (tasks: Task[], sectionId: string, day: string): Task[] =>
tasks.filter(
  (t) =>
  t.sectionId === sectionId && !t.prayerId && (isRepeating(t) ? isOpenOn(t, day) : t.status === 'open')
);

/**
 * Ставит разделы после их опоры (today.afterId; null — до первого окна). Слой поверх расписания,
 * как applyPlacement; положение постоянное. Опора исчезла (намаз отмечен, дело выполнено) —
 * раздел остаётся в том же окне; окна не найти — в начале. Разделы на одном месте идут по порядку.
 */
export function applySectionPlacement(plan: PlanWindow[], sections: Section[], tasks: Task[]): LayerWindow[] {
  const spots = todaySections(sections).map((section) => {
    const afterId = section.today?.afterId ?? null;
    return { section, spot: (afterId ? spotAfter(plan, tasks, afterId) : null) ?? { window: 0, at: 0 } };
  });
  return plan.map((w, window) => {
    const at = (index: number): SectionItem[] =>
    spots.filter((s) => s.spot.window === window && s.spot.at === index).map((s) => ({ kind: 'section', section: s.section }));
    return { ...w, items: [...w.items.flatMap((item, i) => [...at(i), item]), ...at(w.items.length)] };
  });
}
