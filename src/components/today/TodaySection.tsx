import { useRef, useState } from 'react';
import { useDndMonitor, useDraggable } from '@dnd-kit/core';
import { ChevronDownIcon, MoreHorizontalIcon } from 'lucide-react';
import { blockDragId } from './BlockDragLayer';
import { PopoverMenu } from '../ui/PopoverMenu';
import { DayTaskList } from '../DayTaskList';
import { QuickAddRow } from '../sphere/QuickAddRow';
import { useApp } from '../../contexts/AppContext';
import { askConfirm } from '../../utils/confirm';
import { STILL_DISTANCE } from '../../utils/dragDrop';
import { clickSuppressed } from '../../utils/dragState';
import { sectionItemId } from '../../utils/sectionPlacement';
import { isSubmitEnter } from '../../utils/keyboard';
import { usePersistentFlag } from '../../utils/localPrefs';
import type { RepeatRule, Section, Task } from '../../types';

/** дела, созданные в разделе на «Сегодня», — привычки: по умолчанию каждый день */
export const SECTION_REPEAT: RepeatRule = { kind: 'daily' };

interface TodaySectionProps {
  section: Section;
  /** открытые дела раздела на этот день вместе с подзадачами, по порядку */
  tasks: Task[];
  day: string;
  /** «Поднять» / «Опустить» на один элемент расписания; undefined — некуда */
  onUp?: () => void;
  onDown?: () => void;
}

/**
 * Раздел в расписании «Сегодня»: заголовок со стрелкой и счётчиком, под ним карточка с делами
 * и строка «Дело в «Название»». Долгое нажатие на заголовок: потянуть — перенос по расписанию,
 * отпустить на месте — меню (оно же по «⋯»).
 */
export function TodaySection({ section, tasks, day, onUp, onDown }: TodaySectionProps) {
  const { addTask, renameSection, removeSection } = useApp();
  const [collapsed, toggle] = usePersistentFlag(`ilp.today.collapsed.section.${section.id}`, false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const pointerType = useRef('');
  const dragId = blockDragId(sectionItemId(section.id));
  const { setNodeRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({ id: dragId, disabled: name !== null });
  // взяли и отпустили не сдвинув — это долгое нажатие
  useDndMonitor({
    onDragEnd: ({ active, delta }) => {
      if (active.id === dragId && Math.abs(delta.x) < STILL_DISTANCE && Math.abs(delta.y) < STILL_DISTANCE) setMenuOpen(true);
    }
  });
  const { title } = section;

  const saveName = () => {
    const next = name?.trim();
    if (next && next !== title) renameSection(section.id, next);
    setName(null);
  };

  const remove = async () => {
    if (await askConfirm(`Удалить раздел «${title}»? Дела останутся в «Прочем»`)) removeSection(section.id);
  };

  return (
    <section
      ref={setNodeRef}
      data-plan-id={sectionItemId(section.id)}
      aria-label={title}
      className={`relative bg-canvas pb-3 pt-1 transition-opacity duration-150 ${isDragging ? 'opacity-40' : ''}`}>

      {name === null ?
      <div
        ref={setActivatorNodeRef}
        {...listeners}
        onPointerDownCapture={(e) => {
          pointerType.current = e.pointerType;
        }}
        onClickCapture={(e) => {
          // после переноса тап по заголовку не срабатывает
          if (clickSuppressed()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          // правая кнопка мыши — то же меню; на телефоне его открывает долгое нажатие
          if (pointerType.current !== 'touch') setMenuOpen(true);
        }}
        className="row-gesture flex items-center gap-1.5 py-2">
          <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Развернуть «${title}»` : `Свернуть «${title}»`}
          className="flex min-h-[32px] min-w-0 flex-1 items-center gap-1.5 text-left">

            <ChevronDownIcon
            className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ease-out ${collapsed ? '-rotate-90' : ''}`}
            strokeWidth={2}
            aria-hidden="true" />

            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{title}</span>
            <span className="shrink-0 text-[12.5px] tabular-nums text-muted">{tasks.length}</span>
          </button>
          <button
          ref={menuRef}
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={`Меню раздела «${title}»`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-line/60 hover:text-ink-soft">

            <MoreHorizontalIcon className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div> :

      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={saveName}
        onKeyDown={(e) => {
          if (isSubmitEnter(e)) {
            e.preventDefault();
            saveName();
          }
          if (e.key === 'Escape') setName(null);
        }}
        enterKeyHint="done"
        aria-label="Новое название раздела"
        className="mb-1 w-full rounded-xl border border-primary/40 bg-surface px-3 py-2 text-[16px] font-semibold text-ink focus:outline-none" />
      }

      <PopoverMenu
        open={menuOpen}
        anchor={menuRef.current}
        items={[
        ...(onUp ? [{ key: 'up', label: 'Поднять' }] : []),
        ...(onDown ? [{ key: 'down', label: 'Опустить' }] : []),
        { key: 'rename', label: 'Переименовать' },
        { key: 'delete', label: 'Удалить раздел' }]
        }
        label={`Меню раздела «${title}»`}
        onClose={() => setMenuOpen(false)}
        onSelect={(key) => {
          setMenuOpen(false);
          if (key === 'rename') setName(title);else
          if (key === 'delete') void remove();else
          if (key === 'up') onUp?.();else
          onDown?.();
        }} />

      {!collapsed ?
      <div className="rounded-card border border-line bg-surface px-4 shadow-card">
          {tasks.length > 0 ?
        <DayTaskList tasks={tasks} divider="divide-line" showDate={false} day={day} hideDone newRepeat={SECTION_REPEAT} /> :
        null}
          <div className={tasks.length > 0 ? 'border-t border-line' : ''}>
            <QuickAddRow
            placeholder={`Дело в «${title}»`}
            onAdd={(t) => addTask({ title: t, sphere: section.sphere, sectionId: section.id, date: day, repeat: SECTION_REPEAT })} />
          </div>
        </div> :
      null}
    </section>);

}
