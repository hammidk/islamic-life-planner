import { useState } from 'react';
import { FolderPlusIcon } from 'lucide-react';
import { isSubmitEnter } from '../../utils/keyboard';

interface NewSectionProps {
  onCreate: (title: string) => void;
  label?: string;
  /** dashed — пунктирная кнопка во всю ширину («Сегодня») */
  variant?: 'text' | 'dashed';
}

/** Кнопка «Новый раздел» и поле названия: Enter создаёт, пустое название закрывает поле */
export function NewSection({ onCreate, label = 'Новый раздел', variant = 'text' }: NewSectionProps) {
  const [title, setTitle] = useState<string | null>(null);

  const create = () => {
    const name = title?.trim();
    if (name) onCreate(name);
    setTitle(null);
  };

  if (title === null) {
    return (
      <button
        type="button"
        onClick={() => setTitle('')}
        className={
        variant === 'dashed' ?
        'mt-5 flex w-full items-center justify-center gap-1.5 rounded-card border border-dashed border-line py-3.5 text-[13.5px] text-muted transition-colors duration-150 ease-out hover:border-primary/40 hover:text-primary' :
        'mb-4 flex items-center gap-1.5 px-1 text-[13.5px] font-medium text-primary'
        }>

        <FolderPlusIcon className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
        {label}
      </button>);

  }

  return (
    <div className={`${variant === 'dashed' ? 'mt-5' : 'mb-4'} flex items-center gap-2 rounded-card border border-primary/40 bg-surface px-4 py-2.5 shadow-card`}>
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (isSubmitEnter(e)) {
            e.preventDefault();
            create();
          }
          if (e.key === 'Escape') setTitle(null);
        }}
        enterKeyHint="done"
        placeholder={variant === 'dashed' ? 'Например, «Утренние привычки»' : 'Название раздела, например «Ремонт»'}
        aria-label="Название раздела"
        className="min-w-0 flex-1 bg-transparent text-[16px] text-ink placeholder:text-muted/80 focus:outline-none" />

      <button type="button" onClick={() => setTitle(null)} className="shrink-0 px-1 text-[13.5px] text-muted">
        Отмена
      </button>
      <button
        type="button"
        onClick={create}
        disabled={!title.trim()}
        className="shrink-0 rounded-full bg-primary px-3.5 py-1.5 text-[13.5px] font-medium text-white disabled:opacity-40">

        Создать
      </button>
    </div>);

}
