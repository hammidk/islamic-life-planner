import { PRAYER_IDS } from '../data/appData';
import { isRepeating } from './occurrence';
import { toMinutes } from './prayer';
import type { HistoryItem } from './dayHistory';
import type { PlanWindow } from './todayPlan';
import type { Section, Task } from '../types';

const DAY = 24 * 60;
/** дела без времени и опоры (бывшие «Удел»/«Прочее») — после всего расписания */
const UNTIMED = 10 * DAY;
/** «Завершение дня» — всегда последнее */
const LAST = 20 * DAY;

/**
 * Место в дне: сравнивается по числам слева направо, короткое — раньше. Стоящее под опорой
 * получает место опоры и своё продолжение, поэтому идёт сразу за ней.
 */
type Place = number[];

const compare = (a: Place, b: Place): number => {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
};

/* что стоит под одной опорой: дела блока намаза, затем дела без времени, затем разделы */
const HABIT = 0;
const TASK = 1;
const SECTION = 2;

/**
 * Порядок «Истории» — как в расписании дня, а не по времени отметки: намаз — начало окна, дело —
 * своё время, стоящее под опорой — сразу за ней, без времени — перед «Завершением дня».
 * tasks и sections — все дела и разделы: опора может быть ещё не выполнена.
 */
export function sortHistory(items: HistoryItem[], plan: Pick<PlanWindow, 'id' | 'start'>[], tasks: Task[], sections: Section[]): HistoryItem[] {
  const tasksById = new Map(tasks.map((t) => [t.id, t]));
  const dayStart = plan[0]?.start ?? 0;

  /** начало окна намаза; времена неизвестны или окна нет — null */
  const ofPrayer = (id: string): Place | null => {
    const window = plan.find((w) => w.id === id);
    return window ? [window.start, 0] : null;
  };

  const ofAnchor = (anchor: string, seen: string[]): Place | null => {
    if (seen.includes(anchor)) return null;
    if (anchor.startsWith('prayer:')) return ofPrayer(anchor.slice(7));
    if (anchor.startsWith('list:')) return [UNTIMED, 0, Infinity];
    if (anchor === 'dayEnd') return [UNTIMED, 1];
    const task = anchor.startsWith('task:') ? tasksById.get(anchor.slice(5)) : undefined;
    return task ? scheduled(task, [...seen, anchor]) : null;
  };

  /** место дела в расписании; null — оно стояло в «Уделе» или «Прочем» */
  const scheduled = (task: Task, seen: string[] = []): Place | null => {
    const order = task.order ?? 0;
    if (task.prayerId) {
      const prayer = ofPrayer(task.prayerId);
      return prayer && [...prayer, HABIT, order];
    }
    const minutes = toMinutes(task.time ?? '');
    if (!Number.isNaN(minutes)) return [minutes < dayStart ? minutes + DAY : minutes, 1, order];
    if (task.after && !isRepeating(task)) {
      const anchor = ofAnchor(task.after, seen);
      if (anchor) return [...anchor, TASK, order];
    }
    const section = sections.find((s) => s.today && s.id === task.todaySectionId);
    return section ? [...ofSection(section, seen), order] : null;
  };

  /** раздел без опоры (или с исчезнувшей) стоит в начале дня */
  const ofSection = (section: Section, seen: string[] = []): Place => {
    const afterId = section.today?.afterId;
    const anchor = afterId ? ofAnchor(afterId, seen) : null;
    return [...(anchor ?? [-1]), SECTION, sections.indexOf(section)];
  };

  const placeOf = (item: HistoryItem): Place => {
    if (item.kind === 'dayEnd') return [LAST];
    // времена неизвестны — намазы по порядку перед делами без времени
    if (item.kind === 'prayer') return ofPrayer(item.id) ?? [UNTIMED, -1, PRAYER_IDS.findIndex((id) => id === item.id)];
    if (item.kind === 'section') return ofSection(item.section);
    return scheduled(item.task) ?? [UNTIMED, 0, item.task.order ?? 0];
  };

  return items.
  map((item) => ({ item, place: placeOf(item) })).
  sort((a, b) => compare(a.place, b.place)).
  map((x) => x.item);
}
