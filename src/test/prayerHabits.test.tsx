import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay } from './setup';
import { wait } from './swipe';
import { normalize } from '../utils/userData';
import { computeTaskStats } from '../utils/stats';
import type { Task } from '../types';

const NEXT = '2026-11-04';
const DAILY = { kind: 'daily' };
const get = (title: string) => appState.tasks.find((t) => t.title === title)!;
const openBlock = (user: ReturnType<typeof userEvent.setup>, name: string) =>
user.click(screen.getByRole('button', { name: `Показать дела: ${name}` }));
const load = (raw: object) => normalize(JSON.parse(JSON.stringify({ prayerItemsMigrated: true, ...raw })))!;
const old = (id: string, patch: Partial<Task> = {}): Task =>
({ id, title: id, sphere: 'faith', period: 'untilDhuhr', status: 'open', prayerId: 'fajr', date: '2026-10-30', ...patch });

describe('дело в блоке намаза — каждый день', () => {
  it('создано сегодня, выполнено — завтра и через неделю в блоке и открыто; сегодня осталось выполненным', async () => {
    const user = userEvent.setup();
    const view = renderApp('/today');
    await openBlock(user, 'Фаджр');
    await user.click(screen.getByRole('button', { name: 'добавить пункт' }));
    await user.keyboard('Азкары утра{Enter}{Enter}');
    await user.click(screen.getByRole('button', { name: '+ Дуа' }));
    expect(get('Азкары утра')).toMatchObject({ prayerId: 'fajr', repeat: DAILY, date: TEST_TODAY });
    expect(get('Дуа')).toMatchObject({ repeat: DAILY, date: TEST_TODAY });
    await user.click(screen.getByRole('button', { name: 'Выполнить: Азкары утра' }));
    await wait(600);
    expect(get('Азкары утра')).toMatchObject({ status: 'open', doneDates: [TEST_TODAY] });
    const { tasks } = load({ tasks: appState.tasks });
    view.unmount();

    for (const day of [NEXT, '2026-11-10']) {
      setTestDay(day);
      const next = renderApp('/today', { tasks });
      await openBlock(user, 'Фаджр');
      expect(screen.getByRole('button', { name: 'Выполнить: Азкары утра' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Скрыть дела: Фаджр' }).textContent).toContain('0/2');
      next.unmount();
    }
    setTestDay(TEST_TODAY);
    renderApp('/today', { tasks });
    expect(screen.getByRole('button', { name: 'Показать дела: Фаджр' }).textContent).toContain('1/2');
  });

  it('привязка через меню делает ежедневным, отвязка повтор не трогает; подзадачи — так же', async () => {
    const user = userEvent.setup();
    const a = makeTask('Чтение', { sphere: 'faith' });
    renderApp('/sphere/faith', { tasks: [a, makeTask('Сура', { sphere: 'faith', parentId: a.id })] });
    const pick = async (option: string) => {
      fireEvent.contextMenu(screen.getByLabelText('Чтение'));
      await user.click(await screen.findByRole('button', { name: /Привязка к намазу/ }));
      await user.click(within(screen.getByRole('dialog', { name: 'Привязка к намазу' })).getByRole('button', { name: option }));
    };
    await pick('Иша');
    ['Чтение', 'Сура'].forEach((t) => expect(get(t)).toMatchObject({ prayerId: 'isha', repeat: DAILY, date: TEST_TODAY }));
    await pick('Без привязки');
    ['Чтение', 'Сура'].forEach((t) => {
      expect(get(t).prayerId).toBeUndefined();
      expect(get(t).repeat).toEqual(DAILY);
    });
  });

  it('экран дела и карточка: «Каждый день», поменять нельзя', async () => {
    const user = userEvent.setup();
    const habit = makeTask('Азкары', { sphere: 'faith', prayerId: 'asr', date: TEST_TODAY, repeat: { kind: 'daily' } });
    const view = renderApp(`/task/${habit.id}`, { tasks: [habit] });
    await user.click(screen.getByRole('button', { name: /^Повтор/ }));
    let sheet = screen.getByRole('dialog', { name: 'Повтор' });
    expect(within(sheet).getByRole('button', { name: /Каждый день/ })).toBeTruthy();
    expect(within(sheet).queryByRole('button', { name: /Не повторять|Каждую неделю|Настроить/ })).toBeNull();
    // отметка на экране дела — за сегодня
    expect(screen.getByRole('button', { name: 'Отметить выполненным' })).toBeTruthy();
    view.unmount();

    renderApp('/today', { tasks: [habit] });
    await openBlock(user, 'Аср');
    await user.click(screen.getByText('Азкары'));
    await user.click(screen.getByRole('button', { name: 'Повтор: Каждый день' }));
    sheet = screen.getByRole('dialog', { name: 'Повтор' });
    expect(within(sheet).queryByRole('button', { name: /Не повторять/ })).toBeNull();
  });

  it('отмеченная привычка на экране дела показана выполненной', () => {
    const habit = makeTask('Азкары', { prayerId: 'asr', date: TEST_TODAY, repeat: { kind: 'daily' }, doneDates: [TEST_TODAY] });
    renderApp(`/task/${habit.id}`, { tasks: [habit] });
    expect(screen.getByRole('button', { name: 'Отменить выполнение' })).toBeTruthy();
  });
});

describe('старые данные', () => {
  const raw = {
    tasks: [
    old('a1', { title: 'Азкары', date: '2026-10-30', status: 'done', completedOn: '2026-10-30', completedAt: '07:00' }),
    old('a2', { title: ' азкары ', date: '2026-11-01', status: 'done', completedOn: '2026-11-01', completedAt: '07:10', description: 'после салама' }),
    old('a3', { title: 'АЗКАРЫ', date: '2026-11-03' }),
    // подзадачи дублей: одинаковые склеиваются, разные переезжают
    old('s1', { title: 'Аят аль-Курси', parentId: 'a1' }),
    old('s2', { title: 'аят аль-курси', parentId: 'a2', date: '2026-11-01', status: 'done', completedOn: '2026-11-01' }),
    old('s3', { title: 'Тасбих', parentId: 'a3', date: '2026-11-03' }),
    old('other', { title: 'Азкары', prayerId: 'asr' }),
    old('cancelled', { title: 'Азкары', status: 'cancelled' }),
    old('weekly', { title: 'Аль-Кахф', prayerId: 'dhuhr', repeat: { kind: 'weekdays', days: [4] } }),
    old('longAgo', { title: 'Давно', status: 'done', completedOn: '2026-01-01' }),
    { ...old('plain', { title: 'Обычное', status: 'done', completedOn: '2026-10-30', completedAt: '10:00' }), prayerId: undefined }],

    checklists: { a1: [{ id: 'c1', title: 'Раз', done: false }], a3: [{ id: 'c2', title: 'раз', done: false }, { id: 'c3', title: 'Два', done: true }] }
  };

  it('разовые становятся ежедневными, выполненное — отметкой своего дня, дубли сводятся в самое раннее', () => {
    const snap = load(raw);
    const by = (id: string) => snap.tasks.find((t) => t.id === id);
    // было 11 дел: 10 с намазом, из них 8 стали ежедневными, 3 дубля убраны
    expect(snap.tasks.map((t) => t.id).filter((id) => !id.startsWith('ct_'))).toEqual(['a1', 's1', 's3', 'other', 'cancelled', 'weekly', 'longAgo', 'plain']);
    expect(by('a1')).toEqual({
      ...old('a1', { title: 'Азкары', description: 'после салама' }), repeat: DAILY, doneDates: ['2026-10-30', '2026-11-01']
    });
    expect(by('s1')).toMatchObject({ parentId: 'a1', repeat: DAILY, doneDates: ['2026-11-01'], status: 'open' });
    expect(by('s3')).toMatchObject({ parentId: 'a1', repeat: DAILY });
    // пункты дублей — подзадачи оставшегося дела, одинаковые склеены
    expect(snap.checklists).toEqual({});
    expect(snap.tasks.filter((t) => t.id.startsWith('ct_')).map((t) => [t.title, t.parentId, t.doneDates])).toEqual([['Раз', 'a1', undefined], ['Два', 'a1', [TEST_TODAY]]]);
    // чужой намаз, отменённое, свой повтор и дела без намаза — как были
    expect(by('other')).toMatchObject({ prayerId: 'asr', repeat: DAILY });
    expect(by('cancelled')).toEqual(raw.tasks[7]);
    expect(by('weekly')).toEqual(raw.tasks[8]);
    expect(by('longAgo')).toMatchObject({ status: 'open', repeat: DAILY });
    expect(by('longAgo')).not.toHaveProperty('doneDates');
    expect(by('plain')).toMatchObject({ status: 'done', completedOn: '2026-10-30', completedAt: '10:00' });
    expect(by('plain')?.repeat).toBeUndefined();
  });

  it('повторный запуск ничего не меняет — ни сразу, ни на следующий день', () => {
    const once = load(raw);
    expect(load(once)).toEqual(once);
    setTestDay(NEXT);
    expect(load(once).tasks).toEqual(once.tasks);
  });

  it('слетевшая привычка снова видна в блоке сегодня', async () => {
    const user = userEvent.setup();
    renderApp('/today', load({ tasks: [old('x', { title: 'Витр', date: '2026-10-20' })] }));
    await openBlock(user, 'Фаджр');
    expect(screen.getByRole('button', { name: 'Выполнить: Витр' })).toBeTruthy();
  });

  it('выполненное в прошлые дни остаётся в «Истории» и статистике', () => {
    const { tasks } = load(raw);
    const stats = computeTaskStats(tasks.filter((t) => t.id === 'a1'), 'week', TEST_TODAY);
    expect(stats.done).toBe(0);
    expect(computeTaskStats(tasks.filter((t) => t.id === 'a1'), 'week', '2026-10-30')).toMatchObject({ done: 2, cancelled: 0 });
    renderApp('/history', { tasks: tasks.filter((t) => t.id === 'a1') });
    expect(screen.getAllByText('Выполнено 1 из 1')).toHaveLength(2);
  });
});
