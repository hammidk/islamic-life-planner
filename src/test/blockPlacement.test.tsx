import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay } from './setup';
import { bottomOf, grabBlock, grabTask, inBlock, layout, middleOf, order, topOf } from './drag';
import { swipe, wait } from './swipe';
import { prunePlacement } from '../utils/blockPlacement';
import type { DayPlacement } from '../utils/blockPlacement';
import { applyManualOrder, moveInOrder, moveRange, placementFor, shiftInOrder, unitOrder } from '../utils/manualOrder';
import { groupRects, isArmed, nextHover } from '../utils/dayDrag';
import type { LayerWindow } from '../utils/sectionPlacement';
import { normalize } from '../utils/userData';
import type { Task } from '../types';

const task = (id: string, patch: Partial<Task> = {}): Task => ({ id, title: id, sphere: 'other', period: 'untilDhuhr', status: 'open', ...patch });
const row = (t: Task, start = 0) => ({ kind: 'task' as const, task: t, start });
const win = (id: string, items: LayerWindow['items'], isActive = false, prayerDone = false): LayerWindow => ({
  id, name: id, timeLabel: '', start: 0, end: 0, prayerDone, isActive, isLate: false,
  items: [...(prayerDone ? [] : [{ kind: 'prayer' as const }]), ...items]
});
const RIZQ = { kind: 'list' as const, sphere: 'rizq' as const };
const OTHER = { kind: 'list' as const, sphere: 'other' as const };

/** активное окно — Зухр: в нём блоки */
const plan = (over: {dhuhr?: LayerWindow['items'];asrDone?: boolean;dhuhrDone?: boolean;} = {}): LayerWindow[] => [
win('fajr', [row(task('8', { time: '08:00' })), row(task('9', { time: '09:00' }))]),
win('dhuhr', over.dhuhr ?? [RIZQ, OTHER, row(task('13', { time: '13:00' }))], true, over.dhuhrDone),
win('asr', [{ kind: 'free', start: 900, minutes: 60 }], false, over.asrDone),
win('isha', [{ kind: 'dayEnd' }])];

const AUTO = ['prayer:fajr', 'task:8', 'task:9', 'prayer:dhuhr', 'list:rizq', 'list:other', 'task:13', 'prayer:asr', 'prayer:isha', 'dayEnd'];
const apply = (day: DayPlacement, p = plan()) => unitOrder(applyManualOrder(p, day));

