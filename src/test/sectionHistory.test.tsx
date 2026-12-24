import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay } from './setup';
import { wait } from './swipe';
import type { Section, Task } from '../types';

const DAILY = { kind: 'daily' as const };
const sec: Section = { id: 's', sphere: 'other', title: 'Утро', today: { afterId: 'prayer:dhuhr' } };
const inS = (title: string, patch: Partial<Task> = {}) =>
makeTask(title, { id: title, todaySectionId: 's', date: TEST_TODAY, repeat: DAILY, ...patch });

const region = () => screen.queryByRole('region', { name: 'Утро' });
const historyGroup = () => screen.queryByRole('group', { name: 'Раздел «Утро»' });
const planIds = () => Array.from(document.querySelectorAll<HTMLElement>('[data-plan-id]')).map((e) => e.dataset.planId!).filter((i) => !i.startsWith('free:'));
const mark = async (user: ReturnType<typeof userEvent.setup>, title: string) => {
  await user.click(screen.getByRole('button', { name: `Выполнить: ${title}` }));
  await wait(600);
};

describe('раздел «Сегодня» уходит в «Историю»', () => {
  it('одно дело выполнено — на месте; все — в «Истории» одной строкой; снятие возвращает на то же место', async () => {
    const user = userEvent.setup();
    renderApp('/today', { sections: [sec], tasks: [inS('Вода'), inS('Зарядка'), inS('Стакан', { parentId: 'Вода' })] });
    const before = planIds();
    await mark(user, 'Зарядка');
    expect(region()).toBeTruthy();
    const toggle = screen.getByRole('button', { name: /История/ });
    await user.click(toggle);
    expect(historyGroup()).toBeNull();

    // подзадача выполнена вместе с делом
    await mark(user, 'Вода');
    expect(region()).toBeNull();
    expect(toggle.textContent).toContain('История · 1');
    const group = historyGroup()!;
    expect(group.textContent).toContain('Утро');
    expect(Array.from(group.querySelectorAll('[data-row-id]')).map((e) => e.getAttribute('aria-label'))).toEqual(['Вода', 'Стакан', 'Зарядка']);
    expect(within(group).getByLabelText('Стакан').closest('.border-l')).toBeTruthy();

    await user.click(within(group).getByRole('button', { name: 'Отменить выполнение: Стакан' }));
    expect(historyGroup()).toBeNull();
    expect(region()).toBeTruthy();
    expect(planIds()).toEqual(before);
  });

  it('открытая подзадача не даёт разделу уйти; пустой раздел остаётся', () => {
    const view = renderApp('/today', { sections: [sec], tasks: [inS('Вода', { doneDates: [TEST_TODAY] }), inS('Стакан', { parentId: 'Вода' })] });
    expect(region()).toBeTruthy();
    view.unmount();
    renderApp('/today', { sections: [sec] });
    expect(region()).toBeTruthy();
    expect(screen.queryByRole('button', { name: /История/ })).toBeNull();
  });

  it('дело, добавленное в раздел из сферы, возвращает его; завтра ежедневные дела снова открыты', async () => {
    const user = userEvent.setup();
    const tasks = [inS('Вода', { doneDates: [TEST_TODAY] })];
    const view = renderApp('/today', { sections: [sec], tasks });
    expect(region()).toBeNull();
    view.unmount();

    const page = renderApp('/sphere/health', { sections: [sec], tasks: [...tasks, makeTask('Новое', { sphere: 'health' })] });
    fireEvent.contextMenu(screen.getByLabelText('Новое'));
    await user.click(await screen.findByRole('button', { name: /Добавить на «Сегодня»/ }));
    await user.click(await screen.findByRole('button', { name: 'Утро' }));
    const next = appState.tasks;
    expect(next.map((t) => t.title)).toContain('Новое');
    page.unmount();
    const again = renderApp('/today', { sections: [sec], tasks: next });
    expect(within(region()!).getByLabelText('Новое')).toBeTruthy();
    again.unmount();

    setTestDay('2026-11-04');
    renderApp('/today', { sections: [sec], tasks });
    expect(within(region()!).getByLabelText('Вода')).toBeTruthy();
  });

  it('соседний раздел перемещается, не застревая на ушедшем в «Историю»', async () => {
    const user = userEvent.setup();
    const other: Section = { id: 'o', sphere: 'other', title: 'Другой', today: { afterId: 'prayer:dhuhr' } };
    renderApp('/today', { sections: [sec, other], tasks: [inS('Вода', { doneDates: [TEST_TODAY] })] });
    await user.click(screen.getByRole('button', { name: 'Меню раздела «Другой»' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Опустить' }));
    expect(planIds().indexOf('section:o')).toBe(planIds().indexOf('prayer:asr') + 1);
  });
});
