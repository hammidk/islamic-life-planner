import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckIcon, ChevronDownIcon, PlusIcon } from 'lucide-react';
import { Shell, SubHeader } from '../components/Shell';
import { DayTaskList } from '../components/DayTaskList';
import { PrayerRow } from '../components/PrayerRow';
import { PrayerTimesError } from '../components/PrayerTimesError';
import { useApp } from '../contexts/AppContext';
import { useLive } from '../contexts/LiveDataContext';
import { useInlineCreateHost, useQuickAdd } from '../contexts/QuickAddContext';
import { InlineCreate } from '../components/task/InlineCreate';
import { formatDateLabel } from '../utils/calendar';
import { formatDuration, fromMinutes, getPrayerState, taskAxisMinutes } from '../utils/prayer';
import { buildTodayPlan } from '../utils/todayPlan';
import { applySectionPlacement, sectionTasksOn, shiftSection, spotBelow, todaySections } from '../utils/sectionPlacement';
import type { LayerWindow } from '../utils/sectionPlacement';
import { TodaySection } from '../components/today/TodaySection';
import { NewSection } from '../components/sphere/NewSection';
import { TodaySphereList } from '../components/today/TodaySphereList';
import { BlockDragLayer } from '../components/today/BlockDragLayer';
import { applyPlacement, flattenPlan, planItemId, shiftPlacement } from '../utils/blockPlacement';
import { anchoredTasks, applyAnchors, orderWithAnchors, prayerAnchor } from '../utils/planAnchors';
import { applyLoose } from '../utils/looseTasks';
import { compareOrder } from '../utils/taskOptions';
import { isDayClear, openForDay } from '../utils/dayClear';
import { closedSections, dayHistory } from '../utils/dayHistory';
import { sortHistory } from '../utils/historyOrder';
import type { HistoryItem } from '../utils/dayHistory';
import { isOpenOn, isPending, isRepeating, isSkippedOn, occursOn } from '../utils/occurrence';
import type { Task } from '../types';

const byTime = (a: Task, b: Task) =>
taskAxisMinutes(a.time as string) - taskAxisMinutes(b.time as string) || compareOrder(a, b);

/** место поля создания сразу под намазом */
const belowSlot = (windowId: string) => `below:${windowId}`;

/**
 * /today — «Сегодня» с намазами и окнами (только с карточки «Сегодня» на Главной);
 * /day/:date — простой список дел дня из календаря, в том числе для сегодняшней даты.
 */
export function DayTasks() {
  const { todayISO } = useLive();
  const { date: param } = useParams();

  return param ? <OtherDayView date={param} /> : <TodayView date={todayISO} />;
}

function OtherDayView({ date }: {date: string;}) {
  const { tasks } = useApp();
  const { openQuickAdd } = useQuickAdd();
  useInlineCreateHost({ date, dayList: true });

  const dayTasks = tasks.filter((t) => occursOn(t, date));
  const timed = dayTasks.filter((t) => t.time).sort(byTime);
  const untimed = dayTasks.filter((t) => !t.time).sort(compareOrder);
  const ordered = orderWithAnchors(timed, untimed);

  return (
    <Shell nav>
      <SubHeader title={formatDateLabel(date)} subtitle={`${dayTasks.length} дел`} />
      <InlineCreate />
      {ordered.length > 0 ?
      <DayTaskList tasks={ordered} divider="divide-line" surface="bg-canvas" showDate={false} day={date} byTime /> :

      <EmptyDay onAdd={() => openQuickAdd({ date })} />
      }
    </Shell>);

}

function EmptyDay({ onAdd }: {onAdd: () => void;}) {
  return (
    <div className="px-1 py-2">
      <p className="text-[14px] text-muted">На этот день дел пока нет.</p>
      <button
        type="button"
        onClick={onAdd}
        className="mt-3 flex items-center gap-1.5 text-[14px] font-medium text-primary">
        
        <PlusIcon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        Добавить дело
      </button>
    </div>);

}

