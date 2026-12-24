import { isOpenOn, isPending, isRepeating } from './occurrence';
import { spotAfter, taskAnchor } from './planAnchors';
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

/** разделы сфер: раздел «Сегодня» живёт только на «Сегодня» */
export const sphereSections = (sections: Section[], sphere: string) => sections.filter((s) => s.sphere === sphere && !s.today);

/** Дела раздела на «Сегодня»: открытые независимо от даты, повторяющиеся — если есть в этот день */
export const sectionTasksOn = (tasks: Task[], sectionId: string, day: string): Task[] =>
tasks.filter(
  (t) =>
  t.todaySectionId === sectionId && !t.prayerId && (isRepeating(t) ? isOpenOn(t, day) : isPending(t))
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

export const sectionItemId = (id: string) => `section:${id}`;

/** Куда встаёт раздел: после опоры, а среди разделов на том же месте — сразу за afterSection (без него — первым) */
export interface SectionSpot {
  afterId: string | null;
  afterSection?: string;
}

/** Место раздела, который поставили сразу после элементов above (сверху вниз, без самого раздела) */
export function spotBelow(above: string[], sections: Section[], tasks: Task[]): SectionSpot {
  for (let i = above.length - 1; i >= 0; i -= 1) {
    const id = above[i];
    if (id.startsWith('free:')) continue;
    if (id.startsWith('section:')) {
      const other = sections.find((s) => sectionItemId(s.id) === id);
      if (!other?.today) continue;
      return { afterId: other.today.afterId, afterSection: other.id };
    }
    // подзадача — часть своего дела: раздел его не разрывает
    const parent = tasks.find((t) => taskAnchor(t.id) === id)?.parentId;
    return { afterId: parent && above.includes(taskAnchor(parent)) ? taskAnchor(parent) : id };
  }
  return { afterId: null };
}

export function placeSectionIn(sections: Section[], id: string, spot: SectionSpot): Section[] {
  const section = sections.find((s) => s.id === id);
  if (!section) return sections;
  const rest = sections.filter((s) => s.id !== id);
  const at = spot.afterSection ? rest.findIndex((s) => s.id === spot.afterSection) + 1 : 0;
  return [...rest.slice(0, at), { ...section, today: { afterId: spot.afterId } }, ...rest.slice(at)];
}

