import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState } from
'react';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { ru } from 'date-fns/locale';
import { useLive } from './LiveDataContext';
import { useAuth } from './AuthContext';
import {
  currentPeriodIndex,
  fromMinutes,
  getPrayerState,
  periodForTime,
  todayISO } from
'../utils/prayer';
import { HISTORY_DAYS, rollHabit, toggleHabitToday } from '../utils/habits';
import { saveUserData } from '../utils/userData';
import type { UserSnapshot } from '../utils/userData';
import type { BlockPlacement, DayPlacement } from '../utils/blockPlacement';
import { withoutTask } from '../utils/manualOrder';
import { isDoneOn, occursOn, withDefaultDate } from '../utils/occurrence';
import { HABIT_REPEAT } from '../utils/prayerHabits';
import { patchWithChildren, setDoneWithChildren, setSkippedWithChildren } from '../utils/taskFamily';
import { insertTaskAfter } from '../utils/insertAfter';
import { anchorAfterRemoval, windowIdForTime } from '../utils/planAnchors';
import { getLive } from '../utils/live';
import { placeSectionIn } from '../utils/sectionPlacement';
import type { SectionSpot } from '../utils/sectionPlacement';
import { collectSubtree } from '../utils/taskTree';
import type { InsertAfter } from '../utils/insertAfter';
import { createSphere, deleteSphere, mergeSpheres, resolveSphere, updateSphere } from '../utils/spheres';
import type { SphereInput, SphereResult } from '../utils/spheres';
import type {
  ChecklistItem,
  CustomSphere,
  Goal,
  Habit,
  JournalEntry,
  Period,
  PeriodId,
  Prayer,
  Section,
  Sphere,
  SphereId,
  SphereSlot,
  Task } from
'../types';

export type NewTask = Omit<Task, 'id' | 'status' | 'sphere' | 'period'> & {
  /** без сферы задача попадает в сферу «Прочее» */
  sphere?: SphereId;
  /** вычисляется автоматически по времени, если не передан */
  period?: PeriodId;
  /** id существующей задачи, с которой новая выполняется параллельно */
  parallelWithId?: string;
  /** поставить сразу под этим делом; без него — в конец */
  insertAfter?: InsertAfter;
};

export type NewHabit = Pick<
  Habit,
  'description' | 'windowId' | 'time' | 'duration' | 'daysOfWeek' | 'end' | 'intention'> &
{title: string;};

export type SyncStatus = 'saved' | 'saving' | 'offline';

