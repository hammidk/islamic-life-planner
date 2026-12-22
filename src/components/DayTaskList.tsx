import { TaskList } from './task/TaskList';
import type { RepeatRule, Task } from '../types';

interface DayTaskListProps {
  tasks: Task[];
  divider: string;
  /** непрозрачный фон строки (под ним — слой действий) */
  surface?: string;
  /** выполненные дела исчезают из списка после короткой паузы */
  hideDone?: boolean;
  /** показывать дату в мета-строке */
  showDate?: boolean;
  /** название сферы цветом сферы */
  sphereColor?: boolean;
  /** день списка — для отметки вхождений повторяющихся дел */
  day?: string;
  /** список внутри блока намаза — без подписи намаза */
  hidePrayer?: boolean;
  /** prayer — оформление прежних пунктов блока намаза (белый текст в цвет блока) */
  variant?: 'default' | 'prayer';
  /** порядок по времени */
  byTime?: boolean;
  /** Enter в правке только сохраняет («История») */
  noInsert?: boolean;
  /** повтор новых дел, созданных по Enter */
  newRepeat?: RepeatRule;
}

/** Список дел дня (Сегодня, день, история): строки с раскрываемыми пунктами */
export function DayTaskList({
  tasks,
  divider,
  surface = 'bg-surface',
  hideDone = false,
  showDate = true,
  sphereColor = false,
  day,
  hidePrayer = false,
  variant = 'default',
  byTime,
  noInsert,
  newRepeat
}: DayTaskListProps) {
  return (
    <TaskList
      tasks={tasks}
      divider={divider}
      hideDone={hideDone}
      day={day}
      byTime={byTime}
      noInsert={noInsert}
      newRepeat={newRepeat}
      look={{ surface, showDate, sphereColor, checklist: variant !== 'prayer', hidePrayer, variant }} />);


}
