import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useApp } from './AppContext';
import { emptyDraft, useTaskDraft } from './TaskDraftContext';
import type { TaskDraft } from './TaskDraftContext';
import { QuickAddSheet } from '../components/task/QuickAddSheet';
import { FullTaskScreen } from '../components/task/FullTaskScreen';
import { useSheetBackGuard } from '../hooks/useSheetBackGuard';
import type { InsertAfter } from '../utils/insertAfter';
import { taskAnchor } from '../utils/planAnchors';
import { todayISO } from '../utils/prayer';
import { placeNewToday } from '../utils/todayPlace';

/** quick — окно снизу (Главная, Дневник); inline — карточка вверху списка; full — «Подробно» */
export type QuickAddMode = 'closed' | 'quick' | 'inline' | 'full';

interface QuickAddState {
  mode: QuickAddMode;
  openQuickAdd: (preset?: Partial<TaskDraft>) => void;
  /** экран со списком дел: «+» создаёт карточку вверху списка с этим контекстом */
  registerInlineHost: (preset: Partial<TaskDraft>) => () => void;
  /**
   * Карточка создания в определённом месте экрана (например, в блоке намаза): тот же черновик
   * и тот же код создания, место — slot у <InlineCreate slot>.
   */
  openInline: (preset: Partial<TaskDraft>, slot: string) => void;
  /**
   * Enter в правке дела: save сохраняет её, и сразу под делом preset.after открывается пустая
   * строка с фокусом. Всё синхронно — на iPhone клавиатура не закрывается.
   */
  continueAfter: (preset: Partial<TaskDraft> & {after: InsertAfter;}, save: () => void) => void;
  /** где сейчас открыта карточка: 'page' — вверху списка экрана */
  inlineSlot: string;
  /** создать дело из карточки и открыть новую пустую с тем же контекстом; false — пустое название */
  commitInline: () => boolean;
  closeInline: () => void;
  /** «Подробно» для создаваемого дела */
  expandDraft: () => void;
  /** дело, открытое для редактирования на своём месте */
  editingId: string | null;
  startEdit: (id: string) => void;
  stopEdit: () => void;
}

/** место карточки «Добавить подзадачу» под делом */
export const subSlot = (taskId: string) => `sub:${taskId}`;

/** место карточки сразу под делом */
export const afterSlot = (taskId: string) => `after:${taskId}`;

/** карточка создания сейчас стоит на экране */
const inlineCardShown = () => document.querySelector('[data-inline-create]') !== null;

const QuickAddContext = createContext<QuickAddState | null>(null);

