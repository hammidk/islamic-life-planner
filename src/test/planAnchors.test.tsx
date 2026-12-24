import { describe, expect, it } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, testLive } from './setup';
import { applyPlacement, flattenPlan, planItemId } from '../utils/blockPlacement';
import { anchorAfterRemoval, applyAnchors, orderWithAnchors, windowIdForTime } from '../utils/planAnchors';
import { buildTodayPlan } from '../utils/todayPlan';
import { normalize } from '../utils/userData';
import type { Task } from '../types';

const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

const on = (title: string, patch: Partial<Task> = {}) => makeTask(title, { id: title, date: TEST_TODAY, ...patch });

/** расписание тестового дня; now — минуты суток */
const planOf = (tasks: Task[], prayersDone: Record<string, boolean> = {}, now = 10 * 60) => {
  const timed = tasks.filter((t) => t.time && t.date === TEST_TODAY);
  return buildTodayPlan({
    prayers: testLive.prayers, sunrise: testLive.sunrise, tahajjud: testLive.tahajjud, now,
    timedTasks: timed.filter((t) => t.status === 'open'), busyTasks: timed, prayersDone
  })!;
};

/** элементы окна по порядку, без «Свободно» */
const windowItems = (tasks: Task[], id: string, prayersDone = {}, now?: number) => {
  const w = applyAnchors(planOf(tasks, prayersDone, now), tasks, TEST_TODAY).plan.find((x) => x.id === id)!;
  return w.items.map((i) => planItemId(w.id, i)).filter((i) => !i.startsWith('free:'));
};

describe('applyAnchors', () => {
  it('опора — намаз: сразу после него, выше «Удела», «Прочего» и дел по времени', () => {
    const tasks = [on('а', { after: 'prayer:fajr' }), on('встреча', { time: '11:00' })];
    expect(windowItems(tasks, 'fajr')).toEqual(['prayer:fajr', 'task:а', 'list:rizq', 'list:other', 'task:встреча']);
  });

  it('опора — дело со временем', () => {
    const tasks = [on('х', { after: 'task:встреча' }), on('встреча', { time: '16:00' }), on('звонок', { time: '16:40' })];
    expect(windowItems(tasks, 'asr')).toEqual(['prayer:asr', 'task:встреча', 'task:х', 'task:звонок']);
  });

  it('цепочка: порядок сохраняется и с общей опорой, и когда каждое стоит под предыдущим', () => {
    const shared = ['а', 'б', 'в'].map((t) => on(t, { after: 'prayer:asr' }));
    expect(windowItems(shared, 'asr')).toEqual(['prayer:asr', 'task:а', 'task:б', 'task:в']);
    const linked = [on('в', { after: 'task:б' }), on('б', { after: 'task:а' }), on('а', { after: 'prayer:asr' })];
    expect(windowItems(linked, 'asr')).toEqual(['prayer:asr', 'task:а', 'task:б', 'task:в']);
  });

  it('опора исчезла: намаз отмечен, дело выполнено — место в том же окне', () => {
    const tasks = [on('а', { after: 'prayer:asr' }), on('б', { after: 'prayer:asr' })];
    expect(windowItems(tasks, 'asr', { asr: true })).toEqual(['task:а', 'task:б']);

    const done = [
    on('встреча', { time: '16:00', status: 'done' }), on('раньше', { time: '15:30' }), on('позже', { time: '17:00' }),
    on('х', { after: 'task:встреча' })];

    expect(windowItems(done, 'asr')).toEqual(['prayer:asr', 'task:раньше', 'task:х', 'task:позже']);

    const middle = [on('а', { after: 'prayer:asr', status: 'done' }), on('б', { after: 'task:а' })];
    expect(windowItems(middle, 'asr')).toEqual(['prayer:asr', 'task:б']);
  });

  it('длинное выполненное дело, перешедшее под наступивший намаз, оставляет место там же', () => {
    const tasks = [on('поездка', { time: '15:00', duration: 60, status: 'done' }), on('х', { after: 'task:поездка' })];
    expect(windowItems(tasks, 'asr', {}, 16 * 60)).toContain('task:х');
  });

  it('окно найти нельзя: дело не встаёт в расписание', () => {
    const tasks = [on('а', { after: 'task:нет' }), on('б', { after: 'мусор' }), on('в', { after: 'task:г' }), on('г', { after: 'task:в' })];
    const { placed } = applyAnchors(planOf(tasks), tasks, TEST_TODAY);
    expect(placed.size).toBe(0);
  });

  it('появилось время — стоит по времени один раз; повтор, намаз, другой день — after не действует', () => {
    const timed = [on('а', { after: 'prayer:fajr', time: '18:00' })];
    expect(windowItems(timed, 'fajr')).not.toContain('task:а');
    expect(windowItems(timed, 'maghrib')).toEqual(['prayer:maghrib', 'task:а']);

    const ignored = [
    on('повтор', { after: 'prayer:asr', repeat: { kind: 'daily' } }),
    on('азкары', { after: 'prayer:asr', prayerId: 'asr' }),
    on('завтра', { after: 'prayer:asr', date: '2026-11-04' }),
    on('отменено', { after: 'prayer:asr', status: 'cancelled' })];

    expect(windowItems(ignored, 'asr')).toEqual(['prayer:asr']);
  });

  it('подзадача стоит сразу за родителем, исходный план не меняется', () => {
    const tasks = [on('а', { after: 'prayer:asr' }), on('б', { after: 'prayer:asr' }), on('а1', { after: 'prayer:asr', parentId: 'а', date: undefined })];
    const plan = planOf(tasks);
    const before = JSON.stringify(plan);
    applyAnchors(plan, tasks, TEST_TODAY);
    expect(JSON.stringify(plan)).toBe(before);
    expect(windowItems(tasks, 'asr')).toEqual(['prayer:asr', 'task:а', 'task:а1', 'task:б']);
  });

  it('«Прочее», поставленное после намаза, не вклинивается между ним и его делами', () => {
    const tasks = [on('а', { after: 'prayer:asr' })];
    const { plan } = applyAnchors(planOf(tasks), tasks, TEST_TODAY);
    const moved = applyPlacement(plan, { other: { afterId: 'prayer:asr' } });
    const w = moved.find((x) => x.id === 'asr')!;
    expect(w.items.map((i) => planItemId('asr', i)).slice(0, 3)).toEqual(['prayer:asr', 'task:а', 'list:other']);
    // «Поднять» шагает через намаз вместе с его делами
    expect(flattenPlan(moved)).not.toContain('task:а');
  });
});

