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
import { formatDuration, fromMinutes, getPrayerState } from '../utils/prayer';
import { placeSectionIn, sectionItemId, sectionTasksOn, spotBelow, todaySections } from '../utils/sectionPlacement';
import type { LayerWindow } from '../utils/sectionPlacement';
import { TodaySection } from '../components/today/TodaySection';
import { NewSection } from '../components/sphere/NewSection';
import { TodaySphereList } from '../components/today/TodaySphereList';
import { BlockDragLayer } from '../components/today/BlockDragLayer';
import type { DayDrop } from '../components/today/BlockDragLayer';
import { useTaskTree } from '../hooks/useTaskTree';
import { planItemId } from '../utils/blockPlacement';
import type { MovableBlock } from '../utils/blockPlacement';
import { applyManualOrder, moveInOrder, moveRange, placementFor, shiftInOrder, unitOrder } from '../utils/manualOrder';
import { orderWithAnchors, prayerAnchor } from '../utils/planAnchors';
import { patchWithChildren } from '../utils/taskFamily';
import { beyondSections, byTime, shownSections, todayLayers } from '../utils/todayLayers';
import { blockTasksOn, pinTo, pinnedTo, putOnToday } from '../utils/todayPlace';
import { compareOrder } from '../utils/taskOptions';
import { isDayClear, openForDay } from '../utils/dayClear';
import { dayHistory } from '../utils/dayHistory';
import { sortHistory } from '../utils/historyOrder';
import type { HistoryItem } from '../utils/dayHistory';
import { occursOn } from '../utils/occurrence';
import type { Task } from '../types';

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
 * «История · N» внизу «Сегодня»: намазы со своими привычками, дела и целиком выполненные разделы. Свёрнута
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
  const list = (tasks: Task[], hidePrayer = false) =>
  <DayTaskList tasks={tasks} hidePrayer={hidePrayer} divider="divide-line" surface="bg-canvas" showDate={false} day={day} noInsert />;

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
        <div key={item.id} role="group" aria-label={`Намаз «${item.name}»`}>
                {item.done ?
          <HistoryDoneRow label={item.name} time={item.timeLabel} onUndo={() => onUndoPrayer(item.id)} /> :
          // намаз не отмечен — только заголовок, чтобы было видно, чьи это привычки
          <p className="truncate py-3 text-[15px] text-muted">
                    {item.timeLabel ? <span className="tabular-nums">{item.timeLabel} </span> : null}
                    {item.name}
                  </p>}
                {item.tasks.length > 0 ? <div className="pl-[35px]">{list(item.tasks, true)}</div> : null}
              </div> :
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
    setBlockPlacement,
    updateTask,
    reorderTasks
  } = useApp();
  const { moveTaskUnder } = useTaskTree();
  const dayEnd = Boolean(dayEndDone[date]);
  const { openQuickAdd, openInline, mode, inlineSlot } = useQuickAdd();
  // «+» на «Сегодня» создаёт дело без даты (сфера «Прочее») карточкой вверху
  useInlineCreateHost({ dayList: true });
  const { minutes, todayLabel, prayers, sunrise, tahajjud, status } = useLive();
  const todayEntry = journal.find((e) => e.date === date);
  const { next, until } = getPrayerState(minutes);

  /** расписание со всеми слоями, кроме ручного порядка; считается заново и для дел после переноса */
  const live = { prayers, sunrise, tahajjud, now: minutes, prayersDone, rizqSlot: sphereSlots.rizq };
  const base = todayLayers(tasks, sections, date, live);
  /** ручной порядок — только за сегодня; завтра всё снова встаёт само */
  const manual = blockPlacement[date];
  const layers = base ? applyManualOrder(base, manual) : [];
  const shown = shownSections(tasks, sections, date);
  /** дела разделов живут только в своём разделе */
  const sectionIds = new Set(todaySections(sections).map((s) => s.id));

  /** сохраняет порядок order; дела и разделы — уже после переноса */
  const saveOrder = (order: string[], moved: string[], nextTasks = tasks, nextSections = sections) => {
    const next = todayLayers(nextTasks, nextSections, date, live);
    if (next) setBlockPlacement(date, placementFor(next, order, [...Object.keys(manual ?? {}), ...moved]));
  };

  const drop = (id: string, target: DayDrop) => {
    const order = unitOrder(layers);
    const taskId = id.startsWith('task:') ? id.slice(5) : null;
    const task = tasks.find((t) => t.id === taskId);
    if (target.kind === 'nest') {
      if (task) moveTaskUnder(task.id, target.parentId);
      return;
    }
    if (target.kind === 'reorder') {
      reorderTasks(target.ids);
      return;
    }
    if (target.kind === 'pin') {
      if (!task) return;
      const patch = pinTo(target.block.slice(5) as MovableBlock);
      updateTask(task.id, patch);
      saveOrder(order.filter((x) => x !== id), [], patchWithChildren(tasks, task.id, patch, date));
      return;
    }
    const next = moveInOrder(order, id, target.above);
    if (task) {
      // из блока — открепляется и стоит там, где отпустили
      const patch = pinnedTo(task, sections) ? putOnToday(task, date) : null;
      if (patch) updateTask(task.id, patch);
      saveOrder(next, [id], patch ? patchWithChildren(tasks, task.id, patch, date) : tasks);
      return;
    }
    if (id.startsWith('section:')) {
      moveSection(id, next);
      return;
    }
    saveOrder(next, [id]);
  };

  const resetPlace = (id: string) => {
    const rest = { ...manual };
    delete rest[id];
    setBlockPlacement(date, rest);
  };

  /** раздел стоит на своём месте каждый день: опора — ближайший выше элемент, не сдвинутый сегодня рукой */
  const moveSection = (id: string, order: string[]) => {
    const above = order.slice(0, order.indexOf(id)).filter((x) => !manual?.[x]);
    const sectionId = id.slice('section:'.length);
    const spot = spotBelow(above, shown, tasks);
    placeSection(sectionId, spot);
    saveOrder(order, [], tasks, placeSectionIn(sections, sectionId, spot));
  };

  const openToday = openForDay(beyondSections(tasks, sections), date).sort((a, b) =>
  a.time && b.time ? byTime(a, b) : a.time ? -1 : b.time ? 1 : compareOrder(a, b));

  const prayersReady = (status === 'ready' || status === 'stale') && base !== null;
  /** всё выполнено: на экране остаются только заголовок, карточка «+» и раскрытая «История» */
  const clear =
  prayersReady &&
  isDayClear({
    prayersDone: layers.map((w) => w.prayerDone),
    dayEndDone: dayEnd,
    openTasks: openForDay(tasks, date, sectionIds).length
  });
  /** «История»: выполненные намазы (их блоки скрыты из расписания), дела и целые разделы — в порядке расписания */
  const history = sortHistory(
    dayHistory({ tasks, sections, day: date, prayers: layers, dayEnd }),
    layers,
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
          free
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
        const id = sectionItemId(section.id);
        const up = shiftInOrder(layers, id, 'up');
        const down = shiftInOrder(layers, id, 'down');
        out.push(
          <TodaySection
            key={`section-${section.id}`}
            section={section}
            tasks={sectionTasksOn(tasks, section.id, date).sort(compareOrder)}
            day={date}
            onUp={up ? () => moveSection(id, up) : undefined}
            onDown={down ? () => moveSection(id, down) : undefined} />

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
        const id = planItemId(windowId, item);
        const up = item.slot ? undefined : shiftInOrder(layers, id, 'up');
        const down = item.slot ? undefined : shiftInOrder(layers, id, 'down');
        out.push(
          <TodaySphereList
            key={`list-${sphere}`}
            sphereId={sphere}
            tasks={blockTasksOn(tasks, sections, sphere, date)}
            slot={item.slot}
            movable
            onUp={up ? () => saveOrder(up, [id]) : undefined}
            onDown={down ? () => saveOrder(down, [id]) : undefined}
            onReset={manual?.[id] ? () => resetPlace(id) : undefined} />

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
          <BlockDragLayer onDrop={() => {}} rangeOf={() => ({ from: 0, to: 0 })} sections={sections} tasks={tasks}>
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
      !prayersReady ?
      <div className="divide-y divide-line" aria-busy="true">
          {prayers.map((p) =>
        <p key={p.id} className="px-1 py-3 text-[13.5px] text-muted">
              {p.name} · {p.time}
            </p>
        )}
        </div> :

      <BlockDragLayer onDrop={drop} rangeOf={(id) => moveRange(layers, id)} sections={sections} tasks={tasks}>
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
