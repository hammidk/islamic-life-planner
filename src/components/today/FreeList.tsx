import React from 'react';
import { useDndMonitor, useDraggable } from '@dnd-kit/core';
import { blockDragId, useDayDrag } from './BlockDragLayer';
import type { DragRowState } from '../task/SortableList';
import { STILL_DISTANCE } from '../../utils/dragDrop';
import { taskAnchor } from '../../utils/planAnchors';

interface FreeListProps<T> {
  items: T[];
  getId: (item: T) => string;
  renderItem: (item: T, drag: DragRowState) => React.ReactNode;
  /** отпустили без движения — меню действий */
  onMenu: (item: T) => void;
  className?: string;
  /** не перетаскиваемый элемент после строки afterId — как в SortableList */
  extra?: {afterId: string | null;key: string;node: React.ReactNode;} | null;
}

function FreeRow({ id, onMenu, children }: {id: string;onMenu: () => void;children: (drag: DragRowState) => React.ReactNode;}) {
  const dragId = blockDragId(taskAnchor(id));
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: dragId });
  const { nestId } = useDayDrag();
  useDndMonitor({
    onDragEnd: ({ active, delta }) => {
      if (active.id === dragId && Math.abs(delta.x) < STILL_DISTANCE && Math.abs(delta.y) < STILL_DISTANCE) onMenu();
    }
  });
  return (
    <div ref={setNodeRef} className="relative">
      {children({ dragListeners: listeners as DragRowState['dragListeners'], isDragging, dropLine: null, nestTarget: nestId === id })}
    </div>);

}

/** Строки «Сегодня», которые переносит BlockDragLayer: между любыми элементами расписания, в блоки и из них */
export function FreeList<T>({ items, getId, renderItem, onMenu, className, extra }: FreeListProps<T>) {
  const rows: React.ReactNode[] = items.map((item) =>
  <FreeRow key={getId(item)} id={getId(item)} onMenu={() => onMenu(item)}>
      {(drag) => renderItem(item, drag)}
    </FreeRow>
  );
  if (extra) {
    const at = extra.afterId === null ? 0 : items.findIndex((i) => getId(i) === extra.afterId) + 1;
    if (extra.afterId === null || at > 0) rows.splice(at, 0, <div key={extra.key}>{extra.node}</div>);
  }
  return <div data-free-list className={className}>{rows}</div>;
}
