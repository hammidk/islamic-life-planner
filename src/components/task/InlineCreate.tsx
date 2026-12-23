import { useLayoutEffect, useRef } from 'react';
import { TaskComposer } from './TaskComposer';
import { useQuickAdd } from '../../contexts/QuickAddContext';
import { useTaskDraft } from '../../contexts/TaskDraftContext';
import { useOutsideTap } from '../../hooks/useOutsideTap';

/**
 * Создание дела карточкой в самом верху списка, как в «Напоминаниях».
 * Enter создаёт дело и открывает пустую карточку с тем же контекстом сразу под ним,
 * на пустой карточке — закрывает её;
 * тап вне карточки создаёт дело (если есть название) и закрывает её.
 */
export function InlineCreate({ slot = 'page', variant = 'default' }: {
  /**
   * место карточки: 'page' — вверху списка экрана, 'after:<id>' — под делом (Enter при правке),
   * иначе — там, где стоит этот InlineCreate
   */
  slot?: string;
  /** prayer — поле наверху списка блока намаза, без рамки, в цвет блока */
  variant?: 'default' | 'prayer';
} = {}) {
  const { mode, inlineSlot, commitInline, closeInline, expandDraft } = useQuickAdd();
  const { draft, updateDraft } = useTaskDraft();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = mode === 'inline' && inlineSlot === slot;
  const titleRef = useRef(draft.title);
  titleRef.current = draft.title;

  // layout-эффект: фокус переходит в том же обработчике, что открыл карточку
  useLayoutEffect(() => {
    if (!open) return;
    if (slot === 'page') window.scrollTo({ top: 0, behavior: 'smooth' });else
    rootRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  useOutsideTap(rootRef, open, () => {
    if (titleRef.current.trim()) commitInline();
    closeInline();
  });

  if (!open) return null;

  return (
    <div
      ref={rootRef}
      data-inline-create
      className={variant === 'prayer' ? 'mb-1' : 'mb-3 rounded-card border border-primary/30 bg-surface px-4 py-3 shadow-card'}>
      
      <TaskComposer
        inputRef={inputRef}
        repeatLocked={Boolean(draft.prayerId)}
        value={{
          title: draft.title,
          description: draft.description,
          date: draft.date,
          time: draft.time,
          duration: draft.duration,
          sphere: draft.sphere,
          urgent: draft.urgent,
          repeat: draft.repeat,
          reminder: draft.reminder
        }}
        variant={variant}
        placeholder={variant === 'prayer' ? 'Новый пункт' : undefined}
        onChange={(patch) => updateDraft(patch)}
        onSubmit={() => {
          // пустое название: ничего не создаём, поле закрывается
          if (!draft.title.trim()) {
            closeInline();
            return;
          }
          commitInline();
          // поле осталось на месте — фокус синхронно в том же обработчике: на iPhone клавиатура не закрывается
          inputRef.current?.focus();
          rootRef.current?.scrollIntoView({ block: 'nearest' });
        }}
        onExpand={expandDraft} />
      
    </div>);

}
