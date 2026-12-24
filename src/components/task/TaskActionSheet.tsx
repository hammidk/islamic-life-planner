import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClockIcon,
  CheckCircle2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CornerDownRightIcon,
  CornerUpLeftIcon,
  FolderInputIcon,
  MoonStarIcon,
  PinIcon,
  SunIcon,
  Maximize2Icon,
  Trash2Icon } from
'lucide-react';
import { BottomSheet } from '../BottomSheet';
import { SheetOption } from './SheetOption';
import { TodayPicker } from './TodayPicker';
import { ParentPicker } from './ParentPicker';
import { SphereIcon } from '../SphereIcon';
import { useApp } from '../../contexts/AppContext';
import { useLive } from '../../contexts/LiveDataContext';
import { PRAYER_IDS, prayerName } from '../../data/appData';
import type { PrayerId } from '../../data/appData';
import { useTaskDelete } from '../../hooks/useTaskDelete';
import { useTaskTree } from '../../hooks/useTaskTree';
import { useSpheres } from '../../hooks/useSpheres';
import { isDoneOn, isSkippedOn } from '../../utils/occurrence';
import { sphereSections } from '../../utils/sectionPlacement';
import { canPin, todaySectionOf, togglePin } from '../../utils/todayPlace';
import { formatTaskDate, quickDates } from '../../utils/taskOptions';
import type { Task } from '../../types';

type View = 'main' | 'date' | 'move' | 'today' | 'parent' | 'prayer';

interface TaskActionSheetProps {
  task: Task | null;
  onClose: () => void;
  /** день списка: отметка относится к нему (по умолчанию сегодня) */
  day?: string;
}

const titles: Record<Exclude<View, 'main'>, string> = {
  date: 'Дата завершения',
  move: 'Переместить в список',
  today: 'Добавить на «Сегодня»',
  parent: 'Сделать подзадачей',
  prayer: 'Привязка к намазу'
};

function ActionRow({
  icon,
  label,
  hint,
  onClick,
  chevron = false






}: {icon: React.ReactNode;label: string;hint?: string;onClick: () => void;chevron?: boolean;}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors duration-150 ease-out hover:bg-canvas">
      
      <span className="shrink-0 text-ink-soft">{icon}</span>
      <span className="flex-1 text-[15px] text-ink">{label}</span>
      {hint ? <span className="shrink-0 text-[13px] text-muted">{hint}</span> : null}
      {chevron ?
      <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.8} aria-hidden="true" /> :
      null}
    </button>);

}

