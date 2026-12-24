import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay, testLive } from './setup';
import { order } from './drag';
import { wait } from './swipe';
import { applyAnchors } from '../utils/planAnchors';
import { applySectionPlacement, placeSectionIn, spotBelow } from '../utils/sectionPlacement';
import { unitOrder as layerOrder } from '../utils/manualOrder';
import { buildTodayPlan } from '../utils/todayPlan';
import { normalize } from '../utils/userData';
import type { Section, Task } from '../types';

const on = (title: string, patch: Partial<Task> = {}) => makeTask(title, { id: title, date: TEST_TODAY, ...patch });
const sec = (id: string, afterId: string | null = null): Section => ({ id, sphere: 'other', title: id, today: { afterId } });

const planOf = (tasks: Task[], prayersDone: Record<string, boolean> = {}) => {
  const timed = tasks.filter((t) => t.time && t.date === TEST_TODAY);
  const raw = buildTodayPlan({
    prayers: testLive.prayers, sunrise: testLive.sunrise, tahajjud: testLive.tahajjud, now: 10 * 60,
    timedTasks: timed.filter((t) => t.status === 'open'), busyTasks: timed, prayersDone
  })!;
  return applyAnchors(raw, tasks, TEST_TODAY).plan;
};
const orderOf = (sections: Section[], tasks: Task[] = [], prayersDone = {}) =>
layerOrder(applySectionPlacement(planOf(tasks, prayersDone), sections, tasks));
/** что стоит сразу перед и после раздела */
const around = (order: string[], id: string) => {
  const i = order.indexOf(`section:${id}`);
  return [order[i - 1], order[i + 1]];
};

describe('applySectionPlacement', () => {
  it('наверху; после Зухра; после дела; после «Прочего» и «Завершения дня»', () => {
    const tasks = [on('встреча', { time: '16:00' })];
    expect(orderOf([sec('m')], tasks).slice(0, 2)).toEqual(['section:m', 'prayer:fajr']);
    expect(around(orderOf([sec('m', 'prayer:dhuhr')], tasks), 'm')).toEqual(['prayer:dhuhr', 'prayer:asr']);
    expect(around(orderOf([sec('m', 'task:встреча')], tasks), 'm')).toEqual(['task:встреча', 'prayer:maghrib']);
    expect(around(orderOf([sec('m', 'list:other')], tasks), 'm')[0]).toBe('list:other');
    expect(around(orderOf([sec('m', 'dayEnd')], tasks), 'm')[0]).toBe('dayEnd');
  });

  it('опора исчезла: раздел в том же окне; окна нет — в начале', () => {
    expect(around(orderOf([sec('m', 'prayer:asr')], [], { asr: true }), 'm')).toEqual(['prayer:dhuhr', 'prayer:maghrib']);
    const tasks = [on('встреча', { time: '16:00', status: 'done' }), on('раньше', { time: '15:30' }), on('позже', { time: '17:00' })];
    expect(around(orderOf([sec('m', 'task:встреча')], tasks), 'm')).toEqual(['task:раньше', 'task:позже']);
    // повторяющееся дело, которого сегодня нет, — место по его времени
    const weekly = [on('курсы', { time: '16:00', repeat: { kind: 'weekdays', days: [2] }, date: '2026-10-01' })];
    expect(around(orderOf([sec('m', 'task:курсы')], weekly), 'm')).toEqual(['prayer:asr', 'prayer:maghrib']);
    expect(orderOf([sec('m', 'task:нет')])[0]).toBe('section:m');
    expect(orderOf([sec('m', 'мусор')])[0]).toBe('section:m');
  });

  it('дела под намазом остаются сразу под ним, раздел — за ними', () => {
    const tasks = [on('а', { after: 'prayer:dhuhr' }), on('б', { after: 'prayer:dhuhr' })];
    expect(around(orderOf([sec('m', 'prayer:dhuhr')], tasks), 'm')).toEqual(['task:б', 'prayer:asr']);
    // и между ними его поставить можно
    expect(around(orderOf([sec('m', 'task:а')], tasks), 'm')).toEqual(['task:а', 'task:б']);
  });

  it('два раздела подряд: порядок — как поставили', () => {
    const [a, b] = [sec('a', 'prayer:dhuhr'), sec('b')];
    const above = ['prayer:fajr', 'prayer:dhuhr'];
    // b — сразу под Зухром, выше a
    const higher = placeSectionIn([a, b], 'b', spotBelow(above, [a, b], []));
    expect(orderOf(higher).filter((x) => x.startsWith('section:'))).toEqual(['section:b', 'section:a']);
    // b — под a
    const lower = placeSectionIn(higher, 'b', spotBelow([...above, 'section:a'], higher, []));
    expect(orderOf(lower)).toEqual(expect.arrayContaining(['section:a', 'section:b']));
    expect(around(orderOf(lower), 'b')).toEqual(['section:a', 'prayer:asr']);
    expect(lower.every((s) => s.today!.afterId === 'prayer:dhuhr')).toBe(true);
  });

  it('spotBelow: «Свободно» — не опора; подзадача — её дело; пусто — начало', () => {
    const tasks = [on('а'), on('а1', { parentId: 'а' })];
    expect(spotBelow(['prayer:fajr', 'free:fajr:500'], [], tasks)).toEqual({ afterId: 'prayer:fajr' });
    expect(spotBelow(['task:а', 'task:а1'], [], tasks)).toEqual({ afterId: 'task:а' });
    expect(spotBelow(['free:fajr:500'], [], tasks)).toEqual({ afterId: null });
  });

});

