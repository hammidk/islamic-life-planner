import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckIcon, ChevronRightIcon, XIcon } from 'lucide-react';
import { closedOn, dayHistory } from '../utils/dayHistory';
import { sortHistory } from '../utils/historyOrder';
import { buildTodayPlan } from '../utils/todayPlan';
import { countedDays, isDoneOn, isSkippedOn, occursOn } from '../utils/occurrence';
import { useLive } from '../contexts/LiveDataContext';
import { Shell, SubHeader } from '../components/Shell';
import { useApp } from '../contexts/AppContext';
import type { Task } from '../types';
import { formatDateLabel } from '../utils/calendar';

interface PastDay {
  date: string;
  done: number;
  total: number;
  prayers: number;
  journal: boolean;
}

/** «Выполнено 3 из 5 · намазов 4 · запись в дневнике» */
function summary(day: PastDay): string {
  const parts: string[] = [];
  if (day.total > 0) parts.push(`Выполнено ${day.done} из ${day.total}`);
  if (day.prayers > 0) parts.push(`намазов ${day.prayers}`);
  if (day.journal) parts.push('запись в дневнике');
  const text = parts.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Намаз или «Завершение дня» в списке выполненного сегодня */
function DoneLine({ title, time, done = true }: {title: string;time?: string; /** намаз не отмечен — только заголовок своих привычек */done?: boolean;}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      {done ? <CheckIcon className="h-4 w-4 shrink-0 text-primary" strokeWidth={2.4} aria-hidden="true" /> : <span className="w-4 shrink-0" />}
      <span className={`min-w-0 flex-1 truncate text-[15px] ${done ? 'text-ink' : 'text-muted'}`}>{title}</span>
      {time ? <span className="shrink-0 text-[12.5px] tabular-nums text-muted">{time}</span> : null}
    </div>);

}