export function TaskActionSheet({ task, onClose, day }: TaskActionSheetProps) {
  const navigate = useNavigate();
  const { tasks, sections, updateTask, toggleTask, setSkipped } = useApp();
  const remove = useTaskDelete();
  const { outdentTask, moveTaskUnder } = useTaskTree();
  const [view, setView] = useState<View>('main');
  const { spheres, getSphere } = useSpheres();
  const { todayISO } = useLive();
  const listDay = day ?? todayISO;

  useEffect(() => {
    if (task) setView('main');
  }, [task?.id]);

  /** актуальная версия — дата обновляется прямо в листе */
  const live = task ? tasks.find((t) => t.id === task.id) ?? task : null;
  const iconClass = 'h-[18px] w-[18px]';

  const back =
  <button
    type="button"
    onClick={() => setView('main')}
    className="mb-1 flex items-center gap-1 px-0 py-1 text-[13.5px] font-medium text-primary">
    
      <ChevronLeftIcon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
      Назад
    </button>;


  const renderMain = (t: Task) => {
    const sphere = getSphere(t.sphere);
    return (
      <>
        <div className="grid grid-cols-2 gap-2">
          {[
          {
            label: 'Подробно',
            icon: <Maximize2Icon className={iconClass} strokeWidth={1.8} />,
            danger: false,
            onClick: () => {
              onClose();
              navigate(`/task/${t.id}`);
            }
          },
          {
            label: 'Удалить',
            icon: <Trash2Icon className={iconClass} strokeWidth={1.8} />,
            danger: true,
            onClick: () => {
              onClose();
              void remove(t);
            }
          }].
          map((a) =>
          <button
            key={a.label}
            type="button"
            onClick={a.onClick}
            className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-[12.5px] transition-colors duration-150 ease-out ${
            a.danger ?
            'border-[#EBCFC7] text-[#A44A3F] hover:bg-[#FBF1ED]' :
            'border-line text-ink-soft hover:bg-canvas'}`
            }>
            
              {a.icon}
              <span className="max-w-full truncate">{a.label}</span>
            </button>
          )}
        </div>

        <div className="-mx-3 mt-3">
          <ActionRow
            icon={<CheckCircle2Icon className={iconClass} strokeWidth={1.8} />}
            label={isDoneOn(t, listDay) || isSkippedOn(t, listDay) ? 'Вернуть в работу' : 'Отметить как завершённое'}
            onClick={() => {
              if (isSkippedOn(t, listDay)) setSkipped(t.id, false, listDay);else
              toggleTask(t.id, listDay);
              onClose();
            }} />
          
          <ActionRow
            icon={<CalendarClockIcon className={iconClass} strokeWidth={1.8} />}
            label="По дате завершения"
            hint={formatTaskDate(t.date)}
            chevron
            onClick={() => setView('date')} />
          
          <div className="mx-3 my-1.5 h-px bg-line" role="separator" />
          <ActionRow
            icon={<FolderInputIcon className={iconClass} strokeWidth={1.8} />}
            label="Переместить в список"
            hint={sphere?.name}
            chevron
            onClick={() => setView('move')} />

          {t.prayerId ? null :
          <ActionRow
            icon={<SunIcon className={iconClass} strokeWidth={1.8} />}
            label="Добавить на «Сегодня»"
            hint={todaySectionOf(t, sections)?.title}
            chevron
            onClick={() => setView('today')} />
          }

          {canPin(t, sections) ?
          <ActionRow
            icon={<PinIcon className={iconClass} strokeWidth={1.8} fill={t.todayBlock ? 'currentColor' : 'none'} />}
            label={t.todayBlock ? 'Не показывать на «Сегодня»' : 'Показывать на «Сегодня»'}
            onClick={() => {
              updateTask(t.id, togglePin(t));
              onClose();
            }} /> :
          null}
          
 <ActionRow
            icon={<MoonStarIcon className={iconClass} strokeWidth={1.8} />}
            label="Привязка к намазу…"
            hint={t.prayerId ? prayerName(t.prayerId) : 'Нет'}
            chevron
            onClick={() => setView('prayer')} />
          
          <ActionRow
            icon={<CornerDownRightIcon className={iconClass} strokeWidth={1.8} />}
            label="Сделать подзадачей…"
            chevron
            onClick={() => setView('parent')} />
          
          {t.parentId && tasks.some((p) => p.id === t.parentId) ?
          <ActionRow
            icon={<CornerUpLeftIcon className={iconClass} strokeWidth={1.8} />}
            label="Сделать обычным делом"
            onClick={() => {
              outdentTask(t.id);
              onClose();
            }} /> :
          null}
          
        </div>
      </>);

  };

  /** привязка к блоку намаза; подзадачи переезжают вместе с задачей (updateTask) */
  const bindPrayer = (t: Task, prayerId: PrayerId | undefined) => {
    // задача блока показывается по дате — без даты она начинается сегодня
    updateTask(t.id, prayerId ? { prayerId, date: t.date ?? todayISO } : { prayerId: undefined });
    onClose();
  };

  const renderPrayer = (t: Task) =>
  <>
      {back}
      <div className="-mx-3">
        <SheetOption label="Без привязки" selected={!t.prayerId} onClick={() => bindPrayer(t, undefined)} />
        {PRAYER_IDS.map((p) =>
      <SheetOption key={p} label={prayerName(p)} selected={t.prayerId === p} onClick={() => bindPrayer(t, p)} />
      )}
      </div>
    </>;


  const renderDate = (t: Task) =>
  <>
      {back}
      <div className="-mx-3">
        {quickDates().map((o) =>
      <SheetOption
        key={o.id}
        label={o.label}
        hint={o.hint}
        selected={t.date === o.date}
        onClick={() => {
          updateTask(t.id, { date: o.date });
          setView('main');
        }} />

      )}
        <SheetOption
        label="Без даты"
        selected={!t.date}
        onClick={() => {
          updateTask(t.id, { date: undefined });
          setView('main');
        }} />
      
      </div>
      <input
      type="date"
      value={t.date ?? ''}
      onChange={(e) => e.target.value && updateTask(t.id, { date: e.target.value })}
      aria-label="Своя дата"
      className="mt-2 w-full rounded-xl border border-line bg-canvas px-3 py-3 text-[16px] text-ink focus:border-primary/50 focus:outline-none" />
    
    </>;


  const renderMove = (t: Task) =>
  <>
      {back}
      <div className="-mx-3">
        {spheres.map((s) => {
        // у «Прочее» своих разделов нет, но разделы удалённых сфер переезжают в него
        const own = sphereSections(sections, s.id);
        const move = (sectionId?: string) => {
          updateTask(t.id, { sphere: s.id, sectionId, parentId: undefined });
          onClose();
        };
        return (
          <div key={s.id}>
              <SheetOption
              label={s.name}
              icon={<SphereIcon id={s.id} color={s.color} />}
              selected={t.sphere === s.id && !own.some((sec) => sec.id === t.sectionId)}
              onClick={() => move()} />
            
              {own.map((sec) =>
            <div key={sec.id} className="pl-7">
                  <SheetOption
                label={sec.title}
                selected={t.sectionId === sec.id}
                onClick={() => move(sec.id)} />
              
                </div>
            )}
            </div>);

      })}
      </div>
    </>;


  const renderParent = (t: Task) =>
  <>
      {back}
      <ParentPicker
      task={t}
      onPick={(p) => {
        if (moveTaskUnder(t.id, p.id)) onClose();
      }} />
    
    </>;


  return (
    <BottomSheet
      open={Boolean(task)}
      title={live ? view === 'main' ? live.title : titles[view] : ''}
      onClose={onClose}>
      
      {live ?
      view === 'main' ?
      renderMain(live) :
      view === 'date' ?
      renderDate(live) :
      view === 'move' ?
      renderMove(live) :
      view === 'today' ?
      <>{back}<TodayPicker task={live} onDone={onClose} /></> :
      view === 'prayer' ?
      renderPrayer(live) :
      renderParent(live) :
      null}
    </BottomSheet>);

}