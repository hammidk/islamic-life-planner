import React from 'react';
import { motion, useTransform } from 'framer-motion';
import { IndentIncreaseIcon, IndentDecreaseIcon, Trash2Icon } from 'lucide-react';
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
  /** подзадача дела: свайп влево сразу выносит её, кнопок нет (удаление — в меню) */
  onSwipeOutdent?: () => void;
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
 * Строка дела с жестами (useRowGestures): влево — «Удалить» (и «Вынести» у подзадачи),
 * полный свайп удаляет; вправо — «Подзадача»; долгое нажатие — меню.
 * У подзадачи дела (onSwipeOutdent) свайп влево — «Вынести», обратный свайпу вправо.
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
  onLongPress,
  disabled,
  dragListeners,
  dragging = false,
  nestTarget = false,
  variant = 'default',
  children
}: SwipeRowProps) {
  const actionsWidth = ACTION_WIDTH * (onOutdent ? 2 : 1);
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
  /** «Удалить» растягивается при полном свайпе */
  const deleteWidth = useTransform(x, (v) => Math.max(ACTION_WIDTH, -v - (onOutdent ? ACTION_WIDTH : 0)));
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

  return (
    <div
      ref={rootRef}
      className={`relative overflow-hidden rounded-xl transition-opacity duration-150 ${dragging ? 'opacity-40' : ''} ${
      nestTarget ? 'ring-2 ring-primary' : ''}`
      }>
      {onSwipeOutdent ?
      <motion.div
        style={{ opacity: actionsOpacity }}
        className={`absolute inset-0 flex items-center justify-end pr-5 text-white ${variant === 'prayer' ? 'bg-white/25' : 'bg-[#8A938C]'}`}
        aria-hidden="true">

          <span className="flex items-center gap-1.5 text-[13px] font-medium">
            Вынести
            <IndentDecreaseIcon className="h-4 w-4" strokeWidth={2} />
          </span>
        </motion.div> :

      <motion.div
        style={{ opacity: actionsOpacity }}
        className="absolute inset-0 flex justify-end"
        aria-hidden={!isOpen}>

        {onOutdent ?
        <button
          type="button"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => {
            close();
            onOutdent();
          }}
          style={{ width: ACTION_WIDTH }}
          className="flex shrink-0 flex-col items-center justify-center gap-0.5 bg-[#8A938C] text-[12px] font-medium text-white">

            <IndentDecreaseIcon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Вынести
          </button> :
        null}
        <motion.button
          type="button"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => {
            close();
            onDelete();
          }}
          style={{ width: deleteWidth }}
          className="flex shrink-0 flex-col items-center justify-center gap-0.5 bg-[#D93B30] text-[12px] font-medium text-white">

          <Trash2Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          Удалить
        </motion.button>
      </motion.div>
      }

      {onIndent ?
      <motion.div
        style={{ opacity: indentOpacity }}
        className={`absolute inset-0 flex items-center justify-start pl-5 text-white ${variant === 'prayer' ? 'bg-white/25' : 'bg-primary'}`}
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
