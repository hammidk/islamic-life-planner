import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeTask, renderApp } from './renderApp';
import { TEST_TODAY, testLive } from './setup';
import { dayHistory } from '../utils/dayHistory';
import { sortHistory } from '../utils/historyOrder';
import { buildTodayPlan } from '../utils/todayPlan';
import type { Section, Task } from '../types';

const on = (title: string, patch: Partial<Task> = {}) =>
makeTask(title, { id: title, date: TEST_TODAY, status: 'done', completedOn: TEST_TODAY, ...patch });
const ALL = { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, tahajjud: true };

const orderOf = (tasks: Task[], sections: Section[] = [], reverse = false) => {
  const plan = buildTodayPlan({
    prayers: testLive.prayers, sunrise: testLive.sunrise, tahajjud: testLive.tahajjud, now: 600, timedTasks: [], busyTasks: [], prayersDone: ALL
  })!;
  const items = dayHistory({ tasks, sections, day: TEST_TODAY, prayers: plan, dayEnd: true });
  return sortHistory(reverse ? [...items].reverse() : items, plan, tasks, sections).
  map((i) => i.kind === 'task' ? i.task.title : i.kind === 'section' ? `[${i.section.title}]` : i.kind === 'prayer' ? i.name : 'Завершение дня');
};

describe('sortHistory', () => {
  const tasks = () => [
  on('Удел', { sphere: 'rizq', order: 1, completedAt: '05:00' }),
  on('Прочее', { order: 2 }),
  on('13:00', { time: '13:00', order: 3, completedAt: '23:00' }),
  on('под 13:00', { after: 'task:13:00', order: 4 }),
  on('ночью', { time: '02:00', order: 5 }),
  on('под Фаджром 2', { after: 'prayer:fajr', order: 7 }),
  on('под Фаджром 1', { after: 'prayer:fajr', order: 6 }),
  on('азкары Фаджра', { prayerId: 'fajr', order: 99 }),
  on('в разделе', { todaySectionId: 's', order: 9 }),
  on('в верхнем', { todaySectionId: 'top', order: 10 })];

  const sections: Section[] = [
  { id: 's', sphere: 'other', title: 'После Фаджра', today: { afterId: 'prayer:fajr' } },
  { id: 'top', sphere: 'other', title: 'Наверху', today: { afterId: null } }];

  const expected = [
  '[Наверху]', 'Фаджр', 'азкары Фаджра', 'под Фаджром 1', 'под Фаджром 2', '[После Фаджра]', 'Зухр', '13:00', 'под 13:00',
  'Аср', 'Магриб', 'Иша', 'ночью', 'Тахаджуд', 'Удел', 'Прочее', 'Завершение дня'];

  it('порядок дня, а не порядок отметки', () => {
    expect(orderOf(tasks(), sections)).toEqual(expected);
    expect(orderOf(tasks(), sections, true)).toEqual(expected);
    expect(orderOf(tasks().reverse(), sections)).toEqual(expected);
  });

  it('опора ещё не выполнена — место то же; опора исчезла — дело к делам без времени, раздел в начало', () => {
    const open = [on('встреча', { time: '16:00', status: 'open' }), on('после встречи', { after: 'task:встреча' })];
    const sec: Section = { ...sections[0], today: { afterId: 'task:встреча' } };
    const list = orderOf([...open, on('в разделе', { todaySectionId: 's' })], [sec]);
    expect(list.slice(list.indexOf('Аср'), list.indexOf('Магриб') + 1)).toEqual(['Аср', 'после встречи', '[После Фаджра]', 'Магриб']);
    const gone = orderOf([on('сирота', { after: 'task:нет' }), on('в разделе', { todaySectionId: 's' })], [{ ...sec, today: { afterId: 'task:нет' } }]);
    expect(gone[0]).toBe('[После Фаджра]');
    expect(gone.slice(-2)).toEqual(['сирота', 'Завершение дня']);
  });

  it('равные места сохраняют порядок; опоры по кругу не зацикливают', () => {
    expect(orderOf([on('а', { time: '13:00', order: 1 }), on('б', { time: '13:00', order: 1 })]).filter((x) => x.length === 1)).toEqual(['а', 'б']);
    expect(orderOf([on('а', { after: 'task:б' }), on('б', { after: 'task:а' })])).toHaveLength(9);
  });
});

describe('на экране', () => {
  it('Фаджр в начале, 13:00 между Зухром и Асром, «Удел» после намазов, «Завершение дня» в конце', async () => {
    const user = userEvent.setup();
    const parent = on('13:00 дело', { time: '13:00', completedAt: '06:00' });
    const tasks = [on('Отчёт', { sphere: 'rizq', completedAt: '05:00' }), parent, on('часть', { parentId: parent.id })];
    const data = { tasks, prayersByDate: { [TEST_TODAY]: ALL }, dayEndDone: { [TEST_TODAY]: true as const } };
    const view = renderApp('/today', data);
    const block = screen.getByRole('button', { name: /История/ }).closest('section')!;
    const names = Array.from(block.querySelectorAll('[aria-label^="Отменить выполнение"]')).map((b) => b.getAttribute('aria-label')!.split(': ')[1]);
    const expected = ['Фаджр', 'Зухр', '13:00 дело', 'часть', 'Аср', 'Магриб', 'Иша', 'Тахаджуд', 'Отчёт', 'Завершение дня'];
    expect(names).toEqual(expected);
    // намазы, два дела и «Завершение дня»: подзадача отдельно не считается
    expect(block.textContent).toContain('История · 9');
    await user.click(screen.getByRole('button', { name: 'Отменить выполнение: Фаджр' }));
    view.unmount();

    renderApp('/history', data);
    const page = screen.getByRole('region', { name: 'Выполнено сегодня' });
    expect(Array.from(page.querySelectorAll('.truncate')).map((e) => e.textContent)).toEqual(expected);
  });
});
