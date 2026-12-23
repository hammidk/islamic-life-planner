import React from 'react';
import { CheckIcon, XIcon } from 'lucide-react';
import { SphereIcon } from './SphereIcon';
import { useApp } from '../contexts/AppContext';
import { useLive } from '../contexts/LiveDataContext';
import { isDoneOn, isRepeating, isSkippedOn } from '../utils/occurrence';
import { prayerName } from '../data/appData';
import { useSpheres } from '../hooks/useSpheres';
import { formatRowMeta, formatTimePrefix } from '../utils/taskOptions';
import type { Task } from '../types';

interface TaskRowProps {
  task: Task;
  onOpen?: (task: Task) => void;
  right?: React.ReactNode;
  /** временное визуальное состояние отметки (до автоскрытия) */
  checked?: boolean;
  /** своя обработка отметки вместо мгновенного переключения */
  onToggle?: () => void;
  /** показывать день недели и дату в мета-строке */
  showDate?: boolean;
  /** название сферы цветом сферы */
  sphereColor?: boolean;
  /** длительность в мета-строке, а не справа (тесные строки) */
  durationInMeta?: boolean;
  /**
   * «Вт 10:00» перед названием (списки сфер и разделов); без него у дела со временем
   * перед названием только время — «Сегодня», экран дня, «История», блок намаза
   */
  showPrefix?: boolean;
  /** день списка: у повторяющегося дела отметка относится к этому вхождению (по умолчанию сегодня) */
  day?: string;
  /** без подписи намаза — строка и так в блоке своего намаза */
  hidePrayer?: boolean;
  /**
   * prayer — внутри зелёного (красного) блока намаза: белый текст в цвет блока, отметка-квадрат
   * как у прежних пунктов: время (если есть) и название, справа ↻; логика та же
   */
  variant?: 'default' | 'prayer';
}

export function TaskRow({
  task,
  onOpen,
  right,
  checked,
  onToggle,
  showDate = true,
  sphereColor = false,
  durationInMeta = false,
  showPrefix = false,
  day,
  hidePrayer = false,
  variant = 'default'
}: TaskRowProps) {
  const prayer = variant === 'prayer';
  const { toggleTask, setSkipped } = useApp();
  const { todayISO } = useLive();
  const done = checked ?? isDoneOn(task, day ?? todayISO);
  const skipped = !done && isSkippedOn(task, day ?? todayISO);
  const inactive = task.status === 'cancelled';
  const note = task.description?.split('\n').find((line) => line.trim())?.trim();
  /** перед названием: в сферах — день и время, в остальных списках — только время, если оно есть */
  const prefix = showPrefix && !prayer ? formatTimePrefix(task, todayISO) : task.time ?? null;
  const { getSphere } = useSpheres();
  const ownSphere = getSphere(task.sphere);
  const meta = formatRowMeta(task, { showDate, withSphere: !sphereColor,
    withDuration: durationInMeta,
    sphereName: ownSphere.name,
    prayerName: task.prayerId && !hidePrayer ? prayerName(task.prayerId) : undefined
  });
  const sphere = sphereColor ? ownSphere : null;

  const toggleButton =
  <button
    type="button"
    onClick={() => onToggle ? onToggle() : skipped ? setSkipped(task.id, false, day ?? todayISO) : toggleTask(task.id, day ?? todayISO)}
    aria-pressed={done}
    aria-label={skipped ? `Вернуть дело: ${task.title}` : done ? `Отменить выполнение: ${task.title}` : `Выполнить: ${task.title}`}
    className={
    prayer ?
    // как прежние пункты блока: квадрат 17px в области нажатия 44px
    '-ml-2.5 flex h-11 w-11 shrink-0 items-center justify-center' :
    `flex h-[23px] w-[23px] shrink-0 items-center justify-center self-start rounded-full border transition-colors duration-150 ease-out ${
    done ? 'border-primary bg-primary' : 'border-[#CBD2C9] bg-transparent hover:border-primary'}`
    }>
    
      {prayer ?
    <span
      className={`flex h-[17px] w-[17px] items-center justify-center rounded-[5px] border transition-colors duration-150 ease-out ${
      done ? 'border-white bg-white' : 'border-white/60'}`
      }
      aria-hidden="true">
      
          {done ? <CheckIcon className="h-3 w-3 text-primary" strokeWidth={2.8} /> :
      skipped ? <XIcon className="h-3 w-3 text-white/80" strokeWidth={2.8} /> : null}
        </span> :
    done ?
    <CheckIcon className="h-3.5 w-3.5 text-white" strokeWidth={2.6} /> :
    skipped ?
    <XIcon className="h-3.5 w-3.5 text-muted" strokeWidth={2.4} /> :
    null}
    </button>;


  if (prayer) {
    return (
      <div className="flex min-h-[44px] min-w-0 items-center gap-1">
        {toggleButton}
        <button
          type="button"
          onClick={() => onOpen?.(task)}
          disabled={!onOpen}
          className="min-w-0 flex-1 py-2 text-left">
          
          <span className={`block truncate text-[14px] leading-snug ${done || inactive ? 'text-white/60 line-through' : skipped ? 'text-white/60' : 'text-white/95'}`}>
            {prefix ? <span className="tabular-nums text-white/70">{prefix} </span> : null}
            {task.title}
          </span>
          {note ? <span className="mt-0.5 block truncate text-[12px] text-white/70">{note}</span> : null}
        </button>
        {isRepeating(task) ?
        <span className="shrink-0 text-[11px] leading-none text-white/70" role="img" aria-label="Повторяется">
            ↻
          </span> :
        null}
        {right}
      </div>);

  }

  return (
    <div className="flex min-w-0 items-center gap-3 py-3">
      {toggleButton}

      <button
        type="button"
        onClick={() => onOpen?.(task)}
        disabled={!onOpen}
        className="min-w-0 flex-1 text-left">
        
        <p
          className={`truncate text-[15px] leading-snug ${
          done || inactive ? 'text-muted line-through' : skipped ? 'text-muted' : 'text-ink'}`
          }>
          
          {/* [день и время] [иконка сферы] [название] в одном текстовом элементе — обрезаются троеточием вместе */}
          {prefix ? <span className="tabular-nums">{prefix} </span> : null}
          <SphereIcon
            id={ownSphere.id}
            color={ownSphere.color}
            className="mr-1 inline-block h-[14px] w-[14px] align-[-2px]" />
          {task.title}
        </p>
        {note ? <p className="mt-0.5 truncate text-[12.5px] text-muted">{note}</p> : null}
        <p className="mt-0.5 truncate text-[12.5px] text-muted">
          {meta}
          {sphere ?
          <span style={{ color: sphere.color }}>
              {meta ? ' · ' : ''}
              {sphere.name}
            </span> :
          null}
          {skipped ? `${meta || sphere ? ' · ' : ''}не выполнено` : null}
        </p>
      </button>

      {task.urgent ?
      <span className="shrink-0 text-[16px] font-bold leading-none text-[#D93B30]" role="img" aria-label="Срочное">
          !
        </span> :
      null}
      {task.duration && !durationInMeta ?
      <span className="shrink-0 text-[11.5px] tabular-nums text-muted">{task.duration} мин</span> :
      null}
      {right}
    </div>);

}