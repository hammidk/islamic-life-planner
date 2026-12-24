import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay } from './setup';
import { swipe, swipeAnd, swipeButtons } from './swipe';
import { patchWithChildren, setDoneWithChildren, setSkippedWithChildren } from '../utils/taskFamily';
import { isDoneOn, isOpenOn, isSkippedOn } from '../utils/occurrence';
import { computeTaskStats } from '../utils/stats';
import { normalize } from '../utils/userData';
import type { Section, Task } from '../types';

const NEXT = '2026-11-04';
const DAILY = { kind: 'daily' as const };
const get = (title: string) => appState.tasks.find((t) => t.title === title)!;
const on = (title: string, patch: Partial<Task> = {}) => makeTask(title, { id: title, ...patch });
const of = (list: Task[], id: string) => list.find((t) => t.id === id)!;
const texts = (title: string) => swipeButtons(title).map((b) => b.textContent);
const history = () => screen.getByRole('button', { name: /История/ }).closest('section')!;
const historyNames = () => Array.from(history().querySelectorAll('[aria-label^="Отменить выполнение"], [aria-label^="Вернуть дело"]')).map((b) => b.getAttribute('aria-label'));

describe('кнопки свайпа', () => {
  const pair = () => {
    const a = makeTask('Дело', { sphere: 'rizq' });
    return [a, makeTask('Подзадача', { sphere: 'rizq', parentId: a.id }), makeTask('Другое', { sphere: 'rizq' })];
  };

  it('короткий: две кнопки, у подзадачи три; ничего не сделано, пока не нажали', async () => {
    renderApp('/sphere/rizq', { tasks: pair() });
    await swipe('Другое', -90);
    expect(texts('Другое')).toEqual(['Не выполнено', 'Удалить']);
    await swipe('Подзадача', -90);
    expect(texts('Подзадача')).toEqual(['Вынести', 'Не выполнено', 'Удалить']);
    expect(texts('Другое')).toEqual([]);
    expect(appState.tasks).toHaveLength(3);
    expect(get('Подзадача').parentId).toBe(get('Дело').id);
  });

  it('длинный: дело удаляет сразу, подзадачу выносит; «Удалить» у подзадачи — кнопкой', async () => {
    renderApp('/sphere/rizq', { tasks: pair() });
    await swipe('Другое', -260);
    expect(appState.tasks.map((t) => t.title)).toEqual(['Дело', 'Подзадача']);
    await swipe('Подзадача', -260);
    expect(get('Подзадача').parentId).toBeUndefined();
    await swipe('Подзадача', 90);
    await swipeAnd('Подзадача', 'Удалить');
    expect(appState.tasks.map((t) => t.title)).toEqual(['Дело']);
  });

  it('слой «Подзадача» лежит поверх кнопок и не забирает их нажатия', async () => {
    renderApp('/sphere/rizq', { tasks: pair() });
    await swipe('Другое', -90);
    // jsdom не считает наложение, поэтому проверяем сам признак
    const layers = Array.from(swipeButtons('Другое')[0].parentElement!.parentElement!.children).slice(1, -1);
    expect(layers.length).toBeGreaterThan(0);
    layers.forEach((l) => expect(l.className).toContain('pointer-events-none'));
  });

  it('блок намаза: та же кнопка в цвет блока; у пунктов чек-листа её нет', async () => {
    const user = userEvent.setup();
    const habit = makeTask('Азкары', { prayerId: 'asr', date: TEST_TODAY, repeat: DAILY });
    const task = makeTask('С пунктом', { date: TEST_TODAY });
    renderApp('/today', { tasks: [habit, task], checklists: { [task.id]: [{ id: 'c', title: 'Пункт', done: false }] } });
    await user.click(screen.getByRole('button', { name: 'Показать дела: Аср' }));
    await swipe('Азкары', -90);
    const skip = swipeButtons('Азкары').find((b) => b.textContent === 'Не выполнено')!;
    expect(skip.className).toContain('bg-white/25');
    await user.click(skip);
    expect(get('Азкары').skippedDates).toEqual([TEST_TODAY]);
    expect(screen.queryByRole('button', { name: 'Выполнить: Азкары' })).toBeNull();
    // не засчитано как сделанное
    expect(screen.getByRole('button', { name: 'Скрыть дела: Аср' }).textContent).toContain('0/1');

    await user.click(screen.getAllByRole('button', { name: 'Показать пункты' })[0]);
    await swipe('Пункт', -90);
    expect(texts('Пункт')).toEqual(['Удалить']);
  });
});