/**
 * Строка «Истории» не для дела (намаз, «Завершение дня») — в том же виде, что выполненное дело:
 * отмеченный кружок, зачёркнутый текст. Тап по кружку снимает отметку.
 */
function HistoryDoneRow({ label, time, onUndo }: {label: string;time?: string;onUndo: () => void;}) {
  return (
    <div className="flex min-w-0 items-center gap-3 py-3">
      <button
        type="button"
        onClick={onUndo}
        aria-pressed={true}
        aria-label={`Отменить выполнение: ${label}`}
        // область нажатия 44px при кружке 23px
        className="-m-[10.5px] flex shrink-0 items-center justify-center p-[10.5px]">
        
        <span className="flex h-[23px] w-[23px] items-center justify-center rounded-full border border-primary bg-primary">
          <CheckIcon className="h-3.5 w-3.5 text-white" strokeWidth={2.6} aria-hidden="true" />
        </span>
      </button>
      <p className="min-w-0 flex-1 truncate text-[15px] leading-snug text-muted line-through">
        {time ? <span className="tabular-nums">{time} </span> : null}
        {label}
      </p>
    </div>);

}

/** подряд идущие дела «Истории» — один список, остальное — по одному */
function groupHistory(items: HistoryItem[]): (Exclude<HistoryItem, {kind: 'task';}> | {kind: 'tasks';tasks: Task[];})[] {
  const out: ReturnType<typeof groupHistory> = [];
  items.forEach((item) => {
    if (item.kind !== 'task') {
      out.push(item);
      return;
    }
    const last = out[out.length - 1];
    const own = [item.task, ...item.children];
    if (last?.kind === 'tasks') last.tasks.push(...own);else
    out.push({ kind: 'tasks', tasks: own });
  });
  return out;
}

/**
 * «История · N» внизу «Сегодня»: намазы, дела и целиком выполненные разделы. Свёрнута
 * по умолчанию; снятие отметки возвращает намаз, дело или раздел на своё место.
 */
function HistoryBlock({
  items,
  day,
  onUndoPrayer,
  onUndoDayEnd,
  forceOpen = false






}: {items: HistoryItem[];day: string;onUndoPrayer: (id: string) => void;onUndoDayEnd: () => void;forceOpen?: boolean;}) {
  const [open, setOpen] = React.useState(forceOpen);
  // день закрыт — «История» раскрывается сама: видно, что всё сделано
  React.useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  const list = (tasks: Task[]) =>
  <DayTaskList tasks={tasks} divider="divide-line" surface="bg-canvas" showDate={false} day={day} noInsert />;

  return (
    <section className="mt-6">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-1 px-1 py-1 text-[12px] font-medium uppercase tracking-[0.08em] text-muted">
        
        История · <span className="tabular-nums">{items.length}</span>
        <ChevronDownIcon
          className={`h-3.5 w-3.5 transition-transform duration-200 ease-out ${open ? '' : '-rotate-90'}`}
          strokeWidth={2}
          aria-hidden="true" />
        
      </button>
      {open ?
      <div className="divide-y divide-line opacity-70">
          {groupHistory(items).map((item) =>
        item.kind === 'prayer' ?
        <HistoryDoneRow key={item.id} label={item.name} time={item.timeLabel} onUndo={() => onUndoPrayer(item.id)} /> :
        item.kind === 'dayEnd' ?
        <HistoryDoneRow key="dayEnd" label="Завершение дня" onUndo={onUndoDayEnd} /> :
        item.kind === 'section' ?
        <div key={`section-${item.section.id}`} role="group" aria-label={`Раздел «${item.section.title}»`}>
                <p className="truncate pt-3 text-[15px] font-semibold text-muted">{item.section.title}</p>
                <div className="pl-[22px]">{list(item.tasks)}</div>
              </div> :

        <div key={`tasks-${item.tasks[0].id}`}>{list(item.tasks)}</div>
        )}
        </div> :
      null}
    </section>);

}

/**
 * «Завершение дня» — строка как задача: кружок (область 44px) выполняет и отправляет в «Историю»,
 * остальная строка открывает запись дня. Выполнено — dayEndDone за этот день.
 */
