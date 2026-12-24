import { toMinutes } from './prayer';
import { compareOrder } from './taskOptions';
import { isOpenOn, isPending, isRepeating } from './occurrence';
import { isAnchoredItem, planItemId } from './blockPlacement';
import { SCHEDULE_DURATION } from './todayPlan';
import type { PlanWindow } from './todayPlan';
import type { Prayer, Task } from '../types';

const DAY = 24 * 60;

/** опора «это дело»: id элемента расписания в формате planItemId */
export const taskAnchor = (taskId: string) => `task:${taskId}`;
/** опора «этот намаз» */
export const prayerAnchor = (windowId: string) => `prayer:${windowId}`;

const taskIdOf = (anchor: string) => anchor.startsWith('task:') ? anchor.slice(5) : null;
const windowIdOf = (anchor: string) => anchor.startsWith('prayer:') ? anchor.slice(7) : null;

export interface PlanSpot {
  window: number;
  /** место в items окна */
  at: number;
}

/** окно дела по времени — то же правило, что в buildTodayPlan (длинное дело переходит под наступивший намаз) */
function windowOfTask(plan: PlanWindow[], task: Task): {window: number;start: number;} | null {
  const raw = toMinutes(task.time ?? '');
  if (Number.isNaN(raw) || plan.length === 0) return null;
  const start = raw < plan[0].start ? raw + DAY : raw;
  const end = start + (task.duration && task.duration > 0 ? task.duration : SCHEDULE_DURATION);
  let window = plan.findIndex((w) => start >= w.start && start < w.end);
  if (window === -1) return null;
  const active = plan.findIndex((w) => w.isActive);
  while (window + 1 <= active && end > plan[window + 1].start) window += 1;
  return { window, start };
}

/**
 * Место сразу после опоры, вместе со стоящими под ней делами без времени. Опора исчезла (намаз
 * отмечен, дело выполнено) — место, где она стояла. null — окна не найти.
 */
export function spotAfter(plan: PlanWindow[], tasks: Task[], anchor: string, seen: string[] = []): PlanSpot | null {
  if (seen.includes(anchor)) return null;
  const skipAnchored = (window: number, from: number): PlanSpot => {
    const { items } = plan[window];
    let at = from;
    // подзадачи — часть своего дела
    const isChild = () => {
      const item = items[at];
      const parent = item?.kind === 'task' ? item.task.parentId : undefined;
      return Boolean(parent && items.slice(Math.max(0, from - 1), at).some((i) => i.kind === 'task' && i.task.id === parent));
    };
    while (isAnchoredItem(items[at]) || isChild()) at += 1;
    return { window, at };
  };
  for (let window = 0; window < plan.length; window += 1) {
    const { id, items } = plan[window];
    const index = items.findIndex((i) => planItemId(id, i) === anchor);
    if (index === -1) continue;
    const item = items[index];
    if (!isAnchoredItem(item)) return skipAnchored(window, index + 1);
    // опора сама стоит под намазом или делом: сразу за ней и её подзадачами
    let at = index + 1;
    for (let next = items[at]; next?.kind === 'task' && item.kind === 'task' && next.task.parentId === item.task.id; next = items[at]) at += 1;
    return { window, at };
  }

  const windowId = windowIdOf(anchor);
  if (windowId) {
    const window = plan.findIndex((w) => w.id === windowId);
    return window === -1 ? null : skipAnchored(window, 0);
  }
  const task = tasks.find((t) => t.id === taskIdOf(anchor));
  if (!task) return null;
  if (task.time) {
    const spot = windowOfTask(plan, task);
    if (!spot) return null;
    const { items } = plan[spot.window];
    const later = items.findIndex((i) => (i.kind === 'free' || i.kind === 'task' && Boolean(i.task.time)) && i.start > spot.start);
    return { window: spot.window, at: later === -1 ? items.length : later };
  }
  return task.after ? spotAfter(plan, tasks, task.after, [...seen, anchor]) : null;
}

/**
 * Дела, которые держатся под своей опорой: без времени и повтора, на этот день, не из блока намаза.
 * Подзадача стоит вместе с родителем, даже если своей даты у неё нет.
 */
