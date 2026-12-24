import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY } from './setup';
import { swipe } from './swipe';
import { normalize } from '../utils/userData';
import type { Task } from '../types';

const DAILY = { kind: 'daily' as const };
const item = (id: string, patch: object = {}) => ({ id, title: id, done: false, ...patch });
const task = (id: string, patch: Partial<Task> = {}): Task => ({ id, title: id, sphere: 'health', period: 'untilDhuhr', status: 'open', order: 1, ...patch });
const load = (raw: object) => normalize(JSON.parse(JSON.stringify({ prayerItemsMigrated: true, ...raw })))!;
const childrenOf = (tasks: Task[], id: string) => tasks.filter((t) => t.parentId === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

describe('пункты дел превращаются в подзадачи', () => {
  it('обычное дело: сфера, раздел, место на «Сегодня», дата — как у дела; отметка и заметка целы', () => {
    const snap = load({
      sections: [{ id: 's', sphere: 'health', title: 'Спорт' }],
      tasks: [task('дело', { sectionId: 's', todayBlock: 'other', date: TEST_TODAY }), task('была', { parentId: 'дело', order: 5 }), task('ниже', { order: 2 })],
      checklists: { дело: [item('раз', { done: true, note: 'заметка' }), item('два')] }
    });
    const kids = childrenOf(snap.tasks, 'дело');
    expect(kids.map((t) => [t.title, t.status])).toEqual([['была', 'open'], ['раз', 'done'], ['два', 'open']]);
    kids.slice(1).forEach((t) => expect(t).toMatchObject({ sphere: 'health', sectionId: 's', todayBlock: 'other', date: TEST_TODAY }));
    expect(kids[1].description).toBe('заметка');
    expect(snap.checklists).toEqual({});
  });

  it('повторяющееся: повтор как у дела, отмеченное — сегодняшней отметкой', () => {
    const snap = load({ tasks: [task('дело', { repeat: DAILY, date: '2026-10-01' })], checklists: { дело: [item('раз', { done: true }), item('два')] } });
    const [one, two] = childrenOf(snap.tasks, 'дело');
    expect(one).toMatchObject({ repeat: DAILY, date: '2026-10-01', status: 'open', doneDates: [TEST_TODAY] });
    expect(two).toMatchObject({ repeat: DAILY, status: 'open' });
    expect(two.doneDates).toBeUndefined();
  });

  it('вложенные пункты и пункты подзадачи — один уровень', () => {
    const snap = load({
      tasks: [task('дело'), task('под', { parentId: 'дело', order: 2 }), task('под-2', { parentId: 'дело', order: 3 })],
      checklists: { дело: [item('а'), item('а1', { parentId: 'а' })], под: [item('б'), item('б1', { parentId: 'б' })] }
    });
    expect(childrenOf(snap.tasks, 'дело').map((t) => t.title)).toEqual(['под', 'б', 'б1', 'под-2', 'а', 'а1']);
    expect(snap.tasks.filter((t) => t.parentId && t.parentId !== 'дело')).toEqual([]);
  });

  it('повторный запуск ничего не меняет; пункты намаза и потерянного дела не тронуты', () => {
    const raw = {
      tasks: [task('дело', { date: TEST_TODAY }), task('привычка', { prayerId: 'fajr', sphere: 'faith', repeat: DAILY, date: TEST_TODAY })],
      checklists: { дело: [item('раз', { done: true }), item('два'), item('пусто', { title: ' ' })], привычка: [item('три')], fajr: [item('старый')], нет: [item('чужой')] }
    };
    const once = load(raw);
    expect(once.checklists).toEqual({ fajr: [item('старый')], нет: [item('чужой')] });
    expect(childrenOf(once.tasks, 'привычка')[0]).toMatchObject({ title: 'три', prayerId: 'fajr', repeat: DAILY });
    expect(load(once)).toEqual(once);
    // пункты вернулись со старой копией — подзадачи не задваиваются
    expect(load({ ...once, checklists: raw.checklists }).tasks).toEqual(once.tasks);
  });

  it('дело уже выполнено — неотмеченный пункт не становится новым открытым делом', () => {
    const snap = load({ tasks: [task('дело', { status: 'done', completedOn: '2026-10-30', date: TEST_TODAY })], checklists: { дело: [item('раз', { done: true }), item('два')] } });
    const [one, two] = childrenOf(snap.tasks, 'дело');
    expect(one).toMatchObject({ status: 'done', completedOn: '2026-10-30' });
    expect(two).toMatchObject({ status: 'open', skippedDates: ['2026-10-30'] });
  });
});

const family = (patch: Partial<Task> = {}) => [
makeTask('Уборка', { id: 'u', sphere: 'health', date: TEST_TODAY, time: '16:00', ...patch }),
...['Кухня', 'Окна', 'Полы'].map((t) => makeTask(t, { id: t, parentId: 'u', sphere: 'health', date: TEST_TODAY }))];

const rows = () => Array.from(document.querySelectorAll('[data-row-id]')).map((r) => r.getAttribute('aria-label'));

describe('стрелка подзадач', () => {
  it.each(['/today', '/sphere/health', `/day/${TEST_TODAY}`])('%s: по умолчанию развёрнуто, прячет и показывает, запоминается', async (route) => {
    const user = userEvent.setup();
    const tasks = family();
    tasks[1].status = 'done';
    tasks[1].completedOn = TEST_TODAY;
    const view = renderApp(route, { tasks });
    expect(rows()).toEqual(expect.arrayContaining(['Уборка', 'Окна', 'Полы']));
    // внизу подзадач — «Добавить подзадачу»
    const add = screen.getByRole('button', { name: 'Добавить подзадачу' });
    expect(document.querySelector('[data-row-id="Полы"]')!.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скрыть подзадачи: Уборка' }));
    expect(rows()).toEqual(['Уборка']);
    expect(screen.queryByRole('button', { name: 'Добавить подзадачу' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Показать подзадачи: Уборка' }).textContent).toBe('1/3');
    view.unmount();
    renderApp(route, { tasks });
    expect(rows()).toEqual(['Уборка']);
    await user.click(screen.getByRole('button', { name: 'Показать подзадачи: Уборка' }));
    expect(rows()).toContain('Полы');
  });

  it('без подзадач стрелки нет; вложили свайпом — подзадача видна, вынесли — стрелки снова нет', async () => {
    renderApp('/today', { tasks: [makeTask('Раз', { date: TEST_TODAY, time: '11:00' }), makeTask('Два', { date: TEST_TODAY, time: '12:00' })] });
    const arrow = () => screen.queryByRole('button', { name: /подзадачи: Раз/ });
    expect(arrow()).toBeNull();
    await swipe('Два', 90);
    expect(arrow()).not.toBeNull();
    expect(rows()).toEqual(['Раз', 'Два']);
  });

  it.each([
  ['/today', {}],
  ['/today', { repeat: DAILY, date: '2026-10-01' }],
  ['/today', { time: undefined, date: undefined, sphere: 'other', todayBlock: 'other' as const }],
  ['/sphere/health', { date: undefined, time: undefined }]])(
    '%s %o: «Добавить подзадачу» — цепочка Enter, все под тем же делом и на экране', async (route, patch) => {
      const user = userEvent.setup();
      const [parent, kid] = family(patch);
      renderApp(route, { tasks: [parent, { ...kid, ...patch, time: undefined }] });
      await user.click(screen.getByRole('button', { name: 'Добавить подзадачу' }));
      expect(document.activeElement!.closest('[data-inline-create]')).not.toBeNull();
      await user.keyboard('Раз{Enter}Два{Enter}{Enter}');
      expect(appState.tasks.filter((t) => t.parentId === 'u').map((t) => t.title).sort()).toEqual(['Два', 'Кухня', 'Раз']);
      expect(rows()).toEqual(['Уборка', 'Кухня', 'Раз', 'Два']);
      expect(document.querySelector('[data-inline-create]')).toBeNull();
    });
});

describe('«Добавить пункт»', () => {
  it('у дела его нет ни в строке, ни в карточке, ни в «Подробно»; в блоке намаза — есть', async () => {
    const user = userEvent.setup();
    const tasks = family();
    let view = renderApp('/today', { tasks });
    expect(screen.queryByText(/добавить пункт/i)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Показать дела: Аср' }));
    expect(screen.getByRole('button', { name: 'добавить пункт' })).toBeTruthy();
    view.unmount();
    view = renderApp('/task/u', { tasks });
    expect(screen.queryByText(/добавить пункт|подпункты/i)).toBeNull();
    view.unmount();
    renderApp('/');
    await user.click(screen.getByRole('button', { name: 'Создать задачу' }));
    await user.click(screen.getByRole('button', { name: 'Подробно' }));
    const dialog = screen.getByRole('dialog', { name: 'Подробно' });
    expect(within(dialog).queryByText(/подпункты/i)).toBeNull();
    expect(within(dialog).queryByPlaceholderText('Добавить пункт')).toBeNull();
  });
});
