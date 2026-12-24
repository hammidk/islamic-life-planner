import { useState } from 'react';
import { PlusIcon } from 'lucide-react';
import { SortableList } from './SortableList';
import type { DragRowState } from './SortableList';
import { TaskActionSheet } from './TaskActionSheet';
import { TaskItem } from './TaskItem';
import { InlineCreate } from './InlineCreate';
import type { EditPlace } from './InlineEdit';
import type { TaskItemLook, TaskItemProps } from './TaskItem';
import { FreeList } from '../today/FreeList';
import { TaskRow } from '../TaskRow';
import { useApp } from '../../contexts/AppContext';
import { useLive } from '../../contexts/LiveDataContext';
import { afterSlot, subSlot, useQuickAdd } from '../../contexts/QuickAddContext';
import { isDoneOn, isSkippedOn } from '../../utils/occurrence';
import { usePersistentFlag } from '../../utils/localPrefs';
import { childAnchor } from '../../utils/taskFamily';
import { compareOrder } from '../../utils/taskOptions';
import { useTaskTree } from '../../hooks/useTaskTree';
import { isBlockSphere } from '../../utils/todayPlace';
import { buildTaskTree, canMoveUnder } from '../../utils/taskTree';
import type { TaskNode } from '../../utils/taskTree';
import type { Task } from '../../types';

interface TaskListProps {
  /** дела списка вместе с подзадачами — порядок уже задан */
  tasks: Task[];
  look: TaskItemLook;
  /** разделители между строками, например divide-line */
  divider?: string;
  /** выполненные дела исчезают из списка после короткой паузы */
  hideDone?: boolean;
  /** день списка: отметка повторяющегося дела — вхождение этого дня (по умолчанию сегодня) */
  day?: string;
  /** порядок по времени, а при равном — ручной («Сегодня», экран дня) */
  byTime?: boolean;
  /** Enter в правке только сохраняет, новой строки нет («История») */
  noInsert?: boolean;
  /** «Сегодня»: дела переносит общий BlockDragLayer — по всему расписанию, а не внутри списка */
  free?: boolean;
}

/** Свёрнуты ли подзадачи дела: запоминается на устройстве, по умолчанию развёрнуты */
function SubtaskFold({ id, children }: {id: string;children: (collapsed: boolean, toggle: () => void) => JSX.Element;}) {
  const [collapsed, toggle] = usePersistentFlag(`ilp.subtasks.collapsed.${id}`, false);
  return children(collapsed, toggle);
}

/**
 * Список дел на любом экране: подзадачи под родителем (отступ 28 px, линия слева),
 * свайпы, долгое нажатие, перетаскивание (дело переезжает вместе с подзадачами).
 */