export function anchoredTasks(tasks: Task[], day: string): Task[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return tasks.filter((t) => {
    if (!t.after || t.time || t.prayerId || isRepeating(t)) return false;
    if (isOpenOn(t, day)) return true;
    const parent = t.parentId ? byId.get(t.parentId) : undefined;
    return !t.date && isPending(t) && Boolean(parent && isOpenOn(parent, day));
  });
}

export interface AnchoredPlan {
  plan: PlanWindow[];
  /** id дел, вставших под опору; остальные из anchoredTasks — в «Прочее» */
  placed: Set<string>;
}

/**
 * Ставит дела без времени с полем after сразу после их опоры — белой строкой внутри того же окна.
 * Слой поверх результата buildTodayPlan: сам расчёт, «Свободно» и блоки намазов не меняются.
 */
export function applyAnchors(plan: PlanWindow[], tasks: Task[], day: string): AnchoredPlan {
  const windows = plan.map((w) => ({ ...w, items: [...w.items] }));
  const placed = new Set<string>();
  const waiting = anchoredTasks(tasks, day).sort(compareOrder);
  const inGroup = new Set(waiting.map((t) => t.id));

  const nested = (t: Task) => Boolean(t.parentId && inGroup.has(t.parentId));

  /** расставляет группу по порядку: дело, его подзадачи, затем стоящие под ним; возвращает место за ними */
  const place = (window: number, from: number, group: Task[]): number =>
  group.reduce((at, t) => {
    if (placed.has(t.id)) return at;
    placed.add(t.id);
    const w = windows[window];
    w.items.splice(at, 0, { kind: 'task', task: t, start: w.start });
    const next = place(window, at + 1, waiting.filter((c) => c.parentId === t.id));
    return place(window, next, waiting.filter((c) => c.after === taskAnchor(t.id) && !nested(c)));
  }, from);

  const anchors = [...new Set(waiting.map((t) => t.after as string))];
  // сначала опоры, которые сами не ждут места; стоящие под ними расставит place
  anchors.
  filter((a) => !inGroup.has(taskIdOf(a) ?? '')).
  forEach((a) => {
    const spot = spotAfter(windows, tasks, a);
    if (spot) place(spot.window, spot.at, waiting.filter((t) => t.after === a && !nested(t)));
  });
  return { plan: windows, placed };
}

/** Окно намаза, в которое попадает время — для опоры удалённого дела */
export function windowIdForTime(prayers: Prayer[], tahajjudStart: string, time: string): string | null {
  const starts = [...prayers.map((p) => ({ id: p.id, start: toMinutes(p.time) })), { id: 'tahajjud', start: toMinutes(tahajjudStart) }];
  const at = toMinutes(time);
  if (prayers.length === 0 || Number.isNaN(at) || starts.some((s) => Number.isNaN(s.start))) return null;
  const axis = (m: number) => m < starts[0].start ? m + DAY : m;
  return starts.reduce((found, s) => axis(at) >= axis(s.start) ? s.id : found, starts[0].id);
}

/**
 * Опора удаляемых дел: их собственная опора, а у дела со временем — намаз его окна.
 * Так дела и разделы под удалённым остаются в том же окне.
 */
export function anchorAfterRemoval(tasks: Task[], removed: Set<string>, anchor: string, windowOf: (time: string) => string | null): string | undefined {
  let current: string | undefined = anchor;
  const seen = new Set<string>();
  while (current) {
    const id = taskIdOf(current);
    if (!id || !removed.has(id) || seen.has(id)) return current;
    seen.add(id);
    const task = tasks.find((t) => t.id === id);
    const window = task?.time ? windowOf(task.time) : null;
    current = window ? prayerAnchor(window) : task?.after;
  }
  return undefined;
}

/** Дела экрана дня: сначала по времени, под делом со временем — стоящие под ним, затем остальные без времени */
export function orderWithAnchors(timed: Task[], untimed: Task[]): Task[] {
  const out: Task[] = [];
  const left = new Set(untimed.map((t) => t.id));
  const push = (task: Task) => {
    out.push(task);
    untimed.forEach((t) => {
      if (t.after === taskAnchor(task.id) && left.delete(t.id)) push(t);
    });
  };
  timed.forEach(push);
  untimed.forEach((t) => {
    if (left.delete(t.id)) push(t);
  });
  return out;
}

