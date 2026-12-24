import { planItemId } from './blockPlacement';
import type { DayPlacement } from './blockPlacement';
import { taskAnchor } from './planAnchors';
import { sectionItemId } from './sectionPlacement';
import type { LayerWindow } from './sectionPlacement';

type LayerItem = LayerWindow['items'][number];

/** Элемент расписания, который двигается целиком: дело вместе с подзадачами, блок, раздел; «Свободно» — без id */
interface Unit {
  id: string | null;
  items: LayerItem[];
}

const itemId = (windowId: string, item: LayerItem): string | null =>
item.kind === 'free' ? null : item.kind === 'section' ? sectionItemId(item.section.id) : planItemId(windowId, item);

function unitsOf(w: LayerWindow): Unit[] {
  const units: Unit[] = [];
  w.items.forEach((item) => {
    const last = units[units.length - 1];
    const head = last?.items[0];
    if (item.kind === 'task' && head?.kind === 'task' && item.task.parentId === head.task.id) last.items.push(item);else
    units.push({ id: itemId(w.id, item), items: [item] });
  });
  return units;
}

/** «Удел» и «Прочее» двигаются только внутри окна, где стоят */
export const isListId = (id: string) => id.startsWith('list:');

const movable = (unit: Unit): boolean => {
  const item = unit.items[0];
  return item.kind === 'task' || item.kind === 'section' || item.kind === 'list' && !item.slot;
};

/** Элементы расписания сверху вниз: дело с подзадачами — один элемент, «Свободно» не считается */
export const unitOrder = (layers: LayerWindow[]): string[] =>
layers.flatMap((w) => unitsOf(w).flatMap((u) => u.id ? [u.id] : []));

/** дело без времени, созданное под этим элементом (Task.after): стоит сразу за ним и едет вместе с ним */
const standsUnder = (unit: Unit | undefined, anchors: Set<string>): boolean => {
  const item = unit?.items[0];
  return item?.kind === 'task' && !item.task.time && Boolean(item.task.after && anchors.has(item.task.after));
};

/** сколько элементов подряд, начиная с from, стоят под anchor; skip — у них своё ручное место */
function followers(units: Unit[], from: number, anchor: string, skip: Set<string>): number {
  const anchors = new Set([anchor]);
  let to = from;
  while (standsUnder(units[to], anchors) && !skip.has(units[to].id as string)) {
    anchors.add(units[to].id as string);
    to += 1;
  }
  return to - from;
}

/**
 * Ручной порядок дня — последний слой поверх расписания. Элемент снимается с обычного места и встаёт
 * сразу после опоры (afterId; null — в самое начало) в её окно. Ручное место главнее времени и поля
 * after. Опоры сегодня нет (дело выполнено, намаз отмечен) — элемент на обычном месте. «Удел» и
 * «Прочее» из своего окна не выходят.
 */
export function applyManualOrder(layers: LayerWindow[], day: DayPlacement | undefined): LayerWindow[] {
  if (!day || layers.length === 0) return layers;
  const base = layers.map(unitsOf);
  const known = new Map(base.flatMap((units, window) => units.flatMap((u) => u.id ? [[u.id, { unit: u, window }] as const] : [])));
  let ids = Object.keys(day).
  filter((id) => {
    const found = known.get(id);
    const { afterId } = day[id];
    return found && movable(found.unit) && afterId !== id && (afterId === null || known.has(afterId));
  }).
  sort((a, b) => (day[a].n ?? 0) - (day[b].n ?? 0));

  /** одна попытка; id элемента, которому нельзя на его ручное место, — чтобы повторить без него */
  const attempt = (): {windows: Unit[][];} | {drop: string[];} => {
    const windows = base.map((units) => [...units]);
    const manual = new Set(ids);
    const groups = new Map<string, Unit[]>();
    ids.forEach((id) => {
      const { window } = known.get(id)!;
      const units = windows[window];
      const at = units.findIndex((u) => u.id === id);
      groups.set(id, units.splice(at, 1 + followers(units, at + 1, id, manual)));
    });
    const waiting = [...ids];
    while (waiting.length > 0) {
      const lifted = new Set(waiting.flatMap((id) => groups.get(id)!.map((u) => u.id)));
      // сначала те, чья опора уже стоит на месте
      const index = waiting.findIndex((id) => !lifted.has(day[id].afterId));
      if (index === -1) return { drop: waiting };
      const [id] = waiting.splice(index, 1);
      const { afterId } = day[id];
      let window = afterId === null ? 0 : windows.findIndex((units) => units.some((u) => u.id === afterId));
      let at = 0;
      if (afterId !== null) {
        at = windows[window].findIndex((u) => u.id === afterId) + 1;
        at += followers(windows[window], at, afterId, manual);
      }
      if (isListId(id)) {
        const own = known.get(id)!.window;
        if (window < own) {
          // опора — последняя перед окном блока, а строки намаза в нём уже нет: верх своего окна
          const between = [windows[window].slice(at), ...windows.slice(window + 1, own)].flat().some((u) => u.id);
          if (between) return { drop: [id] };
          window = own;
          at = 0;
        }
        const prayer = windows[own].findIndex((u) => u.items[0].kind === 'prayer');
        if (window !== own || at <= prayer) return { drop: [id] };
      }
      windows[window].splice(at, 0, ...groups.get(id)!);
    }
    return { windows };
  };

  for (;;) {
    const result = attempt();
    if ('windows' in result) return layers.map((w, i) => ({ ...w, items: result.windows[i].flatMap((u) => u.items) }));
    ids = ids.filter((id) => !result.drop.includes(id));
  }
}

