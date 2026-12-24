import { CalendarCheckIcon, CalendarPlusIcon, ChevronDownIcon, FolderInputIcon, PinIcon } from 'lucide-react';
import { TaskRow } from '../TaskRow';
import { SwipeRow } from './SwipeRow';
import type { DragRowState } from './SortableList';
import { InlineEdit } from './InlineEdit';
import type { EditPlace } from './InlineEdit';
import { useApp } from '../../contexts/AppContext';
import { useQuickAdd } from '../../contexts/QuickAddContext';
import { useLive } from '../../contexts/LiveDataContext';
import { useTaskDelete } from '../../hooks/useTaskDelete';
import { canPin, isBlockSphere, togglePin } from '../../utils/todayPlace';
import type { Task } from '../../types';

/** Как выглядит строка в конкретном списке */
export interface TaskItemLook {
  /** непрозрачный фон строки (под ним — слои действий) */
  surface: string;
  showDate?: boolean;
  sphereColor?: boolean;
  /** «Вт 10:00» перед названием (сферы и разделы) */
  showPrefix?: boolean;
  durationInMeta?: boolean;
  /** кнопка «На сегодня» (сферы и разделы); в «Уделе» и «Прочем» — закрепление на «Сегодня» */
  todayToggle?: boolean;
  /** без подписи намаза в мета-строке (список внутри блока намаза) */
  hidePrayer?: boolean;
  /** кнопка «Переместить в раздел»; null — разделов нет */
  onMove?: ((task: Task) => void) | null;
  /** prayer — внутри блока намаза: белый текст в цвет блока (см. TaskRow) */
  variant?: 'default' | 'prayer';
}

export interface TaskItemProps {
  task: Task;
  look: TaskItemLook;
  /** перетаскивание из SortableList */
  drag?: DragRowState;
  /** временная отметка до автоскрытия */
  completing?: boolean;
  onToggle?: (task: Task) => void;
  onMenu: (task: Task) => void;
  /** «Не выполнено» за день списка; нет — дело уже пропущено */
  onSkip?: () => void;
  onIndent?: () => void;
  onOutdent?: () => void;
  /** подзадача без родителя в этом списке: «↳ Название родителя» */
  parentTitle?: string;
  /** у дела есть подзадачи: стрелка сворачивает их, свёрнутые — счётчик «2/3» */
  subtasks?: {collapsed: boolean;done: number;total: number;onToggle: () => void;};
  /** день списка — для отметки вхождения повторяющегося дела */
  day?: string;
  /** место в списке — для новой строки по Enter в правке */
  place?: EditPlace;
}

/** «На сегодня»: дата = сегодня без времени; повторное нажатие снимает дату */
function TodayToggle({ task }: {task: Task;}) {
  const { updateTask } = useApp();
  const { todayISO } = useLive();
  if (task.time) return null;
  const on = task.date === todayISO;
  return (
    <button
      type="button"
      onClick={() => updateTask(task.id, { date: on ? undefined : todayISO })}
      aria-pressed={on}
      aria-label={on ? `Убрать «${task.title}» с сегодня` : `Отметить «${task.title}» на сегодня`}
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ease-out ${
      on ? 'bg-primary-tint text-primary' : 'text-muted hover:bg-canvas hover:text-ink'}`
      }>

      {on ?
      <CalendarCheckIcon className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden="true" /> :
      <CalendarPlusIcon className="h-[16px] w-[16px]" strokeWidth={1.8} aria-hidden="true" />}
    </button>);

}

/** «Показывать на «Сегодня»»: закрепляет дело в блоке своей сферы, пока оно не выполнено */
function PinToggle({ task }: {task: Task;}) {
  const { updateTask, sections } = useApp();
  if (!canPin(task, sections)) return null;
  const on = Boolean(task.todayBlock);
  return (
    <button
      type="button"
      onClick={() => updateTask(task.id, togglePin(task))}
      aria-pressed={on}
      aria-label={on ? `Не показывать «${task.title}» на «Сегодня»` : `Показывать «${task.title}» на «Сегодня»`}
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ease-out ${
      on ? 'bg-primary-tint text-primary' : 'text-muted hover:bg-canvas hover:text-ink'}`
      }>

      <PinIcon className="h-[16px] w-[16px]" strokeWidth={1.8} fill={on ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>);

}

/** Одна строка дела на всех экранах: жесты, правка на месте, стрелка подзадач */
export function TaskItem({ task, look, drag, completing, onToggle, onMenu, onSkip, onIndent, onOutdent, parentTitle, subtasks, day, place }: TaskItemProps) {
  const { tasks } = useApp();
  const { editingId, startEdit } = useQuickAdd();
  const remove = useTaskDelete();

  if (editingId === task.id) return <InlineEdit task={task} place={place} />;

  const hasChildren = tasks.some((t) => t.parentId === task.id && t.status !== 'cancelled');

  return (
    <div>
      <SwipeRow
        id={task.id}
        label={task.title}
        surface={look.surface}
        onLongPress={() => onMenu(task)}
        onDelete={() => void remove(task)}
        confirmDelete={hasChildren}
        onSkip={onSkip}
        onIndent={onIndent}
        onSwipeOutdent={onOutdent}
        variant={look.variant}
        dragListeners={drag?.dragListeners}
        dragging={drag?.isDragging}
        nestTarget={drag?.nestTarget}>

        {parentTitle ?
        <p className={`-mb-2.5 truncate pl-[35px] pt-2 text-[11.5px] ${look.variant === 'prayer' ? 'text-white/70' : 'text-muted'}`}>↳ {parentTitle}</p> :
        null}
        <TaskRow
          task={task}
          showDate={look.showDate}
          sphereColor={look.sphereColor}
          showPrefix={look.showPrefix}
          durationInMeta={look.durationInMeta}
          day={day}
          hidePrayer={look.hidePrayer}
          variant={look.variant}
          checked={completing || undefined}
          onToggle={onToggle ? () => onToggle(task) : undefined}
          onOpen={(t) => startEdit(t.id)}
          right={
          <span className="flex shrink-0 items-center">
              {look.todayToggle ? isBlockSphere(task.sphere) ? <PinToggle task={task} /> : <TodayToggle task={task} /> : null}
              {look.onMove ?
            <button
              type="button"
              onClick={() => look.onMove?.(task)}
              aria-label={`Переместить «${task.title}» в раздел`}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-canvas hover:text-ink">

                  <FolderInputIcon className="h-[16px] w-[16px]" strokeWidth={1.8} aria-hidden="true" />
                </button> :
            null}
              {subtasks ?
            <button
              type="button"
              onClick={subtasks.onToggle}
              aria-expanded={!subtasks.collapsed}
              aria-label={`${subtasks.collapsed ? 'Показать' : 'Скрыть'} подзадачи: ${task.title}`}
              className="flex shrink-0 items-center gap-1 rounded-full px-1.5 py-1 text-[12px] text-muted transition-colors duration-150 ease-out hover:bg-surface">

                  {subtasks.collapsed ? <span className="tabular-nums">{subtasks.done}/{subtasks.total}</span> : null}
                  <ChevronDownIcon
                className={`h-4 w-4 transition-transform duration-200 ease-out ${subtasks.collapsed ? '' : 'rotate-180'}`}
                strokeWidth={1.8}
                aria-hidden="true" />

                </button> :
            null}
            </span>
          } />

      </SwipeRow>
    </div>);

}
