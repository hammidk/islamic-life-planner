import React from 'react';
import { motion, useTransform } from 'framer-motion';
import { IndentIncreaseIcon, IndentDecreaseIcon, Trash2Icon, XIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useRowGestures } from '../../hooks/useRowGestures';

const ACTION_WIDTH = 76;

interface SwipeRowProps {
  id: string;
  label: string;
  /** непрозрачный фон строки — закрывает слои действий */
  surface: string;
  onDelete: () => void;
  /** удаление спросит подтверждение (у дела есть подзадачи) */
  confirmDelete?: boolean;
  /** свайп вправо — «сделать подзадачей» */
  onIndent?: () => void;
  /** кнопка «Вынести» у подпункта чек-листа */
  onOutdent?: () => void;
  /** подзадача дела: кнопка «Вынести» первая, полный свайп влево выносит, а не удаляет */
  onSwipeOutdent?: () => void;
  /** кнопка «Не выполнено»; нет — дело уже пропущено или это пункт чек-листа */
  onSkip?: () => void;
  onLongPress: () => void;
  disabled?: boolean;
  /** обработчики перетаскивания dnd-kit; с ними долгое нажатие — его */
  dragListeners?: Record<string, (e: React.SyntheticEvent) => void>;
  /** строка в руке — на месте бледная копия */
  dragging?: boolean;
  /** при перетаскивании строка станет родителем */
  nestTarget?: boolean;
  /** prayer — в блоке намаза: слой «Подзадача» светлее блока, чтобы был виден */
  variant?: 'default' | 'prayer';
  children: React.ReactNode;
}

/**
 * Строка дела с жестами (useRowGestures): влево — кнопки «Не выполнено» и «Удалить» (у подзадачи
 * ещё «Вынести»), полный свайп удаляет; вправо — «Подзадача»; долгое нажатие — меню.
 * У подзадачи дела (onSwipeOutdent) полный свайп влево — «Вынести», обратный свайпу вправо.
 */
export function SwipeRow({
  id,
  label,
  surface,
  onDelete,
  confirmDelete,
  onIndent,
  onOutdent,
  onSwipeOutdent,
  onSkip,
  onLongPress,
  disabled,
  dragListeners,
  dragging = false,
  nestTarget = false,
  variant = 'default',
  children
}: SwipeRowProps) {
  const outdent = onSwipeOutdent ?? onOutdent;
  const buttons = 1 + (outdent ? 1 : 0) + (onSkip ? 1 : 0);
  const actionsWidth = ACTION_WIDTH * buttons;
  const { rootRef, x, isOpen, lifted, close, bind } = useRowGestures({
    id,
    actionsWidth,
    onIndent,
    onSwipeOutdent,
    onDelete,
    confirmDelete,
    onLongPress,
    disabled,
    externalLongPress: Boolean(dragListeners)
  });
  const indentOpacity = useTransform(x, [0, 16, 64], [0, 0.6, 1]);
  const actionsOpacity = useTransform(x, [-24, -4, 0], [1, 0.4, 0]);
  /** при полном свайпе растягивается та кнопка, которая сработает */
  const stretched = useTransform(x, (v) => Math.max(ACTION_WIDTH, -v - ACTION_WIDTH * (buttons - 1)));
  const up = lifted;

  /** обработчики жестов и dnd-kit висят на одном элементе — вызываются оба */
  const handlers: Record<string, unknown> = bind();
  if (dragListeners) {
    Object.entries(dragListeners).forEach(([name, fn]) => {
      const own = handlers[name] as ((e: React.SyntheticEvent) => void) | undefined;
      handlers[name] = (e: React.SyntheticEvent) => {
        fn(e);
        own?.(e);
      };
    });
  }

  const action = (text: string, Icon: LucideIcon, color: string, run: () => void, stretch = false) =>
  <motion.button
    type="button"
    tabIndex={isOpen ? 0 : -1}
    onClick={() => {
      close();
      run();
    }}
    style={{ width: stretch ? stretched : ACTION_WIDTH }}
    className={`flex shrink-0 flex-col items-center justify-center gap-0.5 text-center text-[12px] font-medium leading-tight text-white ${color}`}>

      <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
      <span style={{ width: ACTION_WIDTH - 12 }}>{text}</span>
    </motion.button>;


  return (
    <div
      ref={rootRef}
      className={`relative overflow-hidden rounded-xl transition-opacity duration-150 ${dragging ? 'opacity-40' : ''} ${
      nestTarget ? 'ring-2 ring-primary' : ''}`
      }>
      <motion.div
        style={{ opacity: actionsOpacity }}
        className="absolute inset-0 flex justify-end"
        aria-hidden={!isOpen}>

        {outdent ? action('Вынести', IndentDecreaseIcon, variant === 'prayer' ? 'bg-white/15' : 'bg-[#8A938C]', outdent, Boolean(onSwipeOutdent)) : null}
        {onSkip ? action('Не выполнено', XIcon, variant === 'prayer' ? 'bg-white/25' : 'bg-[#6B756E]', onSkip) : null}
        {action('Удалить', Trash2Icon, 'bg-[#D93B30]', onDelete, !onSwipeOutdent)}
      </motion.div>

      {/* слой лежит поверх кнопок: прозрачный, он не должен забирать их нажатия */}
      {onIndent ?
      <motion.div
        style={{ opacity: indentOpacity }}
        className={`pointer-events-none absolute inset-0 flex items-center justify-start pl-5 text-white ${variant === 'prayer' ? 'bg-white/25' : 'bg-primary'}`}
        aria-hidden="true">

          <span className="flex items-center gap-1.5 text-[13px] font-medium">
            <IndentIncreaseIcon className="h-4 w-4" strokeWidth={2} />
            Подзадача
          </span>
        </motion.div> :
      null}

      <motion.div
        {...handlers}
        data-row-id={id}
        aria-label={label}
        animate={{
          scale: up ? 1.02 : 1,
          boxShadow: up ? '0 10px 24px rgba(29, 33, 30, 0.14)' : '0 0 0 rgba(29, 33, 30, 0)'
        }}
        transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
        style={{ x }}
        className={`row-gesture relative ${surface}`}>

        {children}
        {nestTarget ?
        <span className="pointer-events-none absolute right-2 top-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-white">
            Сделать подзадачей
          </span> :
        null}
      </motion.div>
    </div>);

}