/** Порядок order после переноса id сразу под последний из элементов above (как они стоят на экране) */
export function moveInOrder(order: string[], id: string, above: string[]): string[] {
  const rest = order.filter((x) => x !== id);
  const at = above.reduce((max, x) => Math.max(max, rest.indexOf(x) + 1), 0);
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * Границы переноса: сколько элементов (без самого id) может остаться выше. Дела и разделы — где угодно,
 * «Удел» и «Прочее» — от строки намаза своего окна до его конца.
 */
export function moveRange(layers: LayerWindow[], id: string): {from: number;to: number;} {
  const rest = layers.map((w) => unitsOf(w).flatMap((u) => u.id && u.id !== id ? [u.id] : []));
  const all = rest.flat();
  const own = layers.findIndex((w) => w.items.some((i) => itemId(w.id, i) === id));
  if (!isListId(id) || own === -1) return { from: 0, to: all.length };
  const before = rest.slice(0, own).flat().length;
  const prayer = all.indexOf(`prayer:${layers[own].id}`);
  return { from: prayer === -1 ? before : prayer + 1, to: before + rest[own].length };
}

/** «Поднять»/«Опустить» на один элемент: новый порядок; undefined — некуда */
export function shiftInOrder(layers: LayerWindow[], id: string, dir: 'up' | 'down'): string[] | undefined {
  const order = unitOrder(layers);
  const at = order.indexOf(id);
  if (at === -1) return undefined;
  const next = at + (dir === 'up' ? -1 : 1);
  const { from, to } = moveRange(layers, id);
  if (next < from || next > to) return undefined;
  const rest = order.filter((x) => x !== id);
  return [...rest.slice(0, next), id, ...rest.slice(next)];
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Запись дня, при которой расписание base показывается ровно в порядке order. keys — элементы, которые
 * двигали руками; остальные добавляются, только если без них порядок не получается.
 */
export function placementFor(base: LayerWindow[], order: string[], keys: string[]): DayPlacement {
  const record = (ids: Set<string>): DayPlacement => {
    const day: DayPlacement = {};
    order.forEach((id, i) => {
      if (ids.has(id)) day[id] = { afterId: i > 0 ? order[i - 1] : null, n: i };
    });
    return day;
  };
  const result = (ids: Set<string>) => unitOrder(applyManualOrder(base, record(ids)));
  const canMove = new Set(base.flatMap((w) => unitsOf(w).flatMap((u) => u.id && movable(u) ? [u.id] : [])));
  const ids = new Set(keys.filter((k) => canMove.has(k) && order.includes(k)));
  for (;;) {
    const got = result(ids);
    const at = order.findIndex((id, i) => got[i] !== id);
    const extra = at === -1 ? undefined : [order[at], got[at]].find((id) => canMove.has(id) && !ids.has(id));
    if (!extra) break;
    ids.add(extra);
  }
  // вернули на обычное место — запись не нужна
  const target = result(ids);
  [...ids].forEach((id) => {
    ids.delete(id);
    if (!same(result(ids), target)) ids.add(id);
  });
  return record(ids);
}

/** Ручное место дела снимается во всех днях (сменили время, дело ушло из расписания) */
export function withoutTask<T extends Record<string, DayPlacement>>(placement: T, taskId: string): T {
  const key = taskAnchor(taskId);
  if (!Object.values(placement).some((day) => key in day)) return placement;
  const next: Record<string, DayPlacement> = {};
  Object.entries(placement).forEach(([date, day]) => {
    const rest = { ...day };
    delete rest[key];
    if (Object.keys(rest).length > 0) next[date] = rest;
  });
  return next as T;
}
