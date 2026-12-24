import { addDays, format, parseISO } from 'date-fns';
import type { PlanItem } from './todayPlan';

export type MovableBlock = 'rizq' | 'other';

/** afterId — элемент расписания, после которого стоит этот; null — в самое начало; n — порядок расстановки */
export interface BlockSpot {
  afterId: string | null;
  n?: number;
}

/** ручные места одного дня; ключ — id элемента расписания: list:rizq, list:other, task:<id>, section:<id> */
export type DayPlacement = Record<string, BlockSpot>;

/** ручной порядок по датам: действует только в свой день, завтра всё снова встаёт само */
export type BlockPlacement = Record<string, DayPlacement>;

/** сколько дней хранить старые записи */
export const PLACEMENT_KEEP_DAYS = 7;

/** id элемента расписания — устойчивый между перерисовками */
export function planItemId(windowId: string, item: PlanItem): string {
  switch (item.kind) {
    case 'prayer':
      return `prayer:${windowId}`;
    case 'dayEnd':
      return 'dayEnd';
    case 'task':
      return `task:${item.task.id}`;
    case 'list':
      return `list:${item.sphere}`;
    case 'free':
      return `free:${windowId}:${item.start}`;
  }
}

/** дело без времени: стоит под намазом или другим делом (см. planAnchors), а не по времени */
export const isAnchoredItem = (item: PlanItem | undefined) => 
item?.kind === 'task' && !item.task.time && Boolean(item.task.after);

/** Сколько элементов остаётся выше отпущенного на высоте y блока */
export function dropIndex(rects: {top: number;bottom: number;}[], y: number): number {
  const next = rects.findIndex((r) => (r.top + r.bottom) / 2 > y);
  return next === -1 ? rects.length : next;
}

/** раньше ключами были сами сферы; элементы без места в расписании не хранятся */
const placementKey = (key: string): string | null =>
key === 'rizq' || key === 'other' ? `list:${key}` : /^(list:(rizq|other)|task:.+|section:.+)$/.test(key) ? key : null;

/** Записи за сегодня и последние дни; всё старше 7 дней и мусор — выбрасываются */
export function prunePlacement(raw: unknown, today: string, keepDays = PLACEMENT_KEEP_DAYS): BlockPlacement {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  let oldest: string;
  try {
    oldest = format(addDays(parseISO(today), -keepDays), 'yyyy-MM-dd');
  } catch {
    return {};
  }
  const out: BlockPlacement = {};
  Object.entries(raw as Record<string, unknown>).forEach(([date, day]) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < oldest || !day || typeof day !== 'object') return;
    const spots: DayPlacement = {};
    Object.entries(day as Record<string, unknown>).forEach(([raw, spot]) => {
      const key = placementKey(raw);
      if (!key || !spot || typeof spot !== 'object') return;
      const { afterId, n } = spot as Record<string, unknown>;
      if (afterId === null || typeof afterId === 'string') spots[key] = typeof n === 'number' ? { afterId, n } : { afterId };
    });
    if (Object.keys(spots).length > 0) out[date] = spots;
  });
  return out;
}
