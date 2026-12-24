import type { ColorKey, IconKey } from '../data/spheres';
import type { PrayerId } from '../data/appData';

/**
 * Встроенные: 'faith' | 'rizq' | 'health' | 'family' | 'ideas' | 'other';
 * пользовательские — 'c_<случайный>'. Неизвестный id показывается как «Прочее».
 */
export type SphereId = string;

export interface Sphere {
  id: SphereId;
  name: string;
  /** hex */
  color: string;
  icon: IconKey;
  /** встроенная: удалить и переименовать нельзя */
  builtin?: boolean;
}

/** Сфера, созданная пользователем; хранится в данных пользователя (customSpheres) */
export interface CustomSphere {
  id: string;
  name: string;
  icon: IconKey;
  color: ColorKey;
  order: number;
  createdAt: string;
}

/** Периоды дня, ограниченные намазами */
export type PeriodId =
'untilDhuhr' |
'untilAsr' |
'untilMaghrib' |
'untilIsha' |
'afterIsha';

export interface Period {
  id: PeriodId;
  /** «Дела до Зухра» */
  label: string;
  /** Короткая форма для группировки в Плане: «До Зухра» */
  shortLabel: string;
  /** Время намаза, закрывающего период */
  endsAt: string | null;
}

export type TaskStatus = 'open' | 'done' | 'postponed' | 'cancelled';

/** Ценность поступка */
export type TaskValue = 'spiritual' | 'material' | 'moral' | 'humane';

/** Дополнительный пункт, прикреплённый к задаче или намазу */
export interface ChecklistItem {
  id: string;
  title: string;
  done: boolean;
  /** подпункт этого пункта (только у намазов; максимум два уровня) */
  parentId?: string;
  /** описание пункта */
  note?: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  link?: string;
  /** YYYY-MM-DD; пусто — «без даты» */
  date?: string;
  time?: string;
  /** минуты; хранится только если задано пользователем (в расчётах — DEFAULT_DURATION) */
  duration?: number;
  notify?: boolean;
  sphere: SphereId;
  parentId?: string;
  /** окно намаза; вычисляется автоматически, в интерфейсе не выбирается */
  period: PeriodId;
  status: TaskStatus;
  /** «Зачем» */
  intention?: string;
  /** «Ожидаемый результат» */
  result?: string;
  /** устарело */
  value?: TaskValue;
  /** устарело: задачи с одинаковой группой можно выполнять одновременно */
  parallelGroup?: string;
  reminder?: Reminder;
  repeat?: RepeatRule;
  /** устарело */
  priority?: Priority;
  /** устарело */
  imageUrl?: string;
  /** устарело: «на сегодня» теперь — date = сегодня без времени */
  forToday?: boolean;
  /** раздел (проект) внутри сферы */
  sectionId?: string;
  /**
   * раздел «Сегодня» (Section.today), в котором стоит дело. Сфера и её раздел при этом свои:
   * дело видно и там, и там
   */
  todaySectionId?: string;
  /**
   * закреплено в блоке «Удел» или «Прочее» на «Сегодня»: видно там каждый день, пока не выполнено.
   * Сфера дела может быть другой
   */
  todayBlock?: 'rizq' | 'other';
  /** ручной порядок внутри списка (меньше — выше) */
  order?: number;
  /** устарело */
  flagged?: boolean;
  /** устарело */
  tags?: string[];
  /** время отметки выполнения, «HH:MM» */
  completedAt?: string;
  /** дата отметки выполнения, YYYY-MM-DD; в старых данных нет */
  completedOn?: string;
  /** срочное: значок «!» в списках */
  urgent?: boolean;
  /** повторяющееся дело: дни YYYY-MM-DD, в которые вхождение выполнено (старше 60 дней чистятся) */
  doneDates?: string[];
  /**
   * «Не выполнено»: дни YYYY-MM-DD, когда дело пропущено. У повторяющегося относится к своему дню
   * (старше 60 дней чистятся), обычное дело закрыто, пока пропуск не снят или дату не перенесли
   */
  skippedDates?: string[];
  /** задача блока этого намаза на «Сегодня» («азкары после Фаджра»); с повтором — привычка */
  prayerId?: PrayerId;
  /**
   * дело без времени стоит на «Сегодня» сразу под этим элементом расписания: 'prayer:<окно>'
   * или 'task:<id>'. У дела со временем, повтором или prayerId не действует
   */
  after?: string;
}

/** Время сферы в ежедневном расписании: «Удел» с 10:00 на 60 минут */
export interface SphereSlot {
  /** «HH:MM» */
  start: string;
  /** минуты */
  duration: number;
}

/** Раздел (проект) внутри сферы: Сфера → Раздел → Задача → Подзадача */
export interface Section {
  id: string;
  sphere: SphereId;
  title: string;
  /**
   * раздел показывается на «Сегодня»: afterId — элемент расписания, после которого он стоит
   * каждый день; null — до первого намаза
   */
  today?: {afterId: string | null;};
}

/** Абсолютное время (если у задачи нет точного времени) или заблаговременное */
export type Reminder =
{kind: 'absolute';time: string;} |
{kind: 'relative';minutes: number;};

export type RepeatRule =
{kind: 'none';} |
{kind: 'daily';} |
{kind: 'weekdays';days: number[];} |
{kind: 'weeks';every: number;} |
{kind: 'monthly';};

/** Матрица Эйзенхауэра */
export type Priority =
'urgentImportant' |
'urgentMinor' |
'notUrgentImportant' |
'notUrgentMinor';

export interface Habit {
  id: string;
  title: string;
  streak: number;
  bestStreak: number;
  doneToday: boolean;
  /** последние 28 дней, 1 — выполнено; последний элемент — день historyDate */
  history: number[];
  /** ISO-дата последней отметки (в часовом поясе пользователя) */
  doneDate?: string;
  /** ISO-дата, которой соответствует последний элемент history */
  historyDate?: string;
  description?: string;
  /** окно намаза; пусто — «без привязки» */
  windowId?: HabitWindowId;
  time?: string;
  duration?: number;
  /** запланированные дни: 0 = Пн … 6 = Вс; пусто — каждый день */
  daysOfWeek?: number[];
  end?: HabitEnd;
  /** «Зачем» */
  intention?: string;
  /** привычка завершена (по числу повторений или дате) */
  finished?: boolean;
  /** сколько раз отмечена всего */
  completedCount?: number;
}

export type HabitWindowId = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export type HabitEnd =
{kind: 'none';} |
{kind: 'count';count: number;} |
{kind: 'date';date: string;};

export interface Prayer {
  id: string;
  name: string;
  arabic: string;
  time: string;
  notify: boolean;
}

export interface Goal {
  id: string;
  title: string;
  sphere: SphereId;
  progress: number;
  taskIds: string[];
  horizon: string;
}

export interface JournalEntry {
  id: string;
  date: string;
  label: string;
  gratitude: string;
  important: string;
  improve: string;
}