export function TaskList({ tasks, look, divider = 'divide-line', hideDone = false, day, byTime = false, noInsert = false, free = false }: TaskListProps) {
  const { tasks: all, toggleTask, setSkipped, reorderTasks } = useApp();
  const { indentTask, outdentTask, moveTaskUnder } = useTaskTree();
  const [completing, setCompleting] = useState<string[]>([]);
  const [menuTask, setMenuTask] = useState<Task | null>(null);
  const nodes = buildTaskTree(tasks, all);

  const { todayISO } = useLive();
  const listDay = day ?? todayISO;

  /** пустая строка сразу под делом; ключ постоянный — в цепочке Enter поле и фокус не пересоздаются */
  const { mode, inlineSlot, openInline } = useQuickAdd();
  const createBelow = (ids: string[]) => {
    const afterId = mode === 'inline' ? ids.find((id) => inlineSlot === afterSlot(id)) : undefined;
    return afterId ?
    { afterId, key: 'create-below', node: <InlineCreate slot={inlineSlot} variant={look.variant} /> } :
    null;
  };
  const placeOf = (ids: string[], id: string): EditPlace | undefined =>
  noInsert ?
  undefined :
  { following: ids.slice(ids.indexOf(id) + 1), day: look.showPrefix ? undefined : listDay, byTime };
  const topIds = nodes.map((n) => n.task.id);

  const handleToggle = (task: Task) => {
    // тап по ✕ возвращает пропущенное дело на место
    if (isSkippedOn(task, listDay)) {
      setSkipped(task.id, false, listDay);
      return;
    }
    if (!hideDone || isDoneOn(task, listDay)) {
      toggleTask(task.id, listDay);
      return;
    }
    if (completing.includes(task.id)) return;
    // короткая пауза, чтобы отметка была видна перед исчезновением
    setCompleting((prev) => [...prev, task.id]);
    window.setTimeout(() => {
      toggleTask(task.id, listDay);
      setCompleting((prev) => prev.filter((id) => id !== task.id));
    }, 450);
  };

  const item = (
  task: Task,
  drag: DragRowState,
  extra: {onIndent: () => void;onOutdent?: () => void;parentTitle?: string;sub?: boolean;level: string[];subtasks?: TaskItemProps['subtasks'];}) =>

  <TaskItem
    task={task}
    look={extra.sub ? { ...look, onMove: null, todayToggle: look.todayToggle && !task.todayBlock && !isBlockSphere(task.sphere) } : look}
    drag={drag}
    parentTitle={extra.parentTitle}
    subtasks={extra.subtasks}
    day={listDay}
    place={placeOf(extra.level, task.id)}
    completing={completing.includes(task.id) || Boolean(task.parentId && completing.includes(task.parentId))}
    onToggle={handleToggle}
    onMenu={setMenuTask}
    onSkip={isSkippedOn(task, listDay) ? undefined : () => setSkipped(task.id, true, listDay)}
    onIndent={extra.onIndent}
    onOutdent={extra.onOutdent} />;


  /** копия строки в руке при перетаскивании */
  const prayer = look.variant === 'prayer';
  /** копия строки в руке: в блоке намаза — подсветка white/10 поверх цвета блока, без тени */
  const overlay = (task: Task) =>
  <div className={`rounded-xl px-1 ${look.surface}`}>
      <div className={prayer ? '-mx-1 rounded-xl bg-white/10 px-1' : ''}>
        <TaskRow
        task={task}
        variant={look.variant}
        showDate={look.showDate}
        sphereColor={look.sphereColor}
        showPrefix={look.showPrefix}
        durationInMeta={look.durationInMeta} />
      
      </div>
    </div>;


  /** «Добавить подзадачу»: встаёт последней и видна там же, где само дело */
  const addSubtask = (task: Task, last: Task | undefined) =>
  openInline(
    {
      parentId: task.id,
      sphere: task.sphere,
      sectionId: task.sectionId ?? '',
      date: task.date ?? '',
      repeat: task.repeat,
      // опора — как у соседних подзадач, иначе собьётся их порядок
      anchor: last ? last.after : childAnchor(task),
      dayList: byTime,
      todaySectionId: task.todaySectionId,
      todayBlock: task.todayBlock,
      ...(last ? { after: { id: last.id } } : null)
    },
    subSlot(task.id)
  );

  const renderNode = (node: TaskNode, index: number, drag: DragRowState) => {
    const own = all.filter((t) => t.parentId === node.task.id && t.status !== 'cancelled').sort(compareOrder);
    // в блоке намаза строки остаются прежними; у подзадачи своих подзадач нет
    const foldable = !prayer && !node.parentTitle && own.length > 0;
    const renderWith = (collapsed: boolean, toggle: () => void) => {
      const add = foldable && !noInsert;
      return (
        <div>
          {item(node.task, drag, {
            level: topIds,
            parentTitle: node.parentTitle,
            subtasks: foldable ? { collapsed, done: own.filter((t) => isDoneOn(t, listDay)).length, total: own.length, onToggle: toggle } : undefined,
            // свайп вправо: под дело непосредственно выше; у подзадачи — тост «Глубже нельзя»
            onIndent: () => indentTask(node.task.id, nodes[index - 1]?.task.id),
            onOutdent: node.parentTitle ? () => outdentTask(node.task.id) : undefined
          })}
          {/* на «Сегодня» подзадачи дела в руке остаются бледными: иначе экран под пальцем сдвинется */}
          {!collapsed && (node.children.length > 0 || add) && (free || !drag.isDragging) ?
          <div className={`mb-1 ml-[11px] border-l pl-[17px] ${prayer ? 'border-white/25' : 'border-line'} ${drag.isDragging ? 'opacity-40' : ''}`}>
              <SortableList
              items={node.children}
              getId={(t) => t.id}
              extra={createBelow(node.children.map((t) => t.id))}
              onReorder={reorderTasks}
              onMenu={setMenuTask}
              overlayClassName={prayer ? 'rounded-xl' : undefined}
              className={`divide-y ${divider}`}
              renderOverlay={overlay}
              renderItem={(sub, subDrag) =>
              item(sub, subDrag, {
                sub: true,
                level: node.children.map((t) => t.id),
                onIndent: () => indentTask(sub.id, undefined),
                onOutdent: () => outdentTask(sub.id, topIds.slice(index + 1))
              })
              } />

              {!add ? null :
            mode === 'inline' && inlineSlot === subSlot(node.task.id) ?
            <div className="pt-2"><InlineCreate slot={inlineSlot} /></div> :

            <button
              type="button"
              onClick={() => addSubtask(node.task, own[own.length - 1])}
              className="flex min-h-[36px] items-center gap-1.5 text-[13.5px] font-medium text-primary">

                  <PlusIcon className="h-[15px] w-[15px]" strokeWidth={2.2} aria-hidden="true" />
                  Добавить подзадачу
                </button>
            }
            </div> :
          null}
        </div>);

    };
    return foldable ? <SubtaskFold id={node.task.id}>{renderWith}</SubtaskFold> : renderWith(false, () => undefined);
  };


  return (
    <>
      {free ?
      <FreeList
        items={nodes}
        getId={(n) => n.task.id}
        extra={createBelow(topIds)}
        className={`divide-y ${divider}`}
        onMenu={(n) => setMenuTask(n.task)}
        renderItem={(n, drag) => renderNode(n, nodes.indexOf(n), drag)} /> :

      <SortableList
        items={nodes}
        getId={(n) => n.task.id}
        extra={createBelow(topIds)}
        className={`divide-y ${divider}`}
        onReorder={reorderTasks}
        onMenu={(n) => setMenuTask(n.task)}
        canNest={(n, parent) => canMoveUnder(all, n.task.id, parent.task.id) === null}
        onNest={(n, parent) => moveTaskUnder(n.task.id, parent.task.id)}
        overlayClassName={prayer ? 'rounded-xl' : undefined}
        renderOverlay={(n) =>
        <div>
            {overlay(n.task)}
            {n.children.length > 0 ?
          <p className={`pb-2 pl-[40px] text-[12px] ${prayer ? 'text-white/70' : 'text-muted'} ${look.surface}`}>+ подзадач: {n.children.length}</p> :
          null}
          </div>
        }
        renderItem={(n, drag) => renderNode(n, nodes.indexOf(n), drag)} />
      }

      <TaskActionSheet task={menuTask} day={listDay} onClose={() => setMenuTask(null)} />
    </>);

}