describe('ручной порядок поверх расписания', () => {
  it('без записи — порядок по времени, исходник не тронут', () => {
    const p = plan();
    expect(unitOrder(applyManualOrder(p, undefined))).toEqual(AUTO);
    apply({ 'task:9': { afterId: null } }, p);
    expect(unitOrder(p)).toEqual(AUTO);
  });

  it('дело на 9:00 выше дела на 8:00, между намазами, в самое начало и после «Завершения дня»', () => {
    expect(apply({ 'task:9': { afterId: 'prayer:fajr' } }).slice(0, 3)).toEqual(['prayer:fajr', 'task:9', 'task:8']);
    expect(apply({ 'task:9': { afterId: 'prayer:asr' } }).slice(-4)).toEqual(['prayer:asr', 'task:9', 'prayer:isha', 'dayEnd']);
    expect(apply({ 'task:13': { afterId: null } })[0]).toBe('task:13');
    expect(apply({ 'task:8': { afterId: 'dayEnd' } }).at(-1)).toBe('task:8');
    // между «Уделом» и «Прочим»
    expect(apply({ 'task:9': { afterId: 'list:rizq' } }).slice(3, 6)).toEqual(['list:rizq', 'task:9', 'list:other']);
  });

  it('«Удел» и «Прочее» двигаются внутри своего окна и из него не выходят', () => {
    expect(apply({ 'list:rizq': { afterId: 'task:13' } }).slice(3, 7)).toEqual(['prayer:dhuhr', 'list:other', 'task:13', 'list:rizq']);
    [null, 'prayer:fajr', 'task:9', 'prayer:asr', 'dayEnd'].forEach((afterId) => expect(apply({ 'list:other': { afterId } })).toEqual(AUTO));
    // строка намаза уже отмечена: верх окна — сразу после последнего дела предыдущего
    const done = plan({ dhuhrDone: true });
    expect(apply({ 'list:other': { afterId: 'task:9' } }, done).slice(2, 5)).toEqual(['task:9', 'list:other', 'list:rizq']);
    expect(moveRange(plan(), 'list:other')).toEqual({ from: 4, to: 6 });
    expect(moveRange(done, 'list:other')).toEqual({ from: 3, to: 5 });
    expect(moveRange(plan(), 'task:9')).toEqual({ from: 0, to: 9 });
  });

  it('опоры нет — обычное место; «Свободно» и сам элемент опорой не бывают; круг не ломает порядок', () => {
    expect(apply({ 'task:9': { afterId: 'task:нет' } })).toEqual(AUTO);
    expect(apply({ 'task:9': { afterId: 'prayer:asr' } }, plan({ asrDone: true })).slice(0, 3)).toEqual(['prayer:fajr', 'task:8', 'task:9']);
    expect(apply({ 'task:9': { afterId: 'free:asr:900' } })).toEqual(AUTO);
    expect(apply({ 'task:9': { afterId: 'task:9' } })).toEqual(AUTO);
    expect(apply({ 'task:8': { afterId: 'task:9' }, 'task:9': { afterId: 'task:8' } })).toEqual(AUTO);
  });

  it('«Удел» со временем в расписании не переносится', () => {
    const slot = { ...RIZQ, slot: { start: 780, end: 840 } };
    expect(apply({ 'list:rizq': { afterId: 'task:13' } }, plan({ dhuhr: [slot, OTHER, row(task('13', { time: '13:00' }))] }))).toEqual(AUTO);
  });

  it('подзадачи едут с делом, стоящее под ним (after) — тоже', () => {
    const p = plan();
    p[0].items.push(row(task('9а', { parentId: '9' })), row(task('под', { after: 'task:9' })));
    const moved = applyManualOrder(p, { 'task:9': { afterId: 'prayer:asr' } });
    expect(moved[2].items.flatMap((i) => i.kind === 'task' ? [i.task.id] : [])).toEqual(['9', '9а', 'под']);
  });

  it('любая последовательность переносов показывает ровно тот порядок, что на экране', () => {
    const base = plan();
    base[0].items.push(row(task('под', { after: 'task:9' })));
    base[2].items.unshift({ kind: 'task', task: task('под-аср', { after: 'prayer:asr' }), start: 0 });
    base[2].items.sort((a, b) => Number(b.kind === 'prayer') - Number(a.kind === 'prayer'));
    let day: DayPlacement = {};
    let seed = 7;
    const rnd = (n: number) => (seed = seed * 16807 % 2147483647) % n;
    for (let i = 0; i < 300; i += 1) {
      const layers = applyManualOrder(base, day);
      const now = unitOrder(layers);
      const movable = now.filter((x) => x.startsWith('task:') || x.startsWith('list:'));
      const id = movable[rnd(movable.length)];
      const { from, to } = moveRange(layers, id);
      const rest = now.filter((x) => x !== id);
      const want = moveInOrder(now, id, rest.slice(0, from + rnd(to - from + 1)));
      day = placementFor(base, want, [...Object.keys(day), id]);
      expect(unitOrder(applyManualOrder(base, JSON.parse(JSON.stringify(day))))).toEqual(want);
    }
  });

  it('«Поднять»/«Опустить» — на один элемент, у блоков до края окна; вернули на место — записи нет', () => {
    const down = shiftInOrder(plan(), 'list:rizq', 'down')!;
    expect(down.slice(3, 6)).toEqual(['prayer:dhuhr', 'list:other', 'list:rizq']);
    expect(shiftInOrder(plan(), 'list:rizq', 'up')).toBeUndefined();
    expect(placementFor(plan(), down, ['list:rizq'])).toEqual({ 'list:rizq': { afterId: 'list:other', n: 5 } });
    expect(placementFor(plan(), AUTO, ['list:rizq', 'task:9'])).toEqual({});
  });

  it('хранение: старые ключи блоков читаются, старше 7 дней и мусор выбрасываются, повтор без изменений', () => {
    const once = prunePlacement({
      '2026-11-03': { rizq: { afterId: 'task:a' }, 'task:б': { afterId: null, n: 2 }, 'мусор': { afterId: null }, 'task:в': 5 },
      '2026-10-28': { rizq: { afterId: 'x' } },
      '2026-10-20': { rizq: { afterId: 'old' } },
      broken: 5,
      '2026-11-02': { rizq: { afterId: 7 } }
    }, '2026-11-03');
    expect(once).toEqual({
      '2026-11-03': { 'list:rizq': { afterId: 'task:a' }, 'task:б': { afterId: null, n: 2 } },
      '2026-10-28': { 'list:rizq': { afterId: 'x' } }
    });
    expect(prunePlacement(once, '2026-11-03')).toEqual(once);
    expect(prunePlacement(null, '2026-11-03')).toEqual({});
  });
});