describe('«Не выполнено» на «Сегодня»', () => {
  it('обычное дело: в «Историю» с ✕ на место по времени, тап возвращает; назавтра не всплывает', async () => {
    const user = userEvent.setup();
    const tasks = [
    makeTask('Встреча', { date: TEST_TODAY, time: '13:00' }), makeTask('Хлеб', { todayBlock: 'other' }),
    makeTask('Сделано', { date: TEST_TODAY, time: '16:00', status: 'done', completedOn: TEST_TODAY })];
    const view = renderApp('/today', { tasks, prayersByDate: { [TEST_TODAY]: { dhuhr: true, asr: true } } });
    await swipeAnd('Встреча', 'Не выполнено');
    await swipeAnd('Хлеб', 'Не выполнено');
    expect(screen.queryByLabelText('Встреча')).toBeNull();
    expect(screen.queryByLabelText('Хлеб')).toBeNull();
    expect(get('Встреча')).toMatchObject({ status: 'open', skippedDates: [TEST_TODAY] });
    await user.click(screen.getByRole('button', { name: /История/ }));
    expect(historyNames()).toEqual([
    'Отменить выполнение: Зухр', 'Вернуть дело: Встреча', 'Отменить выполнение: Аср', 'Отменить выполнение: Сделано', 'Вернуть дело: Хлеб']);
    const row = screen.getByLabelText('Встреча');
    expect(row.textContent).toContain('не выполнено');
    expect(row.querySelector('svg.lucide-x')).toBeTruthy();
    expect(row.querySelector('.line-through')).toBeNull();

    await user.click(within(row).getByRole('button', { name: 'Вернуть дело: Встреча' }));
    expect(get('Встреча')).not.toHaveProperty('skippedDates');
    expect(within(history()).queryByLabelText('Встреча')).toBeNull();
    expect(screen.getByRole('button', { name: 'Выполнить: Встреча' })).toBeTruthy();

    const saved = appState.tasks;
    view.unmount();
    setTestDay(NEXT);
    renderApp('/today', { tasks: saved });
    expect(screen.queryByLabelText('Хлеб')).toBeNull();
    expect(screen.queryByRole('button', { name: /История/ })).toBeNull();
  });

  it('повторяющееся: сегодня пропущено, завтра снова открыто', async () => {
    const view = renderApp('/today', { tasks: [makeTask('Зал', { date: '2026-10-01', time: '18:00', repeat: DAILY })] });
    await swipeAnd('Зал', 'Не выполнено');
    expect(screen.queryByLabelText('Зал')).toBeNull();
    const saved = appState.tasks;
    expect(saved[0].skippedDates).toEqual([TEST_TODAY]);
    view.unmount();
    setTestDay(NEXT);
    renderApp('/today', { tasks: saved });
    expect(screen.getByRole('button', { name: 'Выполнить: Зал' })).toBeTruthy();
  });

  it('дело с подзадачами пропускается целиком и целиком возвращается; пропуск одной подзадачи дело не трогает', async () => {
    const user = userEvent.setup();
    const parent = makeTask('Дело', { date: TEST_TODAY });
    renderApp('/today', { tasks: [parent, ...['Раз', 'Два'].map((t) => makeTask(t, { parentId: parent.id, date: TEST_TODAY }))] });
    await swipeAnd('Раз', 'Не выполнено');
    expect(get('Дело').skippedDates).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Выполнить: Дело' })).toBeTruthy();
    await swipeAnd('Дело', 'Не выполнено');
    ['Дело', 'Раз', 'Два'].forEach((t) => expect(get(t).skippedDates).toEqual([TEST_TODAY]));
    await user.click(screen.getByRole('button', { name: /История/ }));
    expect(history().textContent).toContain('История · 1');
    await user.click(screen.getByRole('button', { name: 'Вернуть дело: Дело' }));
    ['Дело', 'Раз', 'Два'].forEach((t) => expect(get(t).skippedDates).toBeUndefined());
  });

  it('раздел, где всё выполнено или пропущено, уходит в «Историю»', async () => {
    const user = userEvent.setup();
    const sec: Section = { id: 's', sphere: 'other', title: 'Утро', today: { afterId: null } };
    renderApp('/today', { sections: [sec], tasks: [
      makeTask('Вода', { todaySectionId: 's', date: TEST_TODAY, repeat: DAILY, doneDates: [TEST_TODAY] }),
      makeTask('Бег', { todaySectionId: 's', date: TEST_TODAY, repeat: DAILY })] });
    await swipeAnd('Бег', 'Не выполнено');
    expect(screen.queryByRole('region', { name: 'Утро' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /История/ }));
    await user.click(screen.getByRole('button', { name: 'Вернуть дело: Бег' }));
    expect(screen.getByRole('region', { name: 'Утро' })).toBeTruthy();
  });

  it('экран дела: ✕ и возврат', async () => {
    const user = userEvent.setup();
    const t = makeTask('Дело', { date: TEST_TODAY, skippedDates: [TEST_TODAY] });
    renderApp(`/task/${t.id}`, { tasks: [t] });
    await user.click(screen.getByRole('button', { name: 'Вернуть дело' }));
    expect(get('Дело').skippedDates).toBeUndefined();
  });
});

