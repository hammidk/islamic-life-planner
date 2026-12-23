import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY } from './setup';
import { wait } from './swipe';
import { patchWithChildren, setDoneWithChildren } from '../utils/taskFamily';
import type { Task } from '../types';

const DAY = '2026-11-05';
const DAILY = { kind: 'daily' as const };
const get = (title: string) => appState.tasks.find((t) => t.title === title)!;
const on = (title: string, patch: Partial<Task> = {}) => makeTask(title, { id: title, ...patch });
const of = (list: Task[], id: string) => list.find((t) => t.id === id)!;

describe('setDoneWithChildren', () => {
  const family = () => [
  on('дело', { date: DAY }),
  on('разовая', { parentId: 'дело' }),
  on('ежедневная', { parentId: 'дело', repeat: DAILY, doneDates: ['2026-11-01'] }),
  on('отменённая', { parentId: 'дело', status: 'cancelled' }),
  on('чужое')];

  it('обычное дело на выбранный день: каждая подзадача — по своему типу, отменённая не трогается', () => {
    const list = family();
    const done = setDoneWithChildren(list, 'дело', true, DAY, '12:00');
    ['дело', 'разовая'].forEach((id) => expect(of(done, id)).toMatchObject({ status: 'done', completedOn: DAY, completedAt: '12:00' }));
    expect(of(done, 'ежедневная')).toMatchObject({ status: 'open', doneDates: ['2026-11-01', DAY] });
    expect(of(done, 'отменённая')).toEqual(list[3]);
    expect(of(done, 'чужое')).toBe(list[4]);

    const back = setDoneWithChildren(done, 'дело', false, DAY, '12:01');
    ['дело', 'разовая'].forEach((id) => {
      expect(of(back, id).status).toBe('open');
      expect(of(back, id).completedOn).toBeUndefined();
    });
    expect(of(back, 'ежедневная').doneDates).toEqual(['2026-11-01']);
    expect(of(back, 'отменённая').status).toBe('cancelled');
  });

  it('повторяющееся дело: только этот день; уже выполненная подзадача сохраняет свою отметку', () => {
    const list = [on('дело', { repeat: DAILY }), on('раньше', { parentId: 'дело', status: 'done', completedOn: '2026-11-01', completedAt: '08:00' })];
    const done = setDoneWithChildren(list, 'дело', true, TEST_TODAY, '12:00');
    expect(of(done, 'дело')).toMatchObject({ status: 'open', doneDates: [TEST_TODAY] });
    expect(of(done, 'раньше')).toMatchObject({ completedOn: '2026-11-01', completedAt: '08:00' });
  });

  it('отметка подзадачи не меняет ни родителя, ни соседей', () => {
    const list = family();
    const done = setDoneWithChildren(list, 'разовая', true, DAY, '12:00');
    expect(done.filter((t, i) => t !== list[i]).map((t) => t.id)).toEqual(['разовая']);
  });
});

describe('перенос дела забирает подзадачи', () => {
  const list = () => [
  on('дело', { sphere: 'rizq', sectionId: 's1', date: TEST_TODAY }),
  on('а', { parentId: 'дело', sphere: 'rizq', sectionId: 's1', date: TEST_TODAY }),
  on('готово', { parentId: 'дело', sphere: 'rizq', sectionId: 's1', date: TEST_TODAY, status: 'done', completedOn: TEST_TODAY }),
  on('чужое', { sphere: 'rizq', sectionId: 's1' })];

  it.each([
  ['сфера', { sphere: 'health', sectionId: undefined }],
  ['раздел', { sectionId: 's2' }],
  ['намаз', { prayerId: 'asr' as const }],
  ['место на «Сегодня»', { after: 'prayer:dhuhr' }]] as [string, Partial<Task>][])('%s', (_n, patch) => {
    const next = patchWithChildren(list(), 'дело', patch, TEST_TODAY);
    ['дело', 'а', 'готово'].forEach((id) => expect(of(next, id)).toMatchObject(patch));
    expect(of(next, 'чужое')).toMatchObject({ sphere: 'rizq', sectionId: 's1' });
  });

  it('дата: едут невыполненные; снятие даты — тоже; правка названия подзадачи не трогает', () => {
    const moved = patchWithChildren(list(), 'дело', { date: DAY }, TEST_TODAY);
    expect(of(moved, 'а').date).toBe(DAY);
    expect(of(moved, 'готово').date).toBe(TEST_TODAY);
    expect(of(patchWithChildren(moved, 'дело', { date: undefined }, TEST_TODAY), 'а').date).toBeUndefined();
    const before = list();
    expect(patchWithChildren(before, 'дело', { title: 'новое', date: TEST_TODAY }, TEST_TODAY)[1]).toBe(before[1]);
  });

  it('время: подзадача без времени держится под делом; время убрали — снова у прежней опоры', () => {
    const timed = patchWithChildren(list(), 'дело', { time: '16:00' }, TEST_TODAY);
    expect(of(timed, 'а').after).toBe('task:дело');
    expect(of(patchWithChildren(timed, 'дело', { time: undefined }, TEST_TODAY), 'а').after).toBeUndefined();
  });
});