describe('палец над блоком: чистый расчёт', () => {
  it('подсветка после 0,3 с на одном блоке; ушёл — отсчёт заново', () => {
    const a = nextHover(null, 'list:other', 1000);
    expect(isArmed(a, 1299)).toBe(false);
    expect(isArmed(nextHover(a, 'list:other', 1200), 1300)).toBe(true);
    expect(nextHover(a, undefined, 1200)).toBeNull();
    expect(isArmed(nextHover(a, 'list:rizq', 1290), 1400)).toBe(false);
  });
  it('подзадачи — часть строки дела', () => {
    const rects = [{ id: 'task:а', top: 0, bottom: 50 }, { id: 'task:а1', top: 50, bottom: 90 }, { id: 'task:б', top: 90, bottom: 140 }];
    expect(groupRects(rects, (id) => id === 'task:а1' ? 'task:а' : undefined)).toEqual([{ id: 'task:а', top: 0, bottom: 90 }, rects[2]]);
  });
});

const at = (id: string, time: string, patch: Partial<Task> = {}) => makeTask(id, { id, sphere: 'health', date: TEST_TODAY, time, ...patch });
const own = (id: string, patch: Partial<Task> = {}) => makeTask(id, { id, todayBlock: 'other', ...patch });
const placed = () => appState.blockPlacement[TEST_TODAY] ?? {};
const byId = (id: string) => appState.tasks.find((t) => t.id === id)!;