describe('правила пропуска', () => {
  it('пропуск снимает отметку, отметка — пропуск; выполненная подзадача остаётся выполненной, отменённая не трогается', () => {
    const list = [
    on('дело', { repeat: DAILY, doneDates: [TEST_TODAY] }),
    on('готово', { parentId: 'дело', status: 'done', completedOn: TEST_TODAY }),
    on('открыто', { parentId: 'дело' }), on('отменено', { parentId: 'дело', status: 'cancelled' })];
    const skipped = setSkippedWithChildren(list, 'дело', true, TEST_TODAY);
    expect(isDoneOn(of(skipped, 'дело'), TEST_TODAY)).toBe(false);
    expect(isSkippedOn(of(skipped, 'дело'), TEST_TODAY)).toBe(true);
    expect(isOpenOn(of(skipped, 'дело'), TEST_TODAY)).toBe(false);
    expect(isOpenOn(of(skipped, 'дело'), NEXT)).toBe(true);
    expect(of(skipped, 'готово')).toEqual(list[1]);
    expect(of(skipped, 'открыто').skippedDates).toEqual([TEST_TODAY]);
    expect(of(skipped, 'отменено')).toEqual(list[3]);
    const done = setDoneWithChildren(skipped, 'дело', true, TEST_TODAY, '12:00');
    expect(of(done, 'дело')).toMatchObject({ doneDates: [TEST_TODAY] });
    expect(of(done, 'дело')).not.toHaveProperty('skippedDates');
    expect(of(done, 'открыто')).toMatchObject({ status: 'done' });
  });

  it('подзадачу пропустили отдельно — отметка дела не делает её выполненной', () => {
    const list = [on('дело', { date: TEST_TODAY }), on('пропущено', { parentId: 'дело', skippedDates: [TEST_TODAY] }), on('открыто', { parentId: 'дело' })];
    const done = setDoneWithChildren(list, 'дело', true, TEST_TODAY, '12:00');
    expect(done.map((t) => t.status)).toEqual(['done', 'open', 'done']);
    expect(of(done, 'пропущено').skippedDates).toEqual([TEST_TODAY]);
  });

  it('обычное дело перенесли на другой день — снова в работе', () => {
    const list = [on('дело', { date: TEST_TODAY, skippedDates: [TEST_TODAY] })];
    expect(isOpenOn(patchWithChildren(list, 'дело', { date: NEXT }, TEST_TODAY)[0], NEXT)).toBe(true);
    expect(patchWithChildren(list, 'дело', { title: 'новое', date: TEST_TODAY }, TEST_TODAY)[0].skippedDates).toEqual([TEST_TODAY]);
  });

  it('в статистике не засчитано как выполненное', () => {
    const tasks = [on('а', { date: TEST_TODAY, skippedDates: [TEST_TODAY] }), on('б', { date: TEST_TODAY, repeat: DAILY, skippedDates: [TEST_TODAY] })];
    expect(computeTaskStats(tasks, 'week', TEST_TODAY)).toMatchObject({ done: 0, actual: 0 });
    renderApp('/history', { tasks });
    expect(screen.getByText('Выполнено 0 из 2')).toBeTruthy();
    expect(screen.getAllByText('не выполнено')).toHaveLength(2);
  });

  it('нормализация: старое — как есть, битое чистится, у повторов — 60 дней; повторный запуск ничего не меняет', () => {
    const base = { sphere: 'other', period: 'untilDhuhr', status: 'open' };
    const raw = { prayerItemsMigrated: true, tasks: [
      { ...base, id: 'a', title: 'Старое' },
      { ...base, id: 'b', title: 'Повтор', repeat: DAILY, skippedDates: ['2026-11-01', '2026-08-01', 'мусор', 5] },
      { ...base, id: 'c', title: 'Обычное', skippedDates: ['2026-08-01'] },
      { ...base, id: 'd', title: 'Битое', skippedDates: 'да' }] };
    const once = normalize(raw)!;
    expect(once.tasks[0]).toEqual(raw.tasks[0]);
    expect(once.tasks[1].skippedDates).toEqual(['2026-11-01']);
    // иначе пропущенное обычное дело через два месяца снова стало бы открытым
    expect(once.tasks[2].skippedDates).toEqual(['2026-08-01']);
    expect(once.tasks[3]).not.toHaveProperty('skippedDates');
    expect(normalize(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});
