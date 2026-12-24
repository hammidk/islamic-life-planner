import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TaskComposer } from './TaskComposer';
import type { ComposerFields, ComposerPatch } from './TaskComposer';
import { useApp } from '../../contexts/AppContext';
import { useQuickAdd } from '../../contexts/QuickAddContext';
import { isDoneOn, isRepeating } from '../../utils/occurrence';
import { useLive } from '../../contexts/LiveDataContext';
import { useOutsideTap } from '../../hooks/useOutsideTap';
import { periodForTime } from '../../utils/prayer';
import { taskAnchor } from '../../utils/planAnchors';
import type { Task } from '../../types';

const fieldsOf = (task: Task): ComposerFields => ({
  title: task.title,
  description: task.description ?? '',
  date: task.date ?? '',
  time: task.time ?? '',
  duration: task.duration ? String(task.duration) : '',
  sphere: task.sphere,
  urgent: task.urgent,
  repeat: task.repeat,
  reminder: task.reminder
});

/** Где стоит правимое дело — чтобы по Enter поставить новое сразу под ним */
export interface EditPlace {
  /** соседи того же уровня ниже */
  following: string[];
  /** день, открытый на экране; у списков сфер и разделов его нет */
  day?: string;
  /** список идёт по времени */
  byTime: boolean;
}

/**
 * Дело, открытое на своём месте в той же минималистичной карточке, что и при создании.
 * Изменения сохраняются, когда карточка закрывается: Enter, тап вне неё, жест «назад»,
 * «Подробно» или уход с экрана.
 */
export function InlineEdit({ task, place }: {task: Task; /** нет — Enter только сохраняет («История») */place?: EditPlace;}) {
  const navigate = useNavigate();
  const { updateTask, blockPlacement } = useApp();
  const { stopEdit, continueAfter } = useQuickAdd();
  const { todayISO } = useLive();
  const rootRef = useRef<HTMLDivElement>(null);
  const [fields, setFields] = useState<ComposerFields>(() => fieldsOf(task));
  const [sectionId, setSectionId] = useState<string | undefined>(task.sectionId);

  const latest = useRef({ fields, sectionId });
  latest.current = { fields, sectionId };

  const savedRef = useRef(false);
  const save = () => {
    if (savedRef.current) return;
    savedRef.current = true;
    const { fields: f, sectionId: section } = latest.current;
    const time = f.time || undefined;
    updateTask(task.id, {
      // пустое название не сохраняется
      title: f.title.trim() || task.title,
      description: f.description.trim() || undefined,
      date: f.date || undefined,
      time,
      period: periodForTime(time, task.period),
      duration: Number(f.duration) || undefined,
      sphere: f.sphere,
      sectionId: section || undefined,
      urgent: f.urgent || undefined,
      repeat: f.repeat,
      reminder: f.reminder,
      notify: Boolean(f.reminder)
    });
  };

  /* сохранение при закрытии карточки по любой причине */
  useEffect(
    () => save,
    // сохраняем только при размонтировании
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useOutsideTap(rootRef, true, stopEdit);

  const onChange = (patch: ComposerPatch) => {
    const { sectionId: nextSection, ...rest } = patch;
    if (nextSection !== undefined) setSectionId(nextSection || undefined);
    setFields((prev) => ({ ...prev, ...rest }));
  };

  /**
   * Enter: правка сохраняется, и сразу под делом открывается пустая строка — даже если название
   * не меняли. Сфера, раздел, намаз и родитель — от этого дела;
   * время, длительность, повтор и заметка пустые. Дата — открытый день (в сферах — дата дела,
   * у повтора сегодня), у дела без даты её нет и у нового. Там, где список идёт по времени,
   * новое держится под этим делом полем after.
   */
  const submit = () => {
    const { fields: f, sectionId: section } = latest.current;
    if (!place || !f.title.trim()) {
      stopEdit();
      return;
    }
    const repeating = isRepeating(f);
    // дело раздела «Сегодня» и закреплённое видно каждый день и без даты
    const date = place.day && (task.todaySectionId || task.todayBlock) ? '' : place.day ? f.date || repeating ? place.day : '' : repeating ? todayISO : f.date;
    // дело перенесли сегодня рукой — новое встаёт под ним, а не на его обычное место
    const moved = Boolean(place.day && blockPlacement[place.day]?.[taskAnchor(task.id)]);
    const anchor = !place.byTime ? undefined : f.time || moved ? taskAnchor(task.id) : task.after;
    continueAfter(
      {
        sphere: f.sphere,
        sectionId: section ?? '',
        date,
        prayerId: task.prayerId,
        parentId: task.parentId,
        repeat: task.parentId && !task.prayerId ? f.repeat : undefined,
        anchor,
        dayList: place.byTime,
        todaySectionId: task.todaySectionId,
        todayBlock: task.todayBlock,
        after: { id: task.id, following: place.following }
      },
      save
    );
  };

  return (
    <div ref={rootRef} className="my-1 rounded-xl bg-surface px-3 py-3 shadow-card ring-1 ring-primary/30">
      <TaskComposer
        value={fields}
        onChange={onChange}
        onSubmit={submit}
        onExpand={() => {
          stopEdit();
          navigate(`/task/${task.id}`);
        }}
        done={isDoneOn(task, place?.day ?? todayISO)}
        repeatLocked={Boolean(task.prayerId)}
        placeholder="Название" />
      
    </div>);

}