describe('перенос на экране «Сегодня»', () => {
  // после переноса клики 400 мс не срабатывают — следующий тест ждёт
  afterEach(async () => {
    vi.restoreAllMocks();
    await wait(420);
  });

  it('дело на 9:00 поднято выше 8:00; после перезапуска так же; назавтра — снова по времени', async () => {
    layout();
    const daily = { repeat: { kind: 'daily' as const } };
    const view = renderApp('/today', { tasks: [at('восемь', '08:00', daily), at('девять', '09:00', daily)] });
    const finger = await grabTask('девять');
    await finger.move(topOf('task:восемь') + 5);
    expect(document.querySelector('[data-drop-line]')).not.toBeNull();
    await finger.release();
    expect(document.querySelector('[data-drop-line]')).toBeNull();
    const top = () => order().filter((id) => !id.startsWith('list:')).slice(0, 3);
    expect(top()).toEqual(['prayer:fajr', 'task:девять', 'task:восемь']);
    expect(byId('девять')).toMatchObject({ time: '09:00', date: TEST_TODAY });
    const saved = normalize(JSON.parse(JSON.stringify({ tasks: appState.tasks, sections: [], blockPlacement: appState.blockPlacement, prayerItemsMigrated: true })))!;
    view.unmount();
    const again = renderApp('/today', { tasks: saved.tasks, blockPlacement: saved.blockPlacement });
    expect(top()).toEqual(['prayer:fajr', 'task:девять', 'task:восемь']);
    again.unmount();
    setTestDay('2026-11-04');
    renderApp('/today', { tasks: saved.tasks, blockPlacement: saved.blockPlacement });
    expect(top()).toEqual(['prayer:fajr', 'task:восемь', 'task:девять']);
  });

  it('дело между намазами; намаз отметили — на обычное место', async () => {
    const user = userEvent.setup();
    layout();
    renderApp('/today', { tasks: [at('восемь', '08:00'), at('девять', '09:00')] });
    const finger = await grabTask('восемь');
    await finger.move(bottomOf('prayer:asr') - 5);
    await finger.release();
    expect(order().slice(order().indexOf('prayer:asr'))).toEqual(['prayer:asr', 'task:восемь', 'prayer:maghrib', 'prayer:isha', 'dayEnd', 'prayer:tahajjud']);
    await wait(420);
    await user.click(screen.getByRole('button', { name: 'Отметить намаз: Аср' }));
    await wait(700);
    expect(appState.tasks[0].status).toBe('open');
    expect(order().filter((id) => !id.startsWith('list:')).slice(0, 4)).toEqual(['prayer:fajr', 'task:восемь', 'task:девять', 'prayer:dhuhr']);
  });

  it('«Прочее» ведут за край окна — встаёт у края; перетащить над другим окном нельзя', async () => {
    layout();
    renderApp('/today', { tasks: [at('восемь', '08:00'), own('хлеб')] });
    const start = order();
    expect(start.slice(0, 5)).toEqual(['prayer:fajr', 'list:rizq', 'list:other', 'task:восемь', 'prayer:dhuhr']);
    let finger = await grabBlock('Прочее', 'list:other');
    await finger.move(bottomOf('prayer:maghrib'));
    await finger.release();
    expect(order().slice(0, 5)).toEqual(['prayer:fajr', 'list:rizq', 'task:восемь', 'list:other', 'prayer:dhuhr']);
    finger = await grabBlock('Прочее', 'list:other');
    await finger.move(-100);
    await finger.release();
    expect(order().slice(0, 5)).toEqual(['prayer:fajr', 'list:other', 'list:rizq', 'task:восемь', 'prayer:dhuhr']);
    expect(inBlock('other')).toEqual(['хлеб']);
  });

  it('меню «⋯» блока: шаг вниз, «Вернуть на место»; на следующий день запись не действует', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [own('хлеб'), at('восемь', '08:00')], blockPlacement: { '2026-11-02': { 'list:other': { afterId: 'task:восемь' } } } });
    const auto = order();
    const pick = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'Переместить «Прочее»' }));
      await user.click(screen.getByRole('menuitemradio', { name }));
    };
    await pick('Опустить');
    expect(order().slice(1, 4)).toEqual(['list:rizq', 'task:восемь', 'list:other']);
    await user.click(screen.getByRole('button', { name: 'Переместить «Прочее»' }));
    expect(screen.queryByRole('menuitemradio', { name: 'Опустить' })).toBeNull();
    await user.click(screen.getByRole('menuitemradio', { name: 'Вернуть на место' }));
    expect(order()).toEqual(auto);
    expect(appState.blockPlacement[TEST_TODAY]).toBeUndefined();
  });

  it('смена времени в карточке снимает ручное место и after', async () => {
    const user = userEvent.setup();
    renderApp('/task/девять', { tasks: [at('девять', '09:00', { after: 'prayer:isha' })], blockPlacement: { [TEST_TODAY]: { 'task:девять': { afterId: 'prayer:isha' }, 'list:other': { afterId: 'list:rizq' } } } });
    await user.click(screen.getByRole('button', { name: /^(Дата|Время)/ }));
    const box = await screen.findByRole('dialog', { name: 'Дата и время' });
    await user.click(within(box).getByRole('switch', { name: 'Время' }));
    await user.click(within(box).getByRole('button', { name: 'Применить' }));
    expect(byId('девять').time).toBeUndefined();
    expect(byId('девять').after).toBeUndefined();
    expect(Object.keys(placed())).toEqual(['list:other']);
  });

  it('свайп по строке работает как раньше, нажатие без движения — меню, сдвиг вправо — подзадача', async () => {
    layout();
    renderApp('/today', { tasks: [at('восемь', '08:00'), at('девять', '09:00'), at('десять', '10:00')] });
    const still = await grabTask('восемь');
    await still.release();
    expect(await screen.findByRole('button', { name: /Переместить в список/ })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await wait(420);
    const finger = await grabTask('десять');
    await finger.move(middleOf('task:восемь'), 30, 60);
    expect(screen.getByText('Сделать подзадачей')).toBeTruthy();
    await finger.release();
    expect(byId('десять').parentId).toBe('восемь');
    await wait(420);
    await swipe('девять', 90);
    expect(byId('девять').parentId).toBe('восемь');
  });

  it('Enter под перенесённым делом — новое сразу под ним', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [at('восемь', '08:00'), at('почта', '', { time: undefined })], blockPlacement: { [TEST_TODAY]: { 'task:почта': { afterId: 'prayer:asr' }, 'task:восемь': { afterId: 'prayer:maghrib' } } } });
    for (const title of ['почта', 'восемь']) {
      await user.click(within(screen.getByLabelText(title)).getAllByRole('button')[1]);
      await user.keyboard(`{Enter}${title}-1{Enter}${title}-2{Enter}{Enter}`);
    }
    const titles = Array.from(document.querySelectorAll('[data-row-id]')).map((r) => r.getAttribute('aria-label'));
    expect(titles).toEqual(['почта', 'почта-1', 'почта-2', 'восемь', 'восемь-1', 'восемь-2']);
    expect(order().slice(order().indexOf('prayer:asr'))[1]).toBe('task:почта');
  });
});

