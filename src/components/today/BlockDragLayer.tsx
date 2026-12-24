import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DndContext, DragOverlay } from '@dnd-kit/core';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { useDragSensors } from '../task/SortableList';
import { TaskRow } from '../TaskRow';
import { SphereIcon } from '../SphereIcon';
import { useSpheres } from '../../hooks/useSpheres';
import { dropIndex } from '../../utils/blockPlacement';
import { HOVER_MS, groupRects, isArmed, lineAt, nextHover, rectAt } from '../../utils/dayDrag';
import type { DragRect, Hover } from '../../utils/dayDrag';
import { NEST_OFFSET, STILL_DISTANCE } from '../../utils/dragDrop';
import { setDragActive } from '../../utils/dragState';
import { isListId } from '../../utils/manualOrder';
import { taskAnchor } from '../../utils/planAnchors';
import { sectionItemId } from '../../utils/sectionPlacement';
import { canMoveUnder } from '../../utils/taskTree';
import type { Section, Task } from '../../types';

/** Что произойдёт, если отпустить сейчас; id — элементы расписания в формате planItemId */
export type DayDrop =
/** встать в расписание сразу под этими элементами (сверху вниз) */
{kind: 'place';above: string[];} |
/** войти в подсвеченный блок «Удел»/«Прочее» */
{kind: 'pin';block: string;} |
/** новый порядок внутри своего блока */
{kind: 'reorder';ids: string[];} |
{kind: 'nest';parentId: string;};

interface BlockDragLayerProps {
  children: React.ReactNode;
  /** разделы и дела экрана: подпись элемента в руке, подзадачи, вложение */
  sections: Section[];
  tasks: Task[];
  onDrop: (id: string, drop: DayDrop) => void;
  /** сколько элементов может остаться выше: «Удел» и «Прочее» не выходят из своего окна */
  rangeOf: (id: string) => {from: number;to: number;};
}

interface DayDragState {
  /** дело, которое примет подзадачу */
  nestId: string | null;
  /** блок, который примет дело: подсвечен */
  armed: string | null;
}

const DayDragContext = createContext<DayDragState>({ nestId: null, armed: null });
export const useDayDrag = () => useContext(DayDragContext);

/** id переносимого элемента в dnd-kit — «block:» и id элемента расписания */
export const blockDragId = (planId: string) => `block:${planId}`;

const TASK = 'task:';
const taskIdOf = (planId: string) => planId.startsWith(TASK) ? planId.slice(TASK.length) : null;

const pointOf = (e: Event | null): {x: number;y: number;} | null => {
  if (!e) return null;
  if ('touches' in e) {
    const t = (e as TouchEvent).touches[0] ?? (e as TouchEvent).changedTouches[0];
    return t ? { x: t.clientX, y: t.clientY } : null;
  }
  return 'clientY' in e ? { x: (e as PointerEvent).clientX, y: (e as PointerEvent).clientY } : null;
};

/**
 * Перенос по расписанию «Сегодня»: дела, «Удел», «Прочее» и разделы. Долгое нажатие берёт элемент,
 * линия показывает, между какими он встанет; намазы и «Завершение дня» не двигаются. Дело, которое
 * подержали над «Уделом» или «Прочим», блок принимает (подсветка); сдвиг вправо над другим делом —
 * подзадача, как в остальных списках.
 */