/** Создание задачи: быстрый лист поверх экрана и полный экран «Подробно» */
export function QuickAddProvider({ children }: {children: React.ReactNode;}) {
  const { draft, resetDraft } = useTaskDraft();
  const { tasks, addTask } = useApp();
  const [mode, setMode] = useState<QuickAddMode>('closed');
  const presetRef = useRef<Partial<TaskDraft>>({});
  const baselineRef = useRef<string>(JSON.stringify(emptyDraft()));
  const hostRef = useRef<Partial<TaskDraft> | null>(null);
  /** скрытое поле: фокус в нём в момент тапа по «+» открывает клавиатуру на iPhone, дальше фокус переходит в карточку */
  const keyboardProxyRef = useRef<HTMLInputElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [inlineSlot, setInlineSlot] = useState('page');

  const openQuickAdd = useCallback(
    (preset?: Partial<TaskDraft>) => {
      const host = hostRef.current;
      presetRef.current = host ? { ...host, ...preset } : preset ?? {};
      const fresh = { ...emptyDraft(), ...presetRef.current };
      baselineRef.current = JSON.stringify(fresh);
      keyboardProxyRef.current?.focus({ preventScroll: true });
      setEditingId(null);
      resetDraft(presetRef.current);
      setInlineSlot('page');
      setMode(host ? 'inline' : 'quick');
    },
    [resetDraft]
  );

  const openInline = useCallback(
    (preset: Partial<TaskDraft>, slot: string) => {
      presetRef.current = preset;
      baselineRef.current = JSON.stringify({ ...emptyDraft(), ...preset });
      keyboardProxyRef.current?.focus({ preventScroll: true });
      setEditingId(null);
      resetDraft(preset);
      setInlineSlot(slot);
      setMode('inline');
    },
    [resetDraft]
  );

  const close = useCallback(() => {
    setMode('closed');
    resetDraft();
  }, [resetDraft]);

  const continueAfter = useCallback(
    (preset: Partial<TaskDraft> & {after: InsertAfter;}, save: () => void) => {
      flushSync(() => {
        save();
        openInline(preset, afterSlot(preset.after.id));
      });
      // дело ушло из списка (сменили день или сферу) — строке негде стоять
      if (!inlineCardShown()) close();
    },
    [openInline, close]
  );

  const modeRef = useRef(mode);
  modeRef.current = mode;

  const registerInlineHost = useCallback(
    (preset: Partial<TaskDraft>) => {
      hostRef.current = preset;
      return () => {
        if (hostRef.current === preset) hostRef.current = null;
        // ушли с экрана — карточка вверху списка закрывается
        if (modeRef.current === 'inline') close();
      };
    },
    [close]
  );

  const startEdit = useCallback(
    (id: string) => {
      if (modeRef.current === 'inline') close();
      setEditingId(id);
    },
    [close]
  );
  const stopEdit = useCallback(() => setEditingId(null), []);
  // жест «назад» закрывает редактирование (изменения сохраняются)
  useSheetBackGuard(editingId !== null, stopEdit);

  /** создаёт задачу из черновика, возвращает её id; null — пустое название */
  const commit = useCallback((): string | null => {
    const title = draft.title.trim();
    if (!title) return null;
    /* поле под намазом: новое дело встаёт первым среди уже стоящих там */
    const group = draft.anchor && !draft.after ? tasks.filter((t) => t.after === draft.anchor).map((t) => t.order ?? 0) : [];
    return addTask({
      ...(group.length > 0 ? { order: Math.min(...group) - 1 } : null),
      title,
      description: draft.description.trim() || undefined,
      link: draft.link.trim() || undefined,
      date: draft.date || undefined,
      time: draft.time || undefined,
      duration: Number(draft.duration) || undefined,
      sphere: draft.sphere,
      sectionId: draft.sectionId || undefined,
      todaySectionId: draft.todaySectionId,
      reminder: draft.reminder,
      notify: Boolean(draft.reminder),
      repeat: draft.repeat,
      urgent: draft.urgent || undefined,
      intention: draft.intention.trim() || undefined,
      result: draft.result.trim() || undefined,
      prayerId: draft.prayerId,
      parentId: draft.parentId,
      after: draft.anchor,
      insertAfter: draft.after,
      todayBlock: draft.todayBlock,
      // список «Сегодня»: дело без даты не должно пропасть с экрана
      ...(draft.dayList ? placeNewToday({ ...draft, after: draft.anchor }, todayISO()) : null)
    });
  }, [draft, tasks, addTask]);

  /** после добавления — новое пустое поле с тем же контекстом: в листе на том же месте, в списке — под делом */
  const commitAndContinue = useCallback((): boolean => {
    // следующая карточка наследует сферу, раздел, дату и намаз; время, длительность, повтор и заметка сбрасываются
    const next: Partial<TaskDraft> = {
      date: draft.date,
      sphere: draft.sphere,
      sectionId: draft.sectionId,
      prayerId: draft.prayerId,
      parentId: draft.parentId,
      // подзадача повторяется вместе с делом, иначе завтра её под ним не будет
      repeat: draft.parentId ? draft.repeat : undefined,
      anchor: draft.anchor,
      dayList: draft.dayList,
      todaySectionId: draft.todaySectionId,
      todayBlock: draft.todayBlock
    };
    const start = (preset: Partial<TaskDraft>) => {
      presetRef.current = preset;
      baselineRef.current = JSON.stringify({ ...emptyDraft(), ...preset });
      resetDraft(preset);
    };
    if (mode !== 'inline') {
      if (!commit()) return false;
      start(next);
      return true;
    }

    /* цепочка в списке: созданное дело встаёт на место, пустая строка — сразу под ним */
    const { after } = draft;
    const opened = presetRef.current;
    const slot = inlineSlot;
    let created: string | null = null;
    flushSync(() => {
      created = commit();
      if (!created) return;
      // под делом со временем следующее — без времени, но держится сразу под ним
      const anchor = draft.dayList && draft.time ? taskAnchor(created) : draft.anchor;
      start({ ...next, anchor, after: { id: created } });
      setInlineSlot(afterSlot(created));
    });
    if (!created) return false;
    if (!inlineCardShown()) {
      // нового дела в этом списке не видно (другой день, другая сфера, список свёрнут) — строка остаётся где была
      flushSync(() => {
        // время карточки «Свободно» относилось только к первому делу
        start(after ? opened : { ...opened, ...next });
        setInlineSlot(slot);
      });
    }
    return true;
  }, [commit, draft, resetDraft, mode, inlineSlot]);

  const saveFull = useCallback(() => {
    setConfirm(false);
    if (commit()) close();
  }, [commit, close]);

  const hasChanges = JSON.stringify(draft) !== baselineRef.current;

  /* одна запись истории на всё создание: жест «назад» закрывает лист или «Подробно» */
  const [confirm, setConfirm] = useState(false);
  const [rearmKey, setRearmKey] = useState(0);
  const guardPoppedRef = useRef(false);

  const requestCloseFull = useCallback(
    (fromBackGesture: boolean) => {
      if (!hasChanges) {
        close();
        return;
      }
      guardPoppedRef.current = fromBackGesture;
      setConfirm(true);
    },
    [hasChanges, close]
  );

  useSheetBackGuard(
    mode !== 'closed',
    () => {
      if (mode === 'full') requestCloseFull(true);else
      close();
    },
    rearmKey
  );

  const cancelConfirm = useCallback(() => {
    setConfirm(false);
    if (guardPoppedRef.current) {
      guardPoppedRef.current = false;
      // запись «Подробно» снята жестом — ставим заново, когда лист подтверждения уберёт свою
      window.setTimeout(() => setRearmKey((k) => k + 1), 200);
    }
  }, []);

  const discard = useCallback(() => {
    setConfirm(false);
    guardPoppedRef.current = false;
    close();
  }, [close]);

  return (
    <QuickAddContext.Provider
      value={{
        mode,
        openQuickAdd,
        openInline,
        continueAfter,
        inlineSlot,
        registerInlineHost,
        commitInline: commitAndContinue,
        closeInline: close,
        expandDraft: () => setMode('full'),
        editingId,
        startEdit,
        stopEdit
      }}>
      
      {children}
      <input
        ref={keyboardProxyRef}
        aria-hidden="true"
        tabIndex={-1}
        className="pointer-events-none fixed left-0 top-0 h-px w-px text-[16px] opacity-0" />
      <QuickAddSheet
        open={mode === 'quick'}
        onDismiss={close}
        onExpand={() => setMode('full')}
        onCommit={commitAndContinue} />
      
      <FullTaskScreen
        open={mode === 'full'}
        onRequestClose={() => requestCloseFull(false)}
        onSave={saveFull}
        confirmOpen={confirm}
        onConfirmCancel={cancelConfirm}
        onConfirmDiscard={discard} />
      
    </QuickAddContext.Provider>);

}

/** Экран со списком дел: «+» создаёт дело карточкой вверху этого списка с данным контекстом */
export function useInlineCreateHost(preset: Partial<TaskDraft>): void {
  const { registerInlineHost } = useQuickAdd();
  const key = JSON.stringify(preset);
  useEffect(
    () => registerInlineHost(JSON.parse(key) as Partial<TaskDraft>),
    [registerInlineHost, key]
  );
}

export function useQuickAdd(): QuickAddState {
  const ctx = useContext(QuickAddContext);
  if (!ctx) throw new Error('useQuickAdd must be used within QuickAddProvider');
  return ctx;
}