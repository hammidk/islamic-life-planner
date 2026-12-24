import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDraggable } from '@dnd-kit/core';
import { ChevronDownIcon, MoreHorizontalIcon, PlusIcon } from 'lucide-react';
import { PopoverMenu } from '../ui/PopoverMenu';
import { clickSuppressed } from '../../utils/dragState';
import { InlineCreate } from '../task/InlineCreate';
import { useQuickAdd } from '../../contexts/QuickAddContext';
import { DayTaskList } from '../DayTaskList';
import { SphereIcon } from '../SphereIcon';
import { blockDragId, useDayDrag } from './BlockDragLayer';
import { useApp } from '../../contexts/AppContext';
import { useSpheres } from '../../hooks/useSpheres';
import { fromMinutes } from '../../utils/prayer';
import { sphereSections } from '../../utils/sectionPlacement';
import { usePersistentFlag } from '../../utils/localPrefs';
import type { Task } from '../../types';

/** фон «Удела» в расписании: цвет сферы (#6E6AA6) с прозрачностью 12% поверх canvas, непрозрачный */
export const RIZQ_SLOT_SURFACE = 'bg-[#E5E5EB]';

interface TodaySphereListProps {
  sphereId: 'rizq' | 'other';
  /** закреплённые в блоке открытые дела */
  tasks: Task[];
  /** «Удел» со временем в расписании — стоит на своём месте, без ручки */
  slot?: {start: number;end: number;};
  /** блок можно переносить: долгое нажатие на заголовок и меню «⋯» */
  movable?: boolean;
  /** пункты меню «⋯»: undefined — пункта нет */
  onUp?: () => void;
  onDown?: () => void;
  /** «Вернуть на место» — только если блок перенесён сегодня */
  onReset?: () => void;
}

function NestedSection({
  sectionId,
  title,
  tasks,
  surface





}: {sectionId: string;title: string;tasks: Task[];surface: string;}) {
  const navigate = useNavigate();
  const [collapsed, toggle] = usePersistentFlag(`ilp.today.collapsed.section.${sectionId}`, false);
  return (
    <div>
      <div className="flex items-center gap-1.5 py-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Развернуть «${title}»` : `Свернуть «${title}»`}
          className="-ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-line/60">

          <ChevronDownIcon
            className={`h-4 w-4 transition-transform duration-200 ease-out ${collapsed ? '-rotate-90' : ''}`}
            strokeWidth={2}
            aria-hidden="true" />

        </button>
        <button
          type="button"
          onClick={() => navigate(`/sphere/rizq/section/${sectionId}`)}
          className="min-w-0 flex-1 truncate text-left text-[14px] font-semibold text-ink">

          {title}
          <span className="font-normal tabular-nums text-muted"> · {tasks.length}</span>
        </button>
      </div>
      {!collapsed && tasks.length > 0 ?
      <div className="pl-[22px]">
          <DayTaskList tasks={tasks} divider="divide-line" surface={surface} showDate={false} hideDone free />
        </div> :
      null}
    </div>);

}

/**
 * «Удел» или «Прочее» на «Сегодня»: сворачивается по шеврону (состояние запоминается),
 * заголовок ведёт на страницу сферы. У «Удела» внутри: разделы, ниже — дела без раздела.
 * Перенос: долгое нажатие на заголовок и перетаскивание или меню «⋯» (Поднять / Опустить /
 * Вернуть на место). Положение действует только сегодня.
 */