describe('опора удалённого дела', () => {
  const windowOf = (time: string) => windowIdForTime(testLive.prayers, testLive.tahajjud.start, time);

  it('окно по времени, в том числе ночью', () => {
    expect(['06:18', '12:39', '18:00', '23:00', '04:00'].map(windowOf)).toEqual(['fajr', 'fajr', 'maghrib', 'isha', 'tahajjud']);
  });

  it('дело со временем — намаз его окна; стоящее под намазом — его опора', () => {
    const tasks = [on('встреча', { time: '18:00' }), on('а', { after: 'prayer:asr' }), on('просто')];
    const gone = new Set(tasks.map((t) => t.id));
    expect(anchorAfterRemoval(tasks, gone, 'task:встреча', windowOf)).toBe('prayer:maghrib');
    expect(anchorAfterRemoval(tasks, gone, 'task:а', windowOf)).toBe('prayer:asr');
    expect(anchorAfterRemoval(tasks, gone, 'task:просто', windowOf)).toBeUndefined();
    expect(anchorAfterRemoval(tasks, new Set(), 'task:а', windowOf)).toBe('task:а');
  });
});

it('экран дня: стоящее под делом со временем — сразу за ним', () => {
  const [a, b] = [on('а', { time: '10:00' }), on('б', { time: '11:00' })];
  const x = on('х', { after: 'task:а' });
  expect(orderWithAnchors([a, b], [on('у'), x]).map((t) => t.title)).toEqual(['а', 'х', 'б', 'у']);
});

it('нормализация: after читается, мусор убирается, старые данные без поля', () => {
  const read = (t: object) => normalize({ tasks: [{ id: 'x', title: 'x', ...t }], prayerItemsMigrated: true })!.tasks[0];
  expect(read({ after: 'prayer:asr' }).after).toBe('prayer:asr');
  expect(read({ after: 5 })).not.toHaveProperty('after');
  expect(read({})).not.toHaveProperty('after');
});