describe('на экране', () => {
  const tasks = () => {
    const parent = makeTask('Дело', { date: TEST_TODAY });
    return [parent, ...['Раз', 'Два'].map((t) => makeTask(t, { parentId: parent.id, date: TEST_TODAY }))];
  };

  it('отметили дело — подзадачи выполнены и стоят под ним в «Истории»; сняли — всё вернулось', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: tasks() });
    await user.click(screen.getByRole('button', { name: 'Выполнить: Дело' }));
    // галочки видны сразу у всех троих, до исчезновения
    expect(screen.getAllByRole('button', { name: /^Отменить выполнение/ })).toHaveLength(3);
    await wait(600);
    ['Дело', 'Раз', 'Два'].forEach((t) => expect(get(t)).toMatchObject({ status: 'done', completedOn: TEST_TODAY }));
    const history = screen.getByRole('button', { name: /История/ });
    await user.click(history);
    const block = history.closest('section')!;
    expect(block.textContent).not.toContain('↳');
    // подзадачи — внутри списка с отступом под делом
    const nested = within(block).getByLabelText('Раз').closest('.border-l')!;
    expect(within(nested as HTMLElement).getByLabelText('Два')).toBeTruthy();
    expect(within(nested as HTMLElement).queryByLabelText('Дело')).toBeNull();
    await user.click(within(block).getByRole('button', { name: 'Отменить выполнение: Дело' }));
    ['Дело', 'Раз', 'Два'].forEach((t) => expect(get(t).status).toBe('open'));
  });

  it('отметили одну подзадачу — дело и вторая открыты', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: tasks() });
    await user.click(screen.getByRole('button', { name: 'Выполнить: Раз' }));
    await wait(600);
    expect(['Дело', 'Раз', 'Два'].map((t) => get(t).status)).toEqual(['open', 'done', 'open']);
  });

  it('меню «Отметить как завершённое» — тоже с подзадачами, за открытый день', async () => {
    const user = userEvent.setup();
    const parent = makeTask('Дело', { date: DAY, repeat: DAILY });
    renderApp(`/day/${DAY}`, { tasks: [parent, makeTask('Раз', { parentId: parent.id, date: DAY, repeat: DAILY })] });
    fireEvent.contextMenu(screen.getByLabelText('Дело'));
    await user.click(await screen.findByRole('button', { name: 'Отметить как завершённое' }));
    ['Дело', 'Раз'].forEach((t) => expect(get(t).doneDates).toEqual([DAY]));
  });

  it('меню «Переместить в список»: подзадачи едут вместе', async () => {
    const user = userEvent.setup();
    renderApp('/sphere/other', { tasks: tasks() });
    fireEvent.contextMenu(screen.getByLabelText('Дело'));
    await user.click(await screen.findByRole('button', { name: /Переместить в список/ }));
    await user.click(within(screen.getByRole('dialog', { name: 'Переместить в список' })).getByRole('button', { name: 'Здоровье' }));
    expect(['Дело', 'Раз', 'Два'].map((t) => get(t).sphere)).toEqual(['health', 'health', 'health']);
    expect(get('Раз').parentId).toBe(get('Дело').id);
  });

  it('страница «История»: подзадачи под делом', () => {
    const list = tasks().map((t) => ({ ...t, status: 'done' as const, completedOn: TEST_TODAY, completedAt: t.title === 'Дело' ? '09:00' : '10:00' }));
    renderApp('/history', { tasks: list });
    const names = screen.getAllByRole('button').map((b) => b.textContent).filter((t) => /Дело|Раз|Два/.test(t ?? ''));
    expect(names.map((n) => n?.replace(/\d.*/, ''))).toEqual(['Дело', 'Раз', 'Два']);
    expect(screen.getByRole('button', { name: /Раз/ }).className).toContain('pl-11');
  });
});