function DayEndRow({ entryId, onDone }: {entryId?: string;onDone: () => void;}) {
  const navigate = useNavigate();
  return (
    <div className="flex w-full items-center gap-3 py-3">
      <button
        type="button"
        onClick={onDone}
        aria-pressed={false}
        aria-label="Выполнить: Завершение дня"
        className="-m-[10.5px] flex shrink-0 items-center justify-center self-start p-[10.5px]">
        
        <span className="h-[23px] w-[23px] rounded-full border border-[#CBD2C9] transition-colors duration-150 ease-out hover:border-primary" />
      </button>
      <button
        type="button"
        onClick={() => navigate(entryId ? `/journal/entry/${entryId}` : '/journal')}
        className="min-w-0 flex-1 text-left">
        
        <span className="block truncate text-[15px] leading-snug text-ink">Завершение дня</span>
        <span className="mt-0.5 block truncate text-[12.5px] text-muted">
          Благодарность, важное и что улучшить
        </span>
      </button>
    </div>);

}

function TodayView({ date }: {date: string;}) {
  const {
    tasks,
    journal,
    prayersDone,
    togglePrayer,
    dayEndDone,
    toggleDayEnd,
    sections,
    addSection,
    placeSection,
    sphereSlots,
    blockPlacement,
    setBlockPlacement
  } = useApp();
  const dayEnd = Boolean(dayEndDone[date]);
  const { openQuickAdd, openInline, mode, inlineSlot } = useQuickAdd();
  // «+» на «Сегодня» создаёт дело без даты (сфера «Прочее») карточкой вверху
  useInlineCreateHost({ dayList: true });
  const { minutes, todayLabel, prayers, sunrise, tahajjud, status } = useLive();
  const todayEntry = journal.find((e) => e.date === date);
  const { next, until } = getPrayerState(minutes);

  /**
   * вхождения дня: повторяющиеся дела — по правилу повтора. Задачи намазов (prayerId) живут
   * только в блоке своего намаза: не строки окон и не занимают время в «Свободно»
   */
  const dayTasks = tasks.filter((t) => !t.prayerId && occursOn(t, date));
  // пропущенное («Не выполнено») время не занимает
  const timed = dayTasks.filter((t) => t.time && !isSkippedOn(t, date));
  /** дела разделов «Сегодня» живут только в своём разделе (дело со временем занимает время, как и раньше) */
  const sectionIds = new Set(todaySections(sections).map((s) => s.id));
  const outside = tasks.filter((t) => !t.todaySectionId || !sectionIds.has(t.todaySectionId));
  /** разделы, где на сегодня всё выполнено, уходят в «Историю»; остальные стоят в расписании */
  const finished = new Set(closedSections(tasks, sections, date).map((s) => s.id));
  const shown = sections.filter((s) => !finished.has(s.id));

  const rawPlan = buildTodayPlan({
    prayers,
    sunrise,
    tahajjud,
    now: minutes,
    // при одинаковом времени — ручной порядок
    timedTasks: timed.filter((t) => outside.includes(t) && isOpenOn(t, date)).sort(byTime),
    busyTasks: timed,
    prayersDone,
    rizqSlot: sphereSlots.rizq
  });
  /** положение «Удела»/«Прочего» — только за сегодня; завтра блоки снова встают сами */
  const todayPlacement = blockPlacement[date];
  /** дела без времени под намазом или делом — слой поверх расписания, затем перенесённые блоки */
  /** дела других сфер на сегодня без времени и опоры — ниже дел со временем текущего окна */
  const loose = outside.
  filter((t) => t.sphere !== 'rizq' && t.sphere !== 'other' && !t.prayerId && !t.time && !t.after && isOpenOn(t, date)).
  sort(compareOrder);
  const anchored = rawPlan ? applyAnchors(applyLoose(rawPlan, loose), outside, date) : null;
  const plan = anchored ? applyPlacement(anchored.plan, todayPlacement) : null;
  /** дела, чью опору не найти: «Удел» — у себя, остальные — в «Прочее» */
  const homeless = new Set(anchoredTasks(outside, date).filter((t) => t.sphere !== 'rizq').map((t) => t.id));

  const listTasks = (sphere: 'rizq' | 'other') =>
  outside.
  filter(
    (t) =>
    (t.sphere === sphere || sphere === 'other' && homeless.has(t.id)) &&
    !anchored?.placed.has(t.id) &&
    !t.prayerId &&
    !t.time && (
    isRepeating(t) ? isOpenOn(t, date) : isPending(t) && (!t.date || occursOn(t, date)))
  ).
  sort(compareOrder);

  const openToday = openForDay(outside, date).sort((a, b) =>
  a.time && b.time ? byTime(a, b) : a.time ? -1 : b.time ? 1 : compareOrder(a, b));

  const order = plan ? flattenPlan(plan) : [];
  const layers = plan ? applySectionPlacement(plan, shown, tasks) : [];
  const prayersReady = (status === 'ready' || status === 'stale') && plan !== null;
  /** всё выполнено: на экране остаются только заголовок, карточка «+» и раскрытая «История» */
  const clear =
  prayersReady &&
  isDayClear({
    prayersDone: (plan ?? []).map((w) => w.prayerDone),
    dayEndDone: dayEnd,
    openTasks: openForDay(tasks, date, sectionIds).length
  });
  /** «История»: выполненные намазы (их блоки скрыты из расписания), дела и целые разделы — в порядке расписания */
  const history = sortHistory(
    dayHistory({ tasks, sections, day: date, prayers: (plan ?? []).filter((w) => w.prayerDone), dayEnd }),
    plan ?? [],
    tasks,
    sections
  );

  /** подряд идущие дела — один список (перетаскивание, свайп, меню) */
  const renderItems = (planWindow: LayerWindow, prayer: React.ReactNode) => {
    const { id: windowId, items } = planWindow;
    const out: React.ReactNode[] = [];
    let run: Task[] = [];
    const flush = () => {
      if (run.length === 0) return;
      out.push(
        <DayTaskList
          key={`tasks-${run[0].id}`}
          tasks={run}
          divider="divide-line"
          surface="bg-canvas"
          showDate={false}
          sphereColor
          day={date}
          byTime
          hideDone />

      );
      run = [];
    };
    items.forEach((item) => {
      if (item.kind === 'task') {
        run.push(item.task);
        return;
      }
      flush();
      if (item.kind === 'section') {
        const { section } = item;
        const up = plan ? shiftSection(plan, shown, tasks, section.id, 'up') : undefined;
        const down = plan ? shiftSection(plan, shown, tasks, section.id, 'down') : undefined;
        out.push(
          <TodaySection
            key={`section-${section.id}`}
            section={section}
            tasks={sectionTasksOn(tasks, section.id, date).sort(compareOrder)}
            day={date}
            onUp={up ? () => placeSection(section.id, up) : undefined}
            onDown={down ? () => placeSection(section.id, down) : undefined} />

        );
      } else
      if (item.kind === 'prayer') {
        out.push(<div key="prayer" data-plan-id={planItemId(windowId, item)}>{prayer}</div>);
        // поле «под намазом»: белая строка между зелёным блоком и следующим элементом
        if (mode === 'inline' && inlineSlot === belowSlot(windowId)) {
          out.push(
            <div key="below" className="pt-3">
              <InlineCreate slot={inlineSlot} />
            </div>
          );
        }
      } else
      if (item.kind === 'dayEnd') {
        // выполненное «Завершение дня» уходит в «Историю»
        if (!dayEnd) {
          out.push(
            <div key="day-end" data-plan-id="dayEnd">
              <DayEndRow entryId={todayEntry?.id} onDone={() => toggleDayEnd(date)} />
            </div>
          );
        }
      } else
      if (item.kind === 'list') {
        const sphere = item.sphere;
        const up = shiftPlacement(order, sphere, 'up');
        const down = shiftPlacement(order, sphere, 'down');
        out.push(
          <TodaySphereList
            key={`list-${sphere}`}
            sphereId={sphere}
            tasks={listTasks(sphere)}
            slot={item.slot}
            movable
            onUp={up ? () => setBlockPlacement(date, sphere, up) : undefined}
            onDown={down ? () => setBlockPlacement(date, sphere, down) : undefined}
            onReset={todayPlacement?.[sphere] ? () => setBlockPlacement(date, sphere, null) : undefined} />

        );
      } else {
        out.push(
          <button
            key={`free-${windowId}-${item.start}`}
            data-plan-id={planItemId(windowId, item)}
            type="button"
            onClick={() => openQuickAdd({ date, time: fromMinutes(item.start) })}
            aria-label={`Создать дело на ${fromMinutes(item.start)}`}
            className="block w-full py-2 text-left text-[12.5px] text-[#B4443A]/85">
            
            Свободно ≈ {formatDuration(item.minutes)}
            <span className="tabular-nums"> · с {fromMinutes(item.start)}</span>
          </button>
        );
      }
    });
    flush();
    return out;
  };

  return (
    <Shell nav>
      <SubHeader title="Сегодня" subtitle={todayLabel} />

      {clear ? null :
      <p className="mb-3 px-1 text-[13px] text-muted">
        Сейчас <span className="font-medium text-ink-soft">{fromMinutes(minutes)}</span>
        {prayersReady ?
        <>
            {' '}· {next.name} через{' '}
            <span className="font-medium text-primary">{formatDuration(until)}</span>
            {status === 'stale' ?
          <span className="text-[11.5px] text-muted/80"> · приблизительно</span> :
          null}
          </> :
        null}
      </p>
      }

      <InlineCreate />

      {clear ? null : status === 'error' ?
      <div className="mt-3">
          <PrayerTimesError />
          {/* расписания нет, но разделы и дела дня остаются на экране */}
          <BlockDragLayer onDrop={() => {}} sections={sections} onDropSection={() => {}}>
            <div className="mt-4">
              {shown.filter((s) => s.today).map((s) =>
            <TodaySection key={s.id} section={s} tasks={sectionTasksOn(tasks, s.id, date).sort(compareOrder)} day={date} />
            )}
            </div>
          </BlockDragLayer>
          {openToday.length > 0 ?
        <div className="mt-4">
              <DayTaskList tasks={openToday} divider="divide-line" surface="bg-canvas" showDate={false} sphereColor day={date} byTime hideDone />
            </div> :
        null}
        </div> :
      !prayersReady || !plan ?
      <div className="divide-y divide-line" aria-busy="true">
          {prayers.map((p) =>
        <p key={p.id} className="px-1 py-3 text-[13.5px] text-muted">
              {p.name} · {p.time}
            </p>
        )}
        </div> :

      <BlockDragLayer
        onDrop={(sphere, spot) => setBlockPlacement(date, sphere, spot)}
        sections={sections}
        onDropSection={(id, above) => placeSection(id, spotBelow(above, shown, tasks))}>
          {layers.map((w) =>
        <div key={w.id}>
              {renderItems(
            w,
            <PrayerRow
              id={w.id}
              day={date}
              name={w.name}
              time={w.timeLabel}
              hint={w.id === 'fajr' && sunrise ? `восход ${sunrise}` : undefined}
              isCurrent={w.isActive}
              isLate={w.isLate}
              onTitle={() =>
              openInline({ date, dayList: true, anchor: prayerAnchor(w.id) }, belowSlot(w.id))
              } />

          )}
            </div>
        )}
        </BlockDragLayer>
      }

      {clear || !prayersReady ? null :
      <NewSection
        variant="dashed"
        label="Создать раздел"
        onCreate={(title) => {
          // новый раздел — наверху, до первого намаза
          addSection('other', title, { afterId: null });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }} />
      }

      {history.length > 0 ?
      <HistoryBlock
        items={history}
        day={date}
        onUndoPrayer={togglePrayer}
        onUndoDayEnd={() => toggleDayEnd(date)}
        forceOpen={clear} /> :

      null}
    </Shell>);

}
