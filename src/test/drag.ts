import { fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { wait } from './swipe';

const ROW = 50;

if (!('DOMRect' in window)) {
  (window as unknown as Record<string, unknown>).DOMRect = class {
    constructor(public x: number, public y: number, public width: number, public height: number) {}
    get left() {return this.x;}
    get top() {return this.y;}
    get right() {return this.x + this.width;}
    get bottom() {return this.y + this.height;}
  };
}

/** места элементов «Сегодня» сверху вниз: строка — 50px, блок — заголовок, его строки и кнопка внизу */
function rects(): Map<Element, {top: number;bottom: number;}> {
  const map = new Map<Element, {top: number;bottom: number;}>();
  let y = 0;
  const closeUp = (block: Element | null) => {
    if (!block) return;
    if ((block as HTMLElement).dataset.planId!.startsWith('list:')) y += ROW;
    map.get(block)!.bottom = y;
  };
  let block: Element | null = null;
  document.querySelectorAll<HTMLElement>('[data-plan-id], [data-row-id]').forEach((el) => {
    if (block && !block.contains(el)) {
      closeUp(block);
      block = null;
    }
    map.set(el, { top: y, bottom: y + ROW });
    y += ROW;
    if (el.dataset.planId) block = el;
  });
  closeUp(block);
  return map;
}

/** jsdom не считает раскладку — задаём её сами */
export const layout = () =>
vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
  const own = this.closest('[data-row-id], [data-plan-id]') ?? this.querySelector('[data-row-id], [data-plan-id]');
  const r = own ? rects().get(own) : undefined;
  return new DOMRect(0, r?.top ?? 0, 375, r ? r.bottom - r.top : 0);
});

const find = (id: string) => document.querySelector(id.startsWith('task:') ? `[data-row-id="${id.slice(5)}"]` : `[data-plan-id="${id}"]`)!;
export const topOf = (id: string) => rects().get(find(id))!.top;
export const bottomOf = (id: string) => rects().get(find(id))!.bottom;
export const middleOf = (id: string) => (topOf(id) + bottomOf(id)) / 2;

/** элементы расписания на экране сверху вниз: дела — строками, внутри блоков и подзадачи — нет */
export const order = () =>
Array.from(document.querySelectorAll<HTMLElement>('[data-plan-id], [data-row-id]')).
filter((el) => !el.dataset.rowId || !el.closest('[data-plan-id]') && !el.closest('.border-l')).
map((el) => el.dataset.planId ?? `task:${el.dataset.rowId}`).
filter((id) => !id.startsWith('free:'));

export const inBlock = (id: 'rizq' | 'other') => Array.from(find(`list:${id}`).querySelectorAll<HTMLElement>('[data-row-id]')).map((el) => el.dataset.rowId);

/** палец: долгое нажатие и ведение по точкам; hold — сколько стоять в каждой. Возвращает отпускание */
export async function grab(el: Element, from: number) {
  const point = (x: number, y: number) => ({ clientX: x, clientY: y, identifier: 1, target: el });
  let last = point(100, from);
  fireEvent.touchStart(el, { touches: [last], changedTouches: [last] });
  await wait(420);
  return {
    async move(y: number, hold = 30, dx = 0) {
      last = point(100 + dx, y);
      fireEvent.touchMove(el, { touches: [last], changedTouches: [last] });
      await wait(hold);
    },
    async release() {
      fireEvent.touchEnd(el, { touches: [], changedTouches: [last] });
      await wait(60);
    }
  };
}

export const grabTask = (id: string) => grab(find(`task:${id}`), topOf(`task:${id}`) + 25);
export const grabBlock = (name: string, id: string) => grab(screen.getByRole('button', { name: new RegExp(`(Свернуть|Развернуть) «${name}»`) }), topOf(id) + 25);