export function History() {
  const navigate = useNavigate();
  const { tasks, sections, prayersDone, prayersByDate, dayEndDone, journal } = useApp();
  const { todayISO: APP_DATE, prayers, sunrise, tahajjud, minutes } = useLive();

  /** только окна намазов — по ним выполненное встаёт в порядке дня */
  const plan = buildTodayPlan({ prayers, sunrise, tahajjud, now: minutes, timedTasks: [], busyTasks: [], prayersDone }) ?? [];
  /** то же, что в «Истории» на «Сегодня»: дела разделов — под названием раздела, подзадачи — под делом */
  const today = sortHistory(
    dayHistory({
      tasks,
      sections,
      day: APP_DATE,
      prayers: plan,
      dayEnd: Boolean(dayEndDone[APP_DATE])
    }),
    plan,
    tasks,
    sections
  );

  const todayDone = closedOn(tasks, APP_DATE).filter((t) => isDoneOn(t, APP_DATE)).length;
  const todayTotal = tasks.filter((t) => occursOn(t, APP_DATE)).length;

  /** прошедшие дни собираются из реальных отметок: дела, намазы, дневник */
  const pastDays = useMemo(() => {
    const map = new Map<string, PastDay>();
    const day = (date: string): PastDay => {
      let entry = map.get(date);
      if (!entry) {
        entry = { date, done: 0, total: 0, prayers: 0, journal: false };
        map.set(date, entry);
      }
      return entry;
    };

    tasks.forEach((t) => {
      if (t.status === 'cancelled') return;
      countedDays(t).forEach((d) => {
        if (d.date >= APP_DATE) return;
        const entry = day(d.date);
        entry.total += 1;
        if (d.done) entry.done += 1;
      });
    });
    Object.entries(prayersByDate).forEach(([date, marks]) => {
      if (date >= APP_DATE) return;
      const count = Object.values(marks).filter(Boolean).length;
      if (count > 0) day(date).prayers += count;
    });
    journal.forEach((e) => {
      if (e.date && e.date < APP_DATE) day(e.date).journal = true;
    });

    return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [tasks, prayersByDate, journal, APP_DATE]);

  const taskLine = (t: Task, level: 0 | 1 | 2) =>
  <button
    key={t.id}
    type="button"
    onClick={() => navigate(`/task/${t.id}`)}
    className={`flex w-full items-center gap-3 py-3 pr-4 text-left transition-colors duration-150 ease-out hover:bg-canvas/60 ${['pl-4', 'pl-11', 'pl-[72px]'][level]}`}>

      {isSkippedOn(t, APP_DATE) ?
    <XIcon className="h-4 w-4 shrink-0 text-muted" strokeWidth={2.4} aria-hidden="true" /> :
    <CheckIcon className="h-4 w-4 shrink-0 text-primary" strokeWidth={2.4} aria-hidden="true" />}
      <span className={`min-w-0 flex-1 truncate text-[15px] ${isSkippedOn(t, APP_DATE) ? 'text-muted' : 'text-ink-soft'}`}>{t.title}</span>
      {isSkippedOn(t, APP_DATE) ? <span className="shrink-0 text-[12.5px] text-muted">не выполнено</span> : null}
      {t.completedAt ?
    <span className="shrink-0 text-[12.5px] tabular-nums text-muted">{t.completedAt}</span> :
    null}
    </button>;


  return (
    <Shell nav>
      <SubHeader title="История" subtitle="Как проходили прошедшие дни" />

      {today.length > 0 ?
      <section aria-labelledby="done-today" className="mb-6">
          <h2
          id="done-today"
          className="mb-2 px-1 text-[12px] font-medium uppercase tracking-[0.08em] text-muted">
          
            Выполнено сегодня
          </h2>
          <div className="divide-y divide-line rounded-card border border-line bg-surface shadow-card">
            {today.flatMap((item) => {
            if (item.kind === 'prayer') {
              const ids = new Set(item.tasks.map((t) => t.id));
              return [
              <DoneLine key={item.id} title={item.name} time={item.timeLabel} done={item.done} />,
              ...item.tasks.map((t) => taskLine(t, t.parentId && ids.has(t.parentId) ? 2 : 1))];

            }
            if (item.kind === 'dayEnd') return [<DoneLine key="dayEnd" title="Завершение дня" />];
            if (item.kind === 'section') {
              const ids = new Set(item.tasks.map((t) => t.id));
              return [
              <p key={item.section.id} className="truncate px-4 py-3 text-[15px] font-semibold text-ink">{item.section.title}</p>,
              ...item.tasks.map((t) => taskLine(t, t.parentId && ids.has(t.parentId) ? 2 : 1))];

            }
            return [taskLine(item.task, 0), ...item.children.map((t) => taskLine(t, 1))];
          })}
          </div>
        </section> :
      null}

      <div className="divide-y divide-line rounded-card border border-line bg-surface shadow-card">
        <button
          type="button"
          onClick={() => navigate('/today')}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors duration-150 ease-out hover:bg-canvas/60">
          
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium text-primary">Сегодня</p>
            <p className="mt-0.5 text-[12.5px] text-muted">
              Выполнено {todayDone} из {todayTotal}
            </p>
          </div>
          <ChevronRightIcon
            className="h-4 w-4 shrink-0 text-muted"
            strokeWidth={1.8}
            aria-hidden="true" />
          
        </button>

        {pastDays.map((day) =>
        <button
          key={day.date}
          type="button"
          onClick={() => navigate(`/day/${day.date}`)}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors duration-150 ease-out hover:bg-canvas/60">
          
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] text-ink">{formatDateLabel(day.date)}</p>
              <p className="mt-0.5 truncate text-[12.5px] text-muted">{summary(day)}</p>
              {day.total > 0 ?
            <span className="mt-2 block h-[4px] w-full overflow-hidden rounded-full bg-canvas">
                  <span
                className="block h-full rounded-full bg-primary/70"
                style={{ width: `${day.done / day.total * 100}%` }} />
              
                </span> :
            null}
            </div>
            <ChevronRightIcon
            className="h-4 w-4 shrink-0 text-muted"
            strokeWidth={1.8}
            aria-hidden="true" />
          
          </button>
        )}
      </div>

      {pastDays.length === 0 ?
      <p className="mt-5 px-1 text-[13.5px] leading-relaxed text-muted">
          Прошедших дней пока нет. Они появятся здесь, когда вы начнёте отмечать дела и
          намазы.
        </p> :

      <p className="mt-5 px-1 text-[12.5px] leading-relaxed text-muted">
          История нужна, чтобы замечать закономерности, а не считать проценты.
        </p>
      }
    </Shell>);

}