import { describe, expect, it } from 'vitest';
import { makeTask, renderApp } from './renderApp';
import { screen } from '@testing-library/react';

const sections = [{ id: 's1', sphere: 'rizq', title: 'Работа' }, { id: 's2', sphere: 'rizq', title: 'Ремонт' }];
const rows = () => Array.from(document.querySelectorAll('[data-row-id]')).map((el) => el.getAttribute('aria-label'));
// без раздела — раньше всех по порядку, но на экране всё равно ниже разделов
const tasks = () => [
makeTask('Без раздела', { sphere: 'rizq' }),
makeTask('Краска', { sphere: 'rizq', sectionId: 's2' }),
makeTask('Отчёт', { sphere: 'rizq', sectionId: 's1' })];


describe('сначала разделы, ниже дела без раздела', () => {
  it('экран сферы', () => {
    renderApp('/sphere/rizq', { sections, tasks: tasks() });
    expect(rows()).toEqual(['Отчёт', 'Краска', 'Без раздела']);
    const add = Array.from(document.querySelectorAll('input[aria-label]')).map((el) => el.getAttribute('aria-label'));
    expect(add.filter((l) => l?.startsWith('Д'))).toEqual(['Дело в «Работа»', 'Дело в «Ремонт»', 'Добавить дело']);
  });

  it('«Удел» на «Сегодня»', () => {
    renderApp('/today', { sections, tasks: tasks().map((t) => ({ ...t, todayBlock: 'rizq' as const })) });
    expect(rows()).toEqual(['Отчёт', 'Краска', 'Без раздела']);
  });

  it('разделов нет — как раньше: один блок без заголовка', () => {
    renderApp('/sphere/rizq', { tasks: [makeTask('Дело', { sphere: 'rizq' })] });
    expect(rows()).toEqual(['Дело']);
    expect(screen.getByRole('textbox', { name: 'Добавить дело' })).toBeTruthy();
  });

  it('пользовательская сфера: раздел сверху, даже пустой', () => {
    renderApp('/sphere/c_x', {
      customSpheres: [{ id: 'c_x', name: 'Своя', icon: 'star' as never, color: 'green' as never, order: 1, createdAt: '2026-01-01' }],
      sections: [{ id: 's9', sphere: 'c_x', title: 'Пустой' }],
      tasks: [makeTask('Дело', { sphere: 'c_x' })]
    });
    const title = screen.getByRole('button', { name: /Пустой/ });
    expect(title.compareDocumentPosition(screen.getByLabelText('Дело')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