describe('дело и блоки «Прочее»/«Удел»', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await wait(420);
  });
  const armed = () => document.querySelector<HTMLElement>('[data-armed]')?.dataset.planId;
  const data = () => ({ tasks: [own('хлеб'), at('восемь', '08:00'), at('восемь-а', '', { time: undefined, parentId: 'восемь' })] });

  it('подержали над «Прочим» — подсветка, отпустили — внутри и закреплено; сфера и время прежние', async () => {
    layout();
    renderApp('/today', data());
    const finger = await grabTask('восемь');
    await finger.move(middleOf('list:other'));
    expect(armed()).toBeUndefined();
    await wait(330);
    expect(armed()).toBe('list:other');
    expect(document.querySelector('[data-drop-line]')).toBeNull();
    // ушли — подсветка погасла, вернулись — снова отсчёт
    await finger.move(bottomOf('prayer:maghrib'));
    expect(armed()).toBeUndefined();
    await finger.move(middleOf('list:other'));
    expect(armed()).toBeUndefined();
    await wait(330);
    await finger.release();
    expect(armed()).toBeUndefined();
    expect(byId('восемь')).toMatchObject({ todayBlock: 'other', sphere: 'health', time: '08:00', date: TEST_TODAY });
    expect(byId('восемь-а').todayBlock).toBe('other');
    expect(inBlock('other').sort()).toEqual(['восемь', 'восемь-а', 'хлеб'].sort());
    expect(order()).not.toContain('task:восемь');
    expect(placed()).toEqual({});
  });

  it('быстро провели над блоком и отпустили в промежутке — просто место в расписании', async () => {
    layout();
    renderApp('/today', data());
    const finger = await grabTask('восемь');
    await finger.move(middleOf('list:other'), 60);
    await finger.move(topOf('list:other') + 2, 20);
    await finger.release();
    expect(byId('восемь').todayBlock).toBeUndefined();
    expect(order().slice(1, 4)).toEqual(['list:rizq', 'task:восемь', 'list:other']);
  });

  it('вытащили из блока — открепилось и стоит там, где отпустили; внутри блока — меняет порядок', async () => {
    layout();
    renderApp('/today', { tasks: [own('хлеб'), own('сахар'), own('соль')] });
    let finger = await grabTask('соль');
    await finger.move(topOf('task:хлеб') + 5);
    await finger.release();
    expect(inBlock('other')).toEqual(['соль', 'хлеб', 'сахар']);
    expect(byId('соль').todayBlock).toBe('other');
    await wait(420);
    finger = await grabTask('хлеб');
    await finger.move(bottomOf('prayer:asr') - 5);
    await finger.release();
    expect(inBlock('other')).toEqual(['соль', 'сахар']);
    expect([byId('хлеб').todayBlock, byId('хлеб').date, byId('хлеб').sphere]).toEqual([undefined, TEST_TODAY, 'other']);
    expect(order()[order().indexOf('prayer:asr') + 1]).toBe('task:хлеб');
  });

  it('из «Прочего» в «Удел»: подержать над другим блоком', async () => {
    layout();
    renderApp('/today', { tasks: [own('хлеб')] });
    const finger = await grabTask('хлеб');
    await finger.move(middleOf('list:rizq'), 340);
    expect(armed()).toBe('list:rizq');
    await finger.release();
    expect(byId('хлеб')).toMatchObject({ todayBlock: 'rizq', sphere: 'other' });
    expect(inBlock('rizq')).toEqual(['хлеб']);
  });
});