describe('перенос на экране', () => {
  // после переноса клики 400 мс не срабатывают — следующий тест ждёт
  afterEach(async () => {
    vi.restoreAllMocks();
    await wait(420);
  });

  const planEls = () => Array.from(document.querySelectorAll<HTMLElement>('[data-plan-id]'));
  const ids = () => planEls().map((el) => el.dataset.planId!).filter((id) => !id.startsWith('free:'));

  /** каждому элементу расписания — своя полоса по 50px: jsdom не считает раскладку */
  const layout = () =>
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const all = Array.from(document.querySelectorAll('[data-plan-id]'));
    const i = all.findIndex((el) => el === this || el.contains(this));
    return new DOMRect(0, Math.max(0, i) * 50, 375, i === -1 ? 0 : 50);
  });
  const middle = (id: string) => planEls().findIndex((el) => el.dataset.planId === id) * 50 + 25;

  /** палец: долгое нажатие на заголовок и ведение до высоты y */
  const dragTo = async (title: string, y: number | null) => {
    const head = screen.getByRole('button', { name: `Свернуть «${title}»` });
    const from = middle(`section:${appState.sections.find((s) => s.title === title)!.id}`);
    const touch = (clientY: number) => ({ touches: [{ clientX: 100, clientY, identifier: 1, target: head }], changedTouches: [{ clientX: 100, clientY, identifier: 1, target: head }] });
    fireEvent.touchStart(head, touch(from));
    await wait(420);
    if (y !== null) {
      for (const at of [from + (y - from) / 2, y]) {
        fireEvent.touchMove(head, touch(at));
        await wait(30);
      }
    }
    fireEvent.touchEnd(head, { touches: [], changedTouches: touch(y ?? from).changedTouches });
    await wait(80);
  };

  if (!('DOMRect' in window)) {
    (window as unknown as Record<string, unknown>).DOMRect = class {
      constructor(public x: number, public y: number, public width: number, public height: number) {}
      get left() {return this.x;}
      get top() {return this.y;}
      get right() {return this.x + this.width;}
      get bottom() {return this.y + this.height;}
    };
  }

  it('долгое нажатие и перетаскивание: после Зухра, затем обратно наверх; положение сохраняется и на следующий день', async () => {
    layout();
    const view = renderApp('/today', { sections: [sec('m')] });
    expect(ids()[0]).toBe('section:m');
    await dragTo('m', middle('prayer:dhuhr') + 5);
    expect(appState.sections[0].today).toEqual({ afterId: 'prayer:dhuhr' });
    expect(around(ids(), 'm')).toEqual(['prayer:dhuhr', 'prayer:asr']);

    const saved = normalize(JSON.parse(JSON.stringify({ tasks: [], sections: appState.sections, prayerItemsMigrated: true })))!;
    view.unmount();
    setTestDay('2026-11-04');
    renderApp('/today', { sections: saved.sections });
    expect(around(ids(), 'm')).toEqual(['prayer:dhuhr', 'prayer:asr']);
    vi.useRealTimers();
    await dragTo('m', 1);
    expect(appState.sections[0].today).toEqual({ afterId: null });
  });

  it('взяли и отпустили на месте — меню, раздел не сдвинут', async () => {
    layout();
    renderApp('/today', { sections: [sec('m')] });
    await dragTo('m', null);
    expect(screen.getByRole('menu', { name: 'Меню раздела «m»' })).toBeTruthy();
    expect(appState.sections[0].today).toEqual({ afterId: null });
  });

  it('меню: «Опустить» и «Поднять»; наверху «Поднять» нет', async () => {
    const user = userEvent.setup();
    renderApp('/today', { sections: [sec('m')] });
    const open = () => user.click(screen.getByRole('button', { name: 'Меню раздела «m»' }));
    await open();
    expect(screen.queryByRole('menuitemradio', { name: 'Поднять' })).toBeNull();
    await user.click(screen.getByRole('menuitemradio', { name: 'Опустить' }));
    expect(ids().slice(0, 2)).toEqual(['prayer:fajr', 'section:m']);
    await open();
    await user.click(screen.getByRole('menuitemradio', { name: 'Поднять' }));
    expect(ids()[0]).toBe('section:m');
  });

  it('«Опустить» до конца и «Поднять» до начала: каждый шаг — ровно на один элемент, ничего не застревает', async () => {
    const user = userEvent.setup();
    renderApp('/today', { sections: [sec('m'), sec('n', 'prayer:asr')], tasks: [on('а', { after: 'prayer:dhuhr' }), on('б', { after: 'prayer:dhuhr' }), on('встреча', { time: '16:00' })] });
    const pos = () => order().indexOf('section:m');
    const last = order().length - 1;
    const step = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'Меню раздела «m»' }));
      const item = screen.queryByRole('menuitemradio', { name });
      if (!item) return false;
      await user.click(item);
      return true;
    };
    for (let i = 1; i <= last; i += 1) {
      expect(await step('Опустить')).toBe(true);
      expect(pos()).toBe(i);
    }
    expect(await step('Опустить')).toBe(false);
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Меню раздела «m»' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Поднять' }));
    expect(pos()).toBe(last - 1);
  });

  it('опорное дело удалили — раздел остался в его окне', async () => {
    const user = userEvent.setup();
    renderApp('/today', { sections: [sec('m', 'task:встреча')], tasks: [on('встреча', { time: '16:00' })] });
    const row = screen.getByLabelText('встреча').parentElement!;
    await user.click(row.querySelector('button.bg-\\[\\#D93B30\\]')!);
    expect(appState.sections[0].today).toEqual({ afterId: 'prayer:asr' });
    expect(around(ids(), 'm')).toEqual(['prayer:asr', 'prayer:maghrib']);
  });
});
