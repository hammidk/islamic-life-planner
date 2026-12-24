import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY } from './setup';
import { dayHistory } from '../utils/dayHistory';
import type { Task } from '../types';

const DAILY = { kind: 'daily' as const };
const habit = (id: string, patch: Partial<Task> = {}) =>
makeTask(id, { id, sphere: 'faith', prayerId: 'fajr', date: '2026-10-01', repeat: DAILY, doneDates: [TEST_TODAY], ...patch });
const undoNames = (root: HTMLElement) =>
Array.from(root.querySelectorAll('[aria-label^="Отменить выполнение"]')).map((b) => b.getAttribute('aria-label')!.split(': ')[1]);

const open = async () => {
  const user = userEvent.setup();
  const toggle = screen.getByRole('button', { name: /История/ });
  if (toggle.getAttribute('aria-expanded') === 'false') await user.click(toggle);
  return { user, block: toggle.closest('section')!, count: () => screen.getByRole('button', { name: /История/ }).textContent };
};
const group = (name: string) => screen.getByRole('group', { name: `Намаз «${name}»` });

const data = (fajr: boolean) => ({
  tasks: [
  habit('Азкары'), habit('Сунна'), habit('Аят', { parentId: 'Азкары' }), habit('Коран', { doneDates: undefined }),
  makeTask('Рано', { id: 'Рано', sphere: 'health', date: TEST_TODAY, time: '07:00', status: 'done', completedOn: TEST_TODAY })],

  prayersByDate: { [TEST_TODAY]: { fajr, dhuhr: true } },
  dayEndDone: { [TEST_TODAY]: true as const }
});

describe('«История»: привычки под своим намазом', () => {
  it('Фаджр отмечен: группа первая, привычки и их подзадачи внутри, счётчик считает её одной', async () => {
    renderApp('/today', data(true));
    const { block, count } = await open();
    expect(undoNames(block)).toEqual(['Фаджр', 'Азкары', 'Аят', 'Сунна', 'Рано', 'Зухр', 'Завершение дня']);
    expect(undoNames(group('Фаджр'))).toEqual(['Фаджр', 'Азкары', 'Аят', 'Сунна']);
    // Фаджр с привычками, «Рано», Зухр, «Завершение дня»
    expect(count()).toContain('История · 4');
    // подписи намаза у привычки нет: он уже в заголовке
    expect(within(group('Фаджр')).getAllByText(/Фаджр/)).toHaveLength(1);
  });

  it('Фаджр не отмечен: он стоит заголовком без отметки', async () => {
    renderApp('/today', data(false));
    const { count } = await open();
    expect(undoNames(group('Фаджр'))).toEqual(['Азкары', 'Аят', 'Сунна']);
    expect(group('Фаджр').textContent).toContain('06:18 Фаджр');
    expect(count()).toContain('История · 4');
  });

  it('сняли привычку — вернулась в блок намаза; сняли намаз — привычки остались выполненными', async () => {
    renderApp('/today', data(true));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Отменить выполнение: Фаджр' }));
    expect(undoNames(group('Фаджр'))).toEqual(['Азкары', 'Аят', 'Сунна']);
    expect(appState.tasks.filter((t) => t.doneDates?.includes(TEST_TODAY)).map((t) => t.id)).toEqual(['Азкары', 'Сунна', 'Аят']);
    await user.click(within(group('Фаджр')).getByRole('button', { name: 'Отменить выполнение: Сунна' }));
    expect(undoNames(group('Фаджр'))).toEqual(['Азкары', 'Аят']);
    await user.click(screen.getByRole('button', { name: 'Показать дела: Фаджр' }));
    expect(screen.getByRole('button', { name: 'Выполнить: Сунна' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Скрыть дела: Фаджр' }).textContent).toContain('2/4');
  });

  it('страница «История»: тот же порядок и вложенность', () => {
    renderApp('/history', data(false));
    const page = screen.getByRole('region', { name: 'Выполнено сегодня' });
    expect(Array.from(page.querySelectorAll('.truncate')).map((e) => e.textContent)).toEqual(
      ['Фаджр', 'Азкары', 'Аят', 'Сунна', 'Рано', 'Зухр', 'Завершение дня']);
    expect(within(page).getByRole('button', { name: /Азкары/ }).className).toContain('pl-11');
  });

  it('времена намазов неизвестны — группа всё равно есть; у намаза без привычек и отметки её нет', () => {
    const items = dayHistory({ tasks: data(false).tasks, sections: [], day: TEST_TODAY, prayers: [], dayEnd: false });
    expect(items.map((i) => i.kind === 'prayer' ? [i.name, i.done, i.tasks.map((t) => t.id)] : i.kind)).toEqual([['Фаджр', false, ['Азкары', 'Аят', 'Сунна']], 'task']);
  });
});