export function TodaySphereList({
  sphereId,
  tasks,
  slot,
  movable = false,
  onUp,
  onDown,
  onReset
}: TodaySphereListProps) {
  const navigate = useNavigate();
  const { sections } = useApp();
  const [collapsed, toggle] = usePersistentFlag(`ilp.today.collapsed.${sphereId}`, false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const { getSphere } = useSpheres();
  const sphere = getSphere(sphereId);
  const { openInline, mode, inlineSlot } = useQuickAdd();
  const createSlot = `block:${sphereId}`;
  const creating = mode === 'inline' && inlineSlot === createSlot;
  const surface = slot ? RIZQ_SLOT_SURFACE : 'bg-canvas';
  const draggable = movable && !slot;
  /** дело подержали над блоком — он его примет */
  const armed = useDayDrag().armed === `list:${sphereId}`;
  const { setNodeRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({
    id: blockDragId(`list:${sphereId}`),
    disabled: !draggable
  });

  const ownSections = sphereId === 'rizq' ? sphereSections(sections, 'rizq') : [];
  const sectionIds = new Set(ownSections.map((s) => s.id));
  const unsectioned = tasks.filter((t) => !t.sectionId || !sectionIds.has(t.sectionId));

  const menuItems = [
  ...(onUp ? [{ key: 'up', label: 'Поднять' }] : []),
  ...(onDown ? [{ key: 'down', label: 'Опустить' }] : []),
  ...(onReset ? [{ key: 'reset', label: 'Вернуть на место' }] : [])];


  return (
    <div
      ref={setNodeRef}
      data-plan-id={`list:${sphereId}`}
      data-armed={armed || undefined}
      className={`relative transition-opacity duration-150 ${slot ? `-mx-5 px-5 ${RIZQ_SLOT_SURFACE}` : 'bg-canvas'} ${
      isDragging ? 'opacity-40' : ''}`
      }>
      {/* рамка поверх строк: у них свой непрозрачный фон */}
      {armed ? <span aria-hidden="true" className="pointer-events-none absolute -inset-x-1.5 inset-y-0 z-10 rounded-xl border-2 border-primary bg-primary/10" /> : null}

      <div
        ref={draggable ? setActivatorNodeRef : undefined}
        {...(draggable ? listeners : {})}
        onClickCapture={(e) => {
          // после перетаскивания тап по заголовку не срабатывает
          if (clickSuppressed()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onContextMenu={(e) => draggable && e.preventDefault()}
        className={`flex items-center gap-1.5 py-2 ${draggable ? 'row-gesture' : ''}`}>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Развернуть «${sphere.name}»` : `Свернуть «${sphere.name}»`}
          className="-ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-line/60">

          <ChevronDownIcon
            className={`h-4 w-4 transition-transform duration-200 ease-out ${collapsed ? '-rotate-90' : ''}`}
            strokeWidth={2}
            aria-hidden="true" />

        </button>
        <button
          type="button"
          onClick={() => navigate(`/sphere/${sphere.id}`)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left">

          <SphereIcon id={sphere.id} color={sphere.color} className="h-[16px] w-[16px] shrink-0" />
          <span className="min-w-0 truncate text-[14px] font-semibold text-ink">
            {sphere.name}
            {tasks.length > 0 ? <span className="font-normal tabular-nums text-muted"> · {tasks.length}</span> : null}
            {slot ?
            <span className="font-normal tabular-nums text-muted">
                {' '}· {fromMinutes(slot.start)}–{fromMinutes(slot.end)}
              </span> :
            null}
          </span>
        </button>
        {draggable && menuItems.length > 0 ?
        <button
          ref={menuRef}
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={`Переместить «${sphere.name}»`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-line/60 hover:text-ink-soft">

            <MoreHorizontalIcon className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
          </button> :
        null}
      </div>

      <PopoverMenu
        open={menuOpen}
        anchor={menuRef.current}
        items={menuItems}
        label={`Переместить «${sphere.name}»`}
        onClose={() => setMenuOpen(false)}
        onSelect={(key) => {
          setMenuOpen(false);
          if (key === 'up') onUp?.();else
          if (key === 'down') onDown?.();else
          onReset?.();
        }} />

      {!collapsed ?
      <div className="pb-1 pl-[26px]">
          {ownSections.filter((s) => tasks.some((t) => t.sectionId === s.id)).map((section) =>
        <NestedSection
          key={section.id}
          sectionId={section.id}
          title={section.title}
          tasks={tasks.filter((t) => t.sectionId === section.id)}
          surface={surface} />

        )}
          {unsectioned.length > 0 ?
        <DayTaskList tasks={unsectioned} divider="divide-line" surface={surface} showDate={false} hideDone free /> :
        null}
          {creating ?
        <div className="pt-2">
              <InlineCreate slot={createSlot} />
            </div> :

        <button
          type="button"
          onClick={() => openInline({ sphere: sphereId, todayBlock: sphereId }, createSlot)}
          className="flex min-h-[36px] items-center gap-1.5 text-[13.5px] font-medium text-primary">

              <PlusIcon className="h-[15px] w-[15px]" strokeWidth={2.2} aria-hidden="true" />
              Добавить задачу
            </button>
        }
        </div> :
      null}
    </div>);

}