export function BlockDragLayer({ children, sections, tasks, onDrop, rangeOf }: BlockDragLayerProps) {
  const sensors = useDragSensors();
  const { getSphere } = useSpheres();
  const rootRef = useRef<HTMLDivElement>(null);
  /** id элемента расписания в руке: «task:<id>», «list:rizq», «section:<id>» */
  const [active, setActive] = useState<string | null>(null);
  const [line, setLine] = useState<{y: number;left: number;width: number;} | null>(null);
  const [state, setState] = useState<DayDragState>({ nestId: null, armed: null });
  const start = useRef({ x: 0, y: 0 });
  const last = useRef({ x: 0, y: 0 });
  const hover = useRef<Hover | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const target = useRef<DayDrop | null>(null);
  const activeRef = useRef<string | null>(null);

  const parentOf = (id: string) => {
    const parent = tasks.find((t) => taskAnchor(t.id) === id)?.parentId;
    return parent ? taskAnchor(parent) : undefined;
  };

  const rowRects = (rows: HTMLElement[], own: string): DragRect[] => {
    const rects = rows.map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.dataset.rowId ? taskAnchor(el.dataset.rowId) : el.dataset.planId as string, top: r.top, bottom: r.bottom };
    }).filter((r) => r.bottom > r.top);
    rects.sort((a, b) => a.top - b.top);
    return groupRects(rects, parentOf).filter((r) => r.id !== own && parentOf(r.id) !== own);
  };

  const show = (drop: DayDrop, y: number | null, next: DayDragState) => {
    target.current = drop;
    const box = rootRef.current?.getBoundingClientRect();
    setLine(y === null || !box ? null : { y, left: box.left, width: box.width });
    setState((prev) => prev.nestId === next.nestId && prev.armed === next.armed ? prev : next);
  };

  /** где окажется элемент, если отпустить его сейчас */
  const measure = () => {
    const root = rootRef.current;
    const planId = activeRef.current;
    if (!root || !planId) return;
    const { x, y } = last.current;
    const all = Array.from(root.querySelectorAll<HTMLElement>('[data-plan-id], [data-row-id]'));
    // дела внутри блоков, разделов и намазов — не элементы расписания
    const inPlan = all.filter((el) => !el.dataset.rowId || !el.closest('[data-plan-id]'));
    const rects = rowRects(inPlan, planId);
    const taskId = taskIdOf(planId);
    const none = { nestId: null, armed: null };

    if (taskId) {
      const ownRow = all.find((el) => el.dataset.rowId === taskId);
      const ownBlock = ownRow?.closest<HTMLElement>('[data-plan-id^="list:"]') ?? null;
      const ownList = ownRow?.closest<HTMLElement>('[data-free-list]');
      const siblings = ownBlock && ownList ? rowRects(Array.from(ownList.querySelectorAll<HTMLElement>('[data-row-id]')), planId) : [];

      if (x - start.current.x > NEST_OFFSET) {
        const parent = taskIdOf(rectAt([...siblings, ...rects], y)?.id ?? '');
        if (parent && canMoveUnder(tasks, taskId, parent) === null) {
          hover.current = null;
          show({ kind: 'nest', parentId: parent }, null, { nestId: parent, armed: null });
          return;
        }
      }

      const block = rects.find((r) => isListId(r.id) && y >= r.top && y < r.bottom)?.id;
      if (ownBlock && block === ownBlock.dataset.planId) {
        hover.current = null;
        const at = dropIndex(siblings, y);
        const ids = siblings.map((r) => taskIdOf(r.id) as string);
        show({ kind: 'reorder', ids: [...ids.slice(0, at), taskId, ...ids.slice(at)] }, lineAt(siblings, at, y), none);
        return;
      }

      const now = performance.now();
      hover.current = nextHover(hover.current, block, now);
      window.clearTimeout(hoverTimer.current);
      const over = hover.current;
      if (isArmed(over, now)) {
        show({ kind: 'pin', block: block as string }, null, { nestId: null, armed: block as string });
        return;
      }
      // палец может стоять неподвижно: время проверяет таймер
      if (over) hoverTimer.current = window.setTimeout(() => measureRef.current(), HOVER_MS + 10 - (now - over.since));
    }

    // «Свободно» — не элемент порядка, но место между строками показывает
    const { from, to } = rangeOf(planId);
    const solid = rects.filter((r) => !r.id.startsWith('free:'));
    const firstAt = (count: number) => count <= 0 ? 0 : count > solid.length ? rects.length : rects.indexOf(solid[count - 1]) + 1;
    const lowest = to >= solid.length ? rects.length : rects.indexOf(solid[to]);
    const at = Math.min(Math.max(dropIndex(rects, y), firstAt(from)), Math.max(lowest, firstAt(from)));
    show({ kind: 'place', above: rects.slice(0, at).filter((r) => !r.id.startsWith('free:')).map((r) => r.id) }, lineAt(rects, at, y), none);
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;

  useEffect(() => {
    if (!active) return;
    const onMove = (e: Event) => {
      last.current = pointOf(e) ?? last.current;
      measureRef.current();
    };
    const onScroll = () => measureRef.current();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.clearTimeout(hoverTimer.current);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('scroll', onScroll);
    };
  }, [active]);

  const reset = () => {
    window.clearTimeout(hoverTimer.current);
    activeRef.current = null;
    target.current = null;
    hover.current = null;
    setActive(null);
    setLine(null);
    setState({ nestId: null, armed: null });
    setDragActive(false);
  };

  const onDragStart = ({ active: a, activatorEvent }: DragStartEvent) => {
    const planId = String(a.id).replace('block:', '');
    activeRef.current = planId;
    start.current = pointOf(activatorEvent) ?? { x: 0, y: 0 };
    last.current = start.current;
    setActive(planId);
    setDragActive(true);
    navigator.vibrate?.(8);
    measure();
  };

  const onDragEnd = ({ delta }: DragEndEvent) => {
    const planId = activeRef.current;
    const drop = target.current;
    reset();
    // отпустили на месте — ничего не меняем
    if (!planId || !drop || Math.abs(delta.x) < STILL_DISTANCE && Math.abs(delta.y) < STILL_DISTANCE) return;
    onDrop(planId, drop);
  };

  const sphere = active && isListId(active) ? getSphere(active.slice('list:'.length)) : null;
  const section = active ? sections.find((s) => sectionItemId(s.id) === active) : undefined;
  const task = active ? tasks.find((t) => taskAnchor(t.id) === active) : undefined;
  const subtasks = task ? tasks.filter((t) => t.parentId === task.id && t.status !== 'cancelled').length : 0;

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={reset}>
      <DayDragContext.Provider value={state}>
        <div ref={rootRef}>{children}</div>
      </DayDragContext.Provider>
      {createPortal(
        <>
          <DragOverlay modifiers={[restrictToVerticalAxis]} dropAnimation={null} zIndex={70}>
            {task ?
            <div className="scale-[1.02] rounded-xl bg-canvas px-1 shadow-[0_10px_24px_rgba(29,33,30,0.16)]">
                <TaskRow task={task} showDate={false} sphereColor />
                {subtasks > 0 ? <p className="pb-2 pl-[40px] text-[12px] text-muted">+ подзадач: {subtasks}</p> : null}
              </div> :
            sphere || section ?
            <div className="flex scale-[1.02] items-center gap-2 rounded-xl bg-canvas px-3 py-2.5 shadow-[0_10px_24px_rgba(29,33,30,0.16)]">
                {sphere ? <SphereIcon id={sphere.id} color={sphere.color} className="h-[16px] w-[16px] shrink-0" /> : null}
                <span className="min-w-0 truncate text-[14px] font-semibold text-ink">{sphere?.name ?? section?.title}</span>
              </div> :
            null}
          </DragOverlay>
          {line ?
          <span
            aria-hidden="true"
            data-drop-line
            className="pointer-events-none fixed z-[65] h-[3px] -translate-y-1/2 rounded-full bg-primary"
            style={{ top: line.y, left: line.left, width: line.width }} /> :
          null}
        </>,
        document.body
      )}
    </DndContext>);

}