describe('на экране «Сегодня»', () => {
  /** расписание сверху вниз: намазы, списки, строки дел вне списков и поле «[ ]» */
  const order = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-plan-id^="prayer:"], [data-plan-id^="list:"], [data-row-id], [data-inline-create]')).
  filter((el) => el.dataset.planId || !el.closest('[data-plan-id]')).
  map((el) => el.dataset.planId ?? el.getAttribute('aria-label') ?? '[ ]');
  const below = (id: string) => {
    const all = order();
    const from = all.indexOf(`prayer:${id}`) + 1;
    const to = all.findIndex((x, i) => i >= from && x.includes(':'));
    return all.slice(from, to === -1 ? undefined : to);
  };
  const tapPrayer = (name: string) => screen.getByRole('button', { name: `Добавить дело под намазом: ${name}` });
  const field = () => screen.getByRole('textbox', { name: 'Название' }) as HTMLInputElement;

  it('тап по названию намаза: поле под ним вне блока, Enter-цепочка, порядок и данные; блок не раскрывается', async () => {
    const user = userEvent.setup();
    const view = renderApp('/today');
    await user.click(tapPrayer('Фаджр'));
    expect(below('fajr')).toEqual(['[ ]']);
    expect(document.activeElement).toBe(field());
    expect(screen.getByRole('button', { name: 'Показать дела: Фаджр' })).toBeTruthy();
    await user.keyboard('а{Enter}');
    expect(below('fajr')).toEqual(['а', '[ ]']);
    expect(document.activeElement).toBe(field());
    await user.keyboard('б{Enter}в{Enter}{Enter}');
    expect(below('fajr')).toEqual(['а', 'б', 'в']);
    appState.tasks.forEach((t) => {
      expect(t).toMatchObject({ after: 'prayer:fajr', date: TEST_TODAY, time: undefined, prayerId: undefined });
    });
    // белая строка: не в зелёном блоке и не в «Прочем»
    expect(screen.getByLabelText('а').closest('[data-plan-id]')).toBeNull();

    // тап ещё раз: новое — сразу под намазом, выше прежних
    await user.click(tapPrayer('Фаджр'));
    await user.keyboard('г{Enter}д{Enter}{Enter}');
    expect(below('fajr')).toEqual(['г', 'д', 'а', 'б', 'в']);

    const saved = normalize(JSON.parse(JSON.stringify({ tasks: appState.tasks, prayerItemsMigrated: true })))!.tasks;
    view.unmount();
    renderApp('/today', { tasks: saved });
    expect(below('fajr')).toEqual(['г', 'д', 'а', 'б', 'в']);
  });

  it('намаз отмечен — дела остаются в окне', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [on('а', { after: 'prayer:asr' })] });
    await user.click(screen.getByRole('button', { name: 'Отметить намаз: Аср' }));
    await wait(600);
    const all = order();
    expect(all.indexOf('а')).toBeGreaterThan(all.indexOf('prayer:dhuhr'));
    expect(all.indexOf('а')).toBeLessThan(all.indexOf('prayer:maghrib'));
  });

  it('удалили дело со временем — стоящее под ним осталось в окне', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [on('встреча', { time: '16:00' }), on('х', { after: 'task:встреча' })] });
    expect(below('asr')).toEqual(['встреча', 'х']);
    const row = screen.getByLabelText('встреча').parentElement!;
    await user.click(within(row).getByRole('button', { name: 'Удалить', hidden: true }));
    expect(below('asr')).toEqual(['х']);
  });

  it('Enter на деле со временем и на деле под намазом: следующее прямо под ним', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [on('встреча', { time: '16:00' }), on('а', { after: 'prayer:asr' }), on('б', { after: 'prayer:asr' })] });
    const title = (name: string) => within(screen.getByLabelText(name)).getAllByRole('button')[1];
    await user.click(title('встреча'));
    await user.keyboard('{Enter}1{Enter}2{Enter}{Enter}');
    expect(below('asr')).toEqual(['а', 'б', 'встреча', '1', '2']);
    await user.click(title('а'));
    await user.keyboard('{Enter}3{Enter}{Enter}');
    expect(below('asr')).toEqual(['а', '3', 'б', 'встреча', '1', '2']);
  });

  it('зелёная кнопка «+» — в «Прочее», без опоры', async () => {
    const user = userEvent.setup();
    renderApp('/today');
    await user.click(screen.getByRole('button', { name: 'Создать задачу' }));
    await user.keyboard('хлеб{Enter}молоко{Enter}');
    ['хлеб', 'молоко'].forEach((t) => {
      expect(screen.getByLabelText(t).closest('[data-plan-id]')!.getAttribute('data-plan-id')).toBe('list:other');
      expect(appState.tasks.find((x) => x.title === t)!.after).toBeUndefined();
    });
  });

  it('тренировка в 18:00 — между Магрибом и Ишой на белом фоне, даже когда блок раскрыт', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [on('Тренировка', { sphere: 'health', time: '18:00' })] });
    await user.click(screen.getByRole('button', { name: 'Показать дела: Магриб' }));
    expect(below('maghrib')).toEqual(['Тренировка']);
    expect(screen.getByLabelText('Тренировка').className).toContain('bg-canvas');
  });

  it('окно найти нельзя — дело любой сферы видно в текущем окне, не в блоке', () => {
    renderApp('/today', { tasks: [on('потерянное', { sphere: 'health', after: 'task:нет' })] });
    expect(screen.getByLabelText('потерянное').closest('[data-plan-id]')).toBeNull();
    expect(screen.getByLabelText('потерянное').compareDocumentPosition(document.querySelector('[data-plan-id="prayer:dhuhr"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('вложить дело под намазом в соседнее и вынести — остаётся на месте', async () => {
    const { swipe, swipeAnd } = await import('./swipe');
    renderApp('/today', { tasks: ['а', 'б', 'в'].map((t) => on(t, { after: 'prayer:asr' })) });
    await swipe('б', 90);
    expect(appState.tasks.find((t) => t.id === 'б')!.parentId).toBe('а');
    expect(below('asr')).toEqual(['а', 'б', 'в']);
    await swipeAnd('б', 'Вынести');
    expect(appState.tasks.find((t) => t.id === 'б')!.parentId).toBeUndefined();
    expect(below('asr')).toEqual(['а', 'б', 'в']);
  });
});
