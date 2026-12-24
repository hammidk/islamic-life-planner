import { SheetOption } from './SheetOption';
import { useApp } from '../../contexts/AppContext';
import { useSpheres } from '../../hooks/useSpheres';
import { useLive } from '../../contexts/LiveDataContext';
import { todaySections } from '../../utils/sectionPlacement';
import { isOnToday, pinnedTo, putInTodaySection, putOnToday, takeOffToday, todaySectionOf } from '../../utils/todayPlace';
import type { Task } from '../../types';

/** «Добавить на «Сегодня»»: без раздела, в раздел «Сегодня» или убрать. Дело остаётся в своей сфере */
export function TodayPicker({ task, onDone }: {task: Task;onDone: () => void;}) {
  const { sections, updateTask } = useApp();
  const { todayISO } = useLive();
  const section = todaySectionOf(task, sections);
  const on = isOnToday(task, sections, todayISO);
  const apply = (patch: Partial<Omit<Task, 'id'>>) => {
    updateTask(task.id, patch);
    onDone();
  };
  return (
    <div className="-mx-3">
      <SheetOption label="Без раздела" selected={on && !section && !task.todayBlock} onClick={() => apply(putOnToday(task, todayISO))} />
      {todaySections(sections).map((s) =>
      <SheetOption key={s.id} label={s.title} selected={section?.id === s.id} onClick={() => apply(putInTodaySection(s.id))} />
      )}
      {on ? <SheetOption label="Убрать с «Сегодня»" onClick={() => apply(takeOffToday(task, todayISO))} /> : null}
    </div>);

}

/** подпись к строке: где дело стоит на «Сегодня» */
export function useTodayHint(task: Task): string {
  const { sections } = useApp();
  const { todayISO } = useLive();
  const { getSphere } = useSpheres();
  const block = pinnedTo(task, sections);
  return todaySectionOf(task, sections)?.title ?? (block ? `Блок «${getSphere(block).name}»` : isOnToday(task, sections, todayISO) ? 'Без раздела' : 'Нет');
}