interface AppState {
  now: string;
  tasks: Task[];
  habits: Habit[];
  goals: Goal[];
  journal: JournalEntry[];
  currentPrayer: Prayer;
  nextPrayer: Prayer;
  currentPeriod: Period;
  addTask: (task: NewTask) => string;
  sections: Section[];
  /** today — раздел показывается на «Сегодня» в этом месте */
  addSection: (sphere: SphereId, title: string, today?: Section['today']) => string;
  renameSection: (id: string, title: string) => void;
  /** переносит раздел по расписанию «Сегодня» */
  placeSection: (id: string, spot: SectionSpot) => void;
  /** удаляет раздел; его дела остаются в своих сферах без раздела */
  removeSection: (id: string) => void;
  /** правка дела; перенос (сфера, раздел, намаз, дата) забирает подзадачи с собой */
  updateTask: (id: string, patch: Partial<Omit<Task, 'id'>>) => void;
  /** удаляет задачу вместе с её подзадачами */
  deleteTask: (id: string) => void;
  /** возвращает удалённые дела (отмена удаления) */
  restoreTasks: (list: Task[]) => void;
  /** сохраняет ручной порядок: ids в новом порядке */
  reorderTasks: (ids: string[]) => void;
  /**
   * Отметка выполнения. У повторяющегося дела — только вхождение дня day (по умолчанию сегодня),
   * статус дела не меняется; у обычного — статус. Подзадачи отмечаются вместе с делом.
   */
  toggleTask: (id: string, day?: string) => void;
  /** «Не выполнено» в этот день (по умолчанию сегодня) или снять пропуск; подзадачи — вместе с делом */
  setSkipped: (id: string, skipped: boolean, day?: string) => void;
  /** пункты, прикреплённые к задаче или намазу (ключ — id задачи или намаза) */
  checklists: Record<string, ChecklistItem[]>;
  /** afterId — вставить сразу после этого пункта; возвращает id нового пункта */
  addChecklistItem: (targetId: string, title: string, afterId?: string) => string;
  toggleChecklistItem: (targetId: string, itemId: string) => void;
  renameChecklistItem: (targetId: string, itemId: string, title: string) => void;
  removeChecklistItem: (targetId: string, itemId: string) => void;
  /** любое изменение списка пунктов (вложенность, порядок, описание) */
  updateChecklist: (targetId: string, fn: (items: ChecklistItem[]) => ChecklistItem[]) => void;
  /** время сфер в ежедневном расписании */
  sphereSlots: Partial<Record<SphereId, SphereSlot>>;
  /** null — убрать сферу из расписания */
  setSphereSlot: (sphere: SphereId, slot: SphereSlot | null) => void;
  /** ручной порядок «Сегодня» по датам */
  blockPlacement: BlockPlacement;
  /** ручной порядок дня целиком; пустой — всё на обычных местах */
  setBlockPlacement: (date: string, day: DayPlacement) => void;
  prayersDone: Record<string, boolean>;
  /** отметки намазов по датам: { 'YYYY-MM-DD': { fajr: true } } */
  prayersByDate: Record<string, Record<string, boolean>>;
  togglePrayer: (prayerId: string) => void;
  setTaskStatus: (id: string, status: Task['status']) => void;
  toggleHabit: (id: string) => void;
  addHabit: (input: string | NewHabit) => void;
  /** сохраняет запись дня за сегодня; «Завершение дня» при этом считается выполненным */
  saveJournal: (entry: Omit<JournalEntry, 'id' | 'date' | 'label'>) => void;
  /** «Завершение дня» выполнено: { 'YYYY-MM-DD': true } */
  dayEndDone: Record<string, true>;
  /** отметить или снять «Завершение дня»; запись дневника не трогается */
  toggleDayEnd: (date: string) => void;
  getSphere: (id: Sphere['id']) => Sphere;
  /** сферы пользователя (встроенные — в data/spheres) */
  customSpheres: CustomSphere[];
  addSphere: (input: SphereInput) => SphereResult;
  editSphere: (id: string, input: SphereInput) => SphereResult;
  /** дела и разделы сферы переезжают в «Прочее»; false — сферу удалить нельзя */
  removeSphere: (id: string) => boolean;
  tasksForPeriod: (periodId: Period['id']) => Task[];
  syncStatus: SyncStatus;
  /** сохраняет несохранённое, очищает состояние и выходит из аккаунта */
  logout: () => Promise<void>;
}

interface AppProviderProps {
  children: React.ReactNode;
  userId: string;
  initial: UserSnapshot;
  /** локальная копия новее облачной — отправить сразу */
  needsUpload: boolean;
  /** данные загружены с устройства без сети */
  offline: boolean;
}

const AppContext = createContext<AppState | null>(null);

const SAVE_DELAY = 1500;

/** время отметки, «HH:MM» */
const clockStamp = (): string => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** окно намаза, в котором стоит дело с этим временем */
const anchorWindow = (time: string): string | null => {
  const { prayers, tahajjud } = getLive();
  return windowIdForTime(prayers, tahajjud.start, time);
};

/** Подпись записи дневника относительно сегодняшнего дня */
function journalLabel(date: string, today: string): string {
  const diff = differenceInCalendarDays(parseISO(today), parseISO(date));
  if (diff === 0) return 'Сегодня';
  if (diff === 1) return 'Вчера';
  return format(parseISO(date), 'd MMMM', { locale: ru });
}

