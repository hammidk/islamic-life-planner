import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay } from './setup';
import { wait } from './swipe';
import { normalize } from '../utils/userData';
import type { Section } from '../types';

type User = ReturnType<typeof userEvent.setup>;
const NEXT = '2026-11-04';
const block = (id: 'rizq' | 'other' = 'other') => document.querySelector<HTMLElement>(`[data-plan-id="list:${id}"]`)!;
const rows = (el: HTMLElement) => Array.from(el.querySelectorAll('[data-row-id]')).map((r) => r.getAttribute('aria-label'));
const reload = () => normalize(JSON.parse(JSON.stringify({ tasks: appState.tasks, sections: appState.sections, prayerItemsMigrated: true })))!.tasks;
const addInBlock = async (user: User, id: 'rizq' | 'other', text: string) => {
  await user.click(within(block(id)).getByRole('button', { name: 'Добавить задачу' }));
  await user.keyboard(text);
};

describe('«Прочее» и «Удел» на «Сегодня»: только закреплённое', () => {
  it.each(['other', 'rizq'] as const)('%s: незакреплённое — только на экране сферы; булавка закрепляет и открепляет', async (sphere) => {
    const user = userEvent.setup();
    const tasks = [makeTask('Хлеб', { sphere }), makeTask('Сахар', { sphere, todayBlock: sphere })];
    let view = renderApp('/today', { tasks });
    expect(rows(block(sphere))).toEqual(['Сахар']);
    expect(screen.queryByLabelText('Хлеб')).toBeNull();
    view.unmount();

    view = renderApp(`/sphere/${sphere}`, { tasks });
    expect(rows(document.body)).toEqual(['Хлеб', 'Сахар']);
    const pin = screen.getByRole('button', { name: 'Показывать «Хлеб» на «Сегодня»' });
    expect(pin.getAttribute('aria-pressed')).toBe('false');
    expect(pin.querySelector('svg')!.getAttribute('fill')).toBe('none');
    await user.click(pin);
    const on = screen.getByRole('button', { name: 'Не показывать «Хлеб» на «Сегодня»' });
    expect(on.querySelector('svg')!.getAttribute('fill')).toBe('currentColor');
    expect([appState.tasks[0].todayBlock, appState.tasks[0].date]).toEqual([sphere, undefined]);
    await user.click(screen.getByRole('button', { name: 'Не показывать «Сахар» на «Сегодня»' }));
    const saved = reload();
    view.unmount();
    renderApp('/today', { tasks: saved });
    expect(rows(block(sphere))).toEqual(['Хлеб']);
  });

  it('тот же пункт в меню; у других сфер, намазов и дел раздела «Сегодня» его нет', async () => {
    const user = userEvent.setup();
    const sections: Section[] = [{ id: 't', sphere: 'other', title: 'Утро', today: { afterId: null } }];
    const view = renderApp('/sphere/other', { sections, tasks: [makeTask('Хлеб'), makeTask('Вода', { todaySectionId: 't' })] });
    fireEvent.contextMenu(screen.getByLabelText('Хлеб'));
    await user.click(await screen.findByRole('button', { name: 'Показывать на «Сегодня»' }));
    expect(appState.tasks[0].todayBlock).toBe('other');
    expect(screen.queryByRole('button', { name: /«Вода» на «Сегодня»/ })).toBeNull();
    view.unmount();
    renderApp('/sphere/health', { tasks: [makeTask('Зал', { sphere: 'health' })] });
    fireEvent.contextMenu(screen.getByLabelText('Зал'));
    await screen.findByRole('button', { name: /Добавить на «Сегодня»/ });
    expect(screen.queryByRole('button', { name: 'Показывать на «Сегодня»' })).toBeNull();
  });

  it('создано в блоке — закреплено, есть завтра и послезавтра; выполнено — в «Истории», назавтра нет', async () => {
    const user = userEvent.setup();
    let view = renderApp('/today');
    await addInBlock(user, 'rizq', 'Отчёт{Enter}Счёт{Enter}{Enter}');
    expect(rows(block('rizq'))).toEqual(['Отчёт', 'Счёт']);
    appState.tasks.forEach((t) => expect(t).toMatchObject({ sphere: 'rizq', todayBlock: 'rizq', date: undefined }));
    let saved = reload();
    view.unmount();
    setTestDay(NEXT);
    view = renderApp('/today', { tasks: saved });
    expect(rows(block('rizq'))).toEqual(['Отчёт', 'Счёт']);
    await user.click(screen.getByRole('button', { name: 'Выполнить: Отчёт' }));
    await wait(600);
    expect(rows(block('rizq'))).toEqual(['Счёт']);
    expect(screen.getByRole('button', { name: /История/ }).textContent).toContain('1');
    saved = reload();
    view.unmount();
    setTestDay('2026-11-05');
    renderApp('/today', { tasks: saved });
    expect(rows(block('rizq'))).toEqual(['Счёт']);
  });

  it('«Добавить задачу» есть в пустом блоке и когда всё выполнено; в свёрнутом нет', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [makeTask('Хлеб', { todayBlock: 'other', status: 'done', completedOn: TEST_TODAY })] });
    (['rizq', 'other'] as const).forEach((id) => {
      expect(rows(block(id))).toEqual([]);
      expect(within(block(id)).getByRole('button', { name: 'Добавить задачу' })).toBeTruthy();
    });
    await addInBlock(user, 'other', 'Молоко{Enter}{Enter}');
    const el = block();
    const last = el.querySelector('[data-row-id]')!;
    expect(last.compareDocumentPosition(within(el).getByRole('button', { name: 'Добавить задачу' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(within(el).getByRole('button', { name: 'Свернуть «Прочее»' }));
    expect(within(el).queryByRole('button', { name: 'Добавить задачу' })).toBeNull();
  });

  it('на сегодня, но не закреплено — в расписании; закреплено со временем — только в блоке', () => {
    renderApp('/today', { tasks: [
      makeTask('Почта', { date: TEST_TODAY }), makeTask('Звонок', { date: TEST_TODAY, time: '16:00' }),
      makeTask('Банк', { date: TEST_TODAY, time: '17:00', todayBlock: 'other' })] });
    expect(rows(block())).toEqual(['Банк']);
    expect(block().textContent).toMatch(/17:00/);
    expect(rows(document.body).filter((r) => r === 'Банк')).toHaveLength(1);
    ['Почта', 'Звонок'].forEach((t) => expect(screen.getByLabelText(t).closest('[data-plan-id]')).toBeNull());
  });

  it('«+» на «Сегодня»: дело без даты не пропадает — «Прочее» закреплено, другая сфера стоит на сегодня', async () => {
    const user = userEvent.setup();
    renderApp('/today');
    // «+» снизу экрана: карточка наверху списка
    await user.click(screen.getAllByRole('button', { name: /Создать|Добавить дело|Новое дело/ }).find((b) => b.closest('nav'))!);
    await user.keyboard('Хлеб{Enter}');
    expect(appState.tasks[0]).toMatchObject({ todayBlock: 'other', date: undefined });
    expect(rows(block())).toEqual(['Хлеб']);
    await user.click(screen.getByRole('button', { name: /^Сфера/ }));
    await user.click(within(await screen.findByRole('dialog', { name: /Сфера/ })).getByRole('button', { name: /Здоровье/ }));
    await user.type(screen.getByRole('textbox', { name: 'Название' }), 'Витамины{Enter}');
    expect(appState.tasks.find((t) => t.title === 'Витамины')).toMatchObject({ sphere: 'health', date: TEST_TODAY });
    expect(screen.getByLabelText('Витамины')).toBeTruthy();
  });

  it('в раздел «Сегодня» или к намазу — закрепление снимается; подзадачи закрепляются вместе с делом', async () => {
    const user = userEvent.setup();
    const sections: Section[] = [{ id: 't', sphere: 'other', title: 'Утро', today: { afterId: null } }];
    renderApp('/sphere/other', { sections, tasks: [makeTask('Дом', { id: 'д' }), makeTask('Окна', { parentId: 'д' })] });
    await user.click(screen.getByRole('button', { name: 'Показывать «Дом» на «Сегодня»' }));
    expect(appState.tasks.map((t) => t.todayBlock)).toEqual(['other', 'other']);
    fireEvent.contextMenu(screen.getByLabelText('Дом'));
    await user.click(await screen.findByRole('button', { name: /Добавить на «Сегодня»/ }));
    await user.click(await screen.findByRole('button', { name: 'Утро' }));
    expect(appState.tasks.map((t) => [t.todayBlock, t.todaySectionId])).toEqual([[undefined, 't'], [undefined, 't']]);
  });

  it('старые данные: само ничего не закрепляется, мусор убирается, повтор без изменений', () => {
    const raw = { tasks: [makeTask('а'), { ...makeTask('б'), todayBlock: 'мусор' }, makeTask('в', { todayBlock: 'rizq' }), makeTask('г', { todayBlock: 'rizq', prayerId: 'fajr' })], sections: [], prayerItemsMigrated: true };
    const once = normalize(JSON.parse(JSON.stringify(raw)))!;
    expect(once.tasks.map((t) => t.todayBlock)).toEqual([undefined, undefined, 'rizq', undefined]);
    expect(normalize(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});