export function AppProvider({ children, userId, initial, needsUpload, offline }: AppProviderProps) {
  const live = useLive();
  const { signOut } = useAuth();

  const [tasks, setTasks] = useState<Task[]>(initial.tasks);
  const [habits, setHabits] = useState<Habit[]>(() =>
  initial.habits.map((h) => rollHabit(h, live.todayISO))
  );
  const [goals, setGoals] = useState<Goal[]>(initial.goals);
  const [journalRaw, setJournal] = useState<JournalEntry[]>(initial.journal);
  const [checklists, setChecklists] = useState<Record<string, ChecklistItem[]>>(initial.checklists);
  const [prayersByDate, setPrayersByDate] = useState<Record<string, Record<string, boolean>>>(
    initial.prayersByDate
  );
  const [sections, setSections] = useState<Section[]>(initial.sections);
  const [sphereSlots, setSphereSlots] = useState<Partial<Record<SphereId, SphereSlot>>>(
    initial.sphereSlots
  );
  const [dayEndDone, setDayEndDone] = useState<Record<string, true>>(initial.dayEndDone ?? {});
  const [customSpheres, setCustomSpheres] = useState<CustomSphere[]>(initial.customSpheres ?? []);
  const [blockPlacement, setBlockPlacementState] = useState<BlockPlacement>(initial.blockPlacement ?? {});
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(offline ? 'offline' : 'saved');

  const prayersDone = useMemo(
    () => prayersByDate[live.todayISO] ?? {},
    [prayersByDate, live.todayISO]
  );

  const journal = useMemo(
    () => journalRaw.map((e) => ({ ...e, label: journalLabel(e.date, live.todayISO) })),
    [journalRaw, live.todayISO]
  );

  /* ---------- сохранение ---------- */

  const snapshot = useMemo<UserSnapshot>(
    () => ({
      version: 1,
      tasks,
      sections,
      habits,
      goals,
      journal: journalRaw,
      checklists,
      prayersByDate,
      sphereSlots,
      blockPlacement,
      customSpheres,
      prayerItemsMigrated: initial.prayerItemsMigrated,
      dayEndDone
    }),
    [tasks, sections, habits, goals, journalRaw, checklists, prayersByDate, sphereSlots, blockPlacement, customSpheres, dayEndDone]
  );

  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const dirtyRef = useRef(needsUpload);
  const timerRef = useRef<number | undefined>(undefined);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const closingRef = useRef(false);
  const firstRenderRef = useRef(true);

  /** сохраняет последнюю версию; сохранения идут строго по очереди */
  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timerRef.current);
    queueRef.current = queueRef.current.then(async () => {
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      setSyncStatus('saving');
      const ok = await saveUserData(userId, snapshotRef.current);
      if (!ok) {
        // повторим при следующем изменении или когда появится сеть
        dirtyRef.current = true;
        setSyncStatus('offline');
      } else if (!dirtyRef.current) {
        setSyncStatus('saved');
      }
    });
    return queueRef.current;
  }, [userId]);

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      if (dirtyRef.current) timerRef.current = window.setTimeout(() => void flush(), SAVE_DELAY);
      return;
    }
    if (closingRef.current) return;
    dirtyRef.current = true;
    setSyncStatus('saving');
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void flush(), SAVE_DELAY);
  }, [snapshot, flush]);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden' && !closingRef.current) void flush();
    };
    const onPageHide = () => {
      if (!closingRef.current) void flush();
    };
    const onOnline = () => {
      if (dirtyRef.current && !closingRef.current) void flush();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      window.clearTimeout(timerRef.current);
    };
  }, [flush]);

  const logout = useCallback(async () => {
    // дожидаемся последнего сохранения, но не дольше 3 секунд
    await Promise.race([flush(), new Promise<void>((r) => window.setTimeout(r, 3000))]);
    closingRef.current = true;
    window.clearTimeout(timerRef.current);
    dirtyRef.current = false;
    setTasks([]);
    setHabits([]);
    setGoals([]);
    setJournal([]);
    setChecklists({});
    setPrayersByDate({});
    setSections([]);
    setSphereSlots({});
    try {
      window.history.replaceState(null, '', '/');
    } catch {

      /* без истории — не страшно */}
    await signOut();
  }, [flush, signOut]);

  /* ---------- смена дня для привычек ---------- */

  useEffect(() => {
    setHabits((prev) => {
      let changed = false;
      const next = prev.map((h) => {
        const rolled = rollHabit(h, live.todayISO);
        if (rolled !== h) changed = true;
        return rolled;
      });
      return changed ? next : prev;
    });
  }, [live.todayISO, live.minutes]);

  /* ---------- данные ---------- */

  const addSection = useCallback((sphere: SphereId, title: string, today?: Section['today']): string => {
    const id = `s${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    const section: Section = { id, sphere, title, ...(today ? { today } : null) };
    // на «Сегодня» новый раздел встаёт выше уже стоящих там же
    setSections((prev) => today ? [section, ...prev] : [...prev, section]);
    return id;
  }, []);

  const renameSection = useCallback((id: string, title: string) => {
    setSections((prev) => prev.map((s) => s.id === id ? { ...s, title } : s));
  }, []);

  const placeSection = useCallback((id: string, spot: SectionSpot) => {
    setSections((prev) => placeSectionIn(prev, id, spot));
  }, []);

  const removeSection = useCallback((id: string) => {
    setSections((prev) => prev.filter((s) => s.id !== id));
    setTasks((prev) => prev.map((t) =>
    t.sectionId === id || t.todaySectionId === id ?
    { ...t, sectionId: t.sectionId === id ? undefined : t.sectionId, todaySectionId: t.todaySectionId === id ? undefined : t.todaySectionId } :
    t
    ));
  }, []);

  /** до Фаджра текущим считается Иша предыдущего дня, период — «после Иша» */
  const { currentPrayer, nextPrayer, currentPeriod } = useMemo(() => {
    const state = getPrayerState(live.minutes);
    const index = currentPeriodIndex(live.minutes);
    return {
      currentPrayer: state.current,
      nextPrayer: state.next,
      currentPeriod: live.periods[Math.min(index, live.periods.length - 1)]
    };
  }, [live.minutes, live.periods, live.prayers]);

  const fallbackPeriodRef = useRef<PeriodId>(currentPeriod.id);
  fallbackPeriodRef.current = currentPeriod.id;

  const addTask = useCallback(({ parallelWithId, insertAfter, ...task }: NewTask): string => {
    const id = `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    setTasks((prev) => {
      const partner = parallelWithId ? prev.find((t) => t.id === parallelWithId) : undefined;
      const group = partner ? partner.parallelGroup ?? `pg${Date.now()}` : undefined;
      const updated = partner ?
      prev.map((t) => t.id === partner.id ? { ...t, parallelGroup: group } : t) :
      prev;
      const sphere = task.sphere ?? 'other';
      const period = periodForTime(task.time, task.period ?? fallbackPeriodRef.current);
      // подзадача привычки — в том же блоке; всё, что привязано к намазу, повторяется каждый день
      const parent = task.parentId ? prev.find((t) => t.id === task.parentId) : undefined;
      const prayerId = task.prayerId ?? parent?.prayerId;
      const repeat = prayerId ? HABIT_REPEAT : task.repeat;
      const created: Task = {
        order: Date.now(),
        ...task,
        sphere,
        period,
        prayerId,
        repeat,
        sectionId: task.sectionId || undefined,
        // подзадача стоит на «Сегодня» там же, где её дело
        todaySectionId: task.todaySectionId ?? parent?.todaySectionId,
        todayBlock: prayerId || (task.todaySectionId ?? parent?.todaySectionId) ? undefined : task.todayBlock ?? parent?.todayBlock,
        // время или повтор без выбранной даты — дело начинается сегодня
        date: withDefaultDate({ date: task.date || undefined, time: task.time, repeat }, todayISO()).date,
        parallelGroup: group,
        id,
        status: 'open'
      };
      return insertAfter ? insertTaskAfter(updated, created, insertAfter) : [...updated, created];

    });
    return id;
  }, []);

  const updateTask = useCallback((id: string, patch: Partial<Omit<Task, 'id'>>) => {
    setTasks((prev) => patchWithChildren(prev, id, patch, todayISO()));
    // сменили время — ручное место на «Сегодня» больше не действует
    const before = snapshotRef.current.tasks.find((t) => t.id === id);
    if ('time' in patch && before && (patch.time || undefined) !== before.time) setBlockPlacementState((prev) => withoutTask(prev, id));
  }, []);

  const addChecklistItem = useCallback((targetId: string, title: string, afterId?: string): string => {
    const id = `c${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
    setChecklists((prev) => {
      const list = prev[targetId] ?? [];
      const item = { id, title, done: false };
      const at = afterId ? list.findIndex((i) => i.id === afterId) : -1;
      const next = at === -1 ? [...list, item] : [...list.slice(0, at + 1), item, ...list.slice(at + 1)];
      return { ...prev, [targetId]: next };
    });
    return id;
  }, []);

  const renameChecklistItem = useCallback((targetId: string, itemId: string, title: string) => {
    setChecklists((prev) => ({
      ...prev,
      [targetId]: (prev[targetId] ?? []).map((i) => i.id === itemId ? { ...i, title } : i)
    }));
  }, []);

  const removeChecklistItem = useCallback((targetId: string, itemId: string) => {
    setChecklists((prev) => ({
      ...prev,
      [targetId]: (prev[targetId] ?? []).filter((i) => i.id !== itemId)
    }));
  }, []);

  const updateChecklist = useCallback((targetId: string, fn: (items: ChecklistItem[]) => ChecklistItem[]) => {
    setChecklists((prev) => ({ ...prev, [targetId]: fn(prev[targetId] ?? []) }));
  }, []);

  const toggleChecklistItem = useCallback((targetId: string, itemId: string) => {
    setChecklists((prev) => ({
      ...prev,
      [targetId]: (prev[targetId] ?? []).map((i) =>
      i.id === itemId ? { ...i, done: !i.done } : i
      )
    }));
  }, []);

  const togglePrayer = useCallback((prayerId: string) => {
    const date = todayISO();
    setPrayersByDate((prev) => {
      const day = prev[date] ?? {};
      return { ...prev, [date]: { ...day, [prayerId]: !day[prayerId] } };
    });
  }, []);

  const setSphereSlot = useCallback((sphere: SphereId, slot: SphereSlot | null) => {
    setSphereSlots((prev) => {
      const next = { ...prev };
      if (slot) next[sphere] = slot;else
      delete next[sphere];
      return next;
    });
  }, []);

  const setBlockPlacement = useCallback((date: string, day: DayPlacement) => {
    setBlockPlacementState((prev) => {
      const next = { ...prev, [date]: day };
      if (Object.keys(day).length === 0) delete next[date];
      return next;
    });
  }, []);

  const deleteTask = useCallback((id: string) => {
    // разделы «Сегодня», стоящие после удаляемого дела, остаются в том же окне
    const { tasks: all } = snapshotRef.current;
    const gone = new Set(collectSubtree(all, id).map((t) => t.id));
    setSections((prev) => {
      const next = prev.map((s) => {
        const afterId = s.today?.afterId;
        if (!afterId) return s;
        const kept = anchorAfterRemoval(all, gone, afterId, anchorWindow) ?? null;
        return kept === afterId ? s : { ...s, today: { afterId: kept } };
      });
      return next.some((s, i) => s !== prev[i]) ? next : prev;
    });
    setTasks((prev) => {
      const removed = new Set(collectSubtree(prev, id).map((t) => t.id));
      return prev.
      filter((t) => !removed.has(t.id)).
      map((t) => {
        // дела под удалённым остаются в том же окне
        const after = t.after ? anchorAfterRemoval(prev, removed, t.after, anchorWindow) : undefined;
        return after === t.after ? t : { ...t, after };
      });
    });
  }, []);

  const restoreTasks = useCallback((list: Task[]) => {
    setTasks((prev) => {
      const ids = new Set(prev.map((t) => t.id));
      return [...prev, ...list.filter((t) => !ids.has(t.id))];
    });
  }, []);

  const reorderTasks = useCallback((ids: string[]) => {
    setTasks((prev) =>
    prev.map((t) => {
      const index = ids.indexOf(t.id);
      return index === -1 ? t : { ...t, order: index };
    })
    );
  }, []);

  /** отметка дела отмечает и его подзадачи, снятие — снимает */
  const toggleTask = useCallback((id: string, day: string = todayISO()) => {
    const stamp = clockStamp();
    setTasks((prev) => {
      const task = prev.find((t) => t.id === id);
      return task ? setDoneWithChildren(prev, id, !isDoneOn(task, day), day, stamp) : prev;
    });
  }, []);

  const setSkipped = useCallback((id: string, skipped: boolean, day: string = todayISO()) => {
    setTasks((prev) => setSkippedWithChildren(prev, id, skipped, day));
  }, []);

  const setTaskStatus = useCallback((id: string, status: Task['status']) => {
    const day = todayISO();
    const stamp = clockStamp();
    setTasks((prev) => {
      const task = prev.find((t) => t.id === id);
      if (status === 'done') return setDoneWithChildren(prev, id, true, day, stamp);
      const list = task?.status === 'done' ? setDoneWithChildren(prev, id, false, day, stamp) : prev;
      return list.map((t) => t.id === id ? { ...t, status } : t);
    });
  }, []);

  const toggleHabit = useCallback((id: string) => {
    const today = todayISO();
    setHabits((prev) => prev.map((h) => h.id === id ? toggleHabitToday(h, today) : h));
  }, []);

  const addHabit = useCallback((input: string | NewHabit) => {
    const fields: NewHabit = typeof input === 'string' ? { title: input } : input;
    const title = fields.title.trim();
    if (!title) return;
    setHabits((prev) => [
    ...prev,
    {
      ...fields,
      id: `h${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
      title,
      streak: 0,
      bestStreak: 0,
      doneToday: false,
      completedCount: 0,
      history: new Array<number>(HISTORY_DAYS).fill(0),
      historyDate: todayISO()
    }]
    );
  }, []);

  const saveJournal = useCallback((entry: Omit<JournalEntry, 'id' | 'date' | 'label'>) => {
    const date = todayISO();
    setJournal((prev) => {
      if (prev.some((e) => e.date === date)) {
        return prev.map((e) => e.date === date ? { ...e, ...entry } : e);
      }
      return [{ id: `j${Date.now()}`, date, label: 'Сегодня', ...entry }, ...prev];
    });
    setDayEndDone((prev) => prev[date] ? prev : { ...prev, [date]: true });
  }, []);

  const toggleDayEnd = useCallback((date: string) => {
    setDayEndDone((prev) => {
      const next = { ...prev };
      if (next[date]) delete next[date];else
      next[date] = true;
      return next;
    });
  }, []);

  const allSpheres = useMemo(() => mergeSpheres(customSpheres), [customSpheres]);
  const getSphere = useCallback((id: Sphere['id']) => resolveSphere(allSpheres, id), [allSpheres]);

  /* результат считается по последнему списку из ref — проверка повторов и лимита не устаревает */
  const customRef = useRef(customSpheres);
  customRef.current = customSpheres;

  const addSphere = useCallback((input: SphereInput): SphereResult => {
    const result = createSphere(customRef.current, input);
    if (result.ok) {
      customRef.current = result.custom;
      setCustomSpheres(result.custom);
    }
    return result;
  }, []);

  const editSphere = useCallback((id: string, input: SphereInput): SphereResult => {
    const result = updateSphere(customRef.current, id, input);
    if (result.ok) {
      customRef.current = result.custom;
      setCustomSpheres(result.custom);
    }
    return result;
  }, []);

  const removeSphere = useCallback(
    (id: string): boolean => {
      const next = deleteSphere({ custom: customRef.current, tasks, sections, sphereSlots }, id);
      if (!next) return false;
      customRef.current = next.custom;
      setCustomSpheres(next.custom);
      setTasks((prev) => prev.map((t) => t.sphere === id ? { ...t, sphere: 'other' } : t));
      setSections((prev) => prev.map((sec) => sec.sphere === id ? { ...sec, sphere: 'other' } : sec));
      setSphereSlots(next.sphereSlots);
      return true;
    },
    [tasks, sections, sphereSlots]
  );

  const tasksForPeriod = useCallback(
    (periodId: Period['id']) =>
    tasks.filter((t) => t.period === periodId && occursOn(t, live.todayISO)),
    [tasks, live.todayISO]
  );

  const value: AppState = {
    now: fromMinutes(live.minutes),
    tasks,
    habits,
    goals,
    journal,
    currentPrayer,
    nextPrayer,
    currentPeriod,
    addTask,
    sections,
    addSection,
    renameSection,
    placeSection,
    removeSection,
    updateTask,
    deleteTask,
    restoreTasks,
    reorderTasks,
    toggleTask,
    setSkipped,
    checklists,
    addChecklistItem,
    toggleChecklistItem,
    renameChecklistItem,
    removeChecklistItem,
    updateChecklist,
    sphereSlots,
    setSphereSlot,
    blockPlacement,
    setBlockPlacement,
    prayersDone,
    prayersByDate,
    togglePrayer,
    setTaskStatus,
    toggleHabit,
    addHabit,
    saveJournal,
    dayEndDone,
    toggleDayEnd,
    getSphere,
    customSpheres,
    addSphere,
    editSphere,
    removeSphere,
    tasksForPeriod,
    syncStatus,
    logout
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** контекст или null — для компонентов, которые могут оказаться вне AppProvider */
export function useOptionalApp(): AppState | null {
  return useContext(AppContext);
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}