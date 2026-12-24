import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY } from './setup';
import { swipe, swipeAnd } from './swipe';
import { normalize } from '../utils/userData';
import { openForDay } from '../utils/dayClear';
import type { Section, Task } from '../types';

type User = ReturnType<typeof userEvent.setup>;

/** элементы расписания сверху вниз, без «Свободно» */
export const planOrder = () =>
Array.from(document.querySelectorAll<HTMLElement>('[data-plan-id]')).
map((el) => el.dataset.planId!).
filter((id) => !id.startsWith('free:'));

const morning = (afterId: string | null = null, patch: Partial<Section> = {}): Section => ({
  id: 'm', sphere: 'other', title: 'Утренние', today: { afterId }, ...patch
});
const inM = (title: string, patch: Partial<Task> = {}) => makeTask(title, { id: title, todaySectionId: 'm', ...patch });
const block = (title = 'Утренние') => screen.getByRole('region', { name: title });
const rowsIn = (el: HTMLElement) =>
Array.from(el.querySelectorAll<HTMLElement>('[data-row-id], input[aria-label="Название"]')).map((x) =>
x.tagName === 'INPUT' ? '[ ]' : x.getAttribute('aria-label'));

const create = async (user: User, title: string) => {
  await user.click(screen.getByRole('button', { name: 'Создать раздел' }));
  await user.keyboard(`${title}{Enter}`);
};
const menu = async (user: User, item: string) => {
  await user.click(screen.getByRole('button', { name: 'Меню раздела «Утренние»' }));
  await user.click(screen.getByRole('menuitemradio', { name: item }));
};

describe('разделы на «Сегодня»', () => {
  it('создание: Enter, раздел в «Прочем» наверху до Фаджра; пустое название не создаёт', async () => {
    const user = userEvent.setup();
    renderApp('/today');
    await create(user, '');
    expect(appState.sections).toHaveLength(0);
    await create(user, 'Утренние');
    expect(appState.sections).toMatchObject([{ title: 'Утренние', sphere: 'other', today: { afterId: null } }]);
    expect(planOrder()[0]).toBe(`section:${appState.sections[0].id}`);
    expect(planOrder()[1]).toBe('prayer:fajr');
    // дел не появилось: раздел не получается из дела
    expect(appState.tasks).toHaveLength(0);
    // следующий новый — выше
    await create(user, 'Второй');
    expect(planOrder().slice(0, 3)).toEqual([...appState.sections.map((s) => `section:${s.id}`), 'prayer:fajr']);
    expect(appState.sections[0].title).toBe('Второй');
  });

  it('кнопка создания — под расписанием, над «Историей»; поле не меньше 16px', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [makeTask('Готово', { status: 'done', completedOn: TEST_TODAY })] });
    const button = screen.getByRole('button', { name: 'Создать раздел' });
    const after = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(document.querySelector('[data-plan-id="prayer:tahajjud"]')!, button)).toBe(true);
    expect(after(button, screen.getByRole('button', { name: /История/ }))).toBe(true);
    await user.click(button);
    expect(screen.getByRole('textbox', { name: 'Название раздела' }).className).toContain('text-[16px]');
  });

  it('дела: строка «Дело в…» и цепочка Enter; сфера «Прочее», без повтора и даты', async () => {
    const user = userEvent.setup();
    renderApp('/today', { sections: [morning()] });
    await user.click(screen.getByRole('textbox', { name: 'Дело в «Утренние»' }));
    await user.keyboard('Вода{Enter}Зарядка{Enter}');
    expect(rowsIn(block())).toEqual(['Вода', 'Зарядка']);
    await user.click(within(screen.getByLabelText('Вода')).getAllByRole('button')[1]);
    await user.keyboard('{Enter}Душ{Enter}Чай{Enter}');
    expect(rowsIn(block())).toEqual(['Вода', 'Душ', 'Чай', '[ ]', 'Зарядка']);
    expect(appState.tasks).toHaveLength(4);
    appState.tasks.forEach((t) =>
    expect([t.todaySectionId, t.sphere, t.sectionId, t.date, t.repeat]).toEqual(['m', 'other', undefined, undefined, undefined])
    );
    // в «Прочем» их нет
    expect(rowsIn(document.querySelector('[data-plan-id="list:other"]')!)).toEqual([]);
  });

  it('подзадача свайпом вправо и обратно внутри раздела', async () => {
    renderApp('/today', { sections: [morning()], tasks: [inM('а'), inM('б')] });
    await swipe('б', 90);
    expect(appState.tasks.find((t) => t.id === 'б')).toMatchObject({ parentId: 'а', todaySectionId: 'm' });
    expect(rowsIn(block())).toEqual(['а', 'б']);
    await swipeAnd('б', 'Вынести');
    expect(appState.tasks.find((t) => t.id === 'б')!.parentId).toBeUndefined();
  });

  it('видны открытые дела с любой датой и временем; повтор — только в свой день; ни одно не показано дважды', () => {
    const tasks = [
    inM('без даты'), inM('на будущее', { date: '2026-12-01' }), inM('вчерашнее', { date: '2026-11-02' }),
    inM('со временем', { date: TEST_TODAY, time: '16:00' }), inM('под намазом', { date: TEST_TODAY, after: 'prayer:asr' }),
    inM('ежедневное', { date: '2026-10-01', repeat: { kind: 'daily' } }),
    // 03.11.2026 — вторник (1), 0 = Пн
    inM('по вторникам', { repeat: { kind: 'weekdays', days: [1] } }), inM('по средам', { repeat: { kind: 'weekdays', days: [2] } }),
    inM('готово', { status: 'done', completedOn: TEST_TODAY }),
    inM('отмечено', { date: '2026-10-01', repeat: { kind: 'daily' }, doneDates: [TEST_TODAY] })];

    renderApp('/today', { sections: [morning()], tasks });
    const visible = ['без даты', 'на будущее', 'вчерашнее', 'со временем', 'под намазом', 'ежедневное', 'по вторникам'];
    expect(rowsIn(block())).toEqual(visible);
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(visible.length);
  });

  it('выполненное дело уходит в «Историю», раздел с открытым остаётся; свернуть', async () => {
    const user = userEvent.setup();
    renderApp('/today', { sections: [morning()], tasks: [inM('Вода', { date: '2026-10-01', repeat: { kind: 'daily' } }), inM('Зарядка')] });
    await user.click(screen.getByRole('button', { name: 'Выполнить: Вода' }));
    await screen.findByRole('button', { name: /История/ });
    expect(appState.tasks[0].doneDates).toEqual([TEST_TODAY]);
    expect(rowsIn(block())).toEqual(['Зарядка']);
    await user.click(screen.getByRole('button', { name: 'Свернуть «Утренние»' }));
    expect(screen.queryByRole('textbox', { name: 'Дело в «Утренние»' })).toBeNull();
  });

  it('переименовать; удалить — дела остаются в расписании', async () => {
    const user = userEvent.setup();
    renderApp('/today', { sections: [morning()], tasks: [inM('Вода', { date: TEST_TODAY, repeat: { kind: 'daily' } })] });
    await menu(user, 'Переименовать');
    const field = screen.getByRole('textbox', { name: 'Новое название раздела' });
    await user.clear(field);
    await user.type(field, 'Утренние привычки{Enter}');
    expect(appState.sections[0].title).toBe('Утренние привычки');

    // долгое нажатие / правая кнопка на заголовке — то же меню
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Свернуть «Утренние привычки»' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Удалить раздел' }));
    await user.click(within(screen.getByRole('dialog', { name: /Удалить раздел/ })).getByRole('button', { name: 'Удалить' }));
    expect(appState.sections).toHaveLength(0);
    expect(appState.tasks[0].todaySectionId).toBeUndefined();
    expect(screen.getByLabelText('Вода').closest('[data-plan-id]')).toBeNull();
  });

  it('весь день выполнен — раздел скрыт; открытое дело раздела на другую дату — не выполнен', () => {
    const all = { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, tahajjud: true };
    const data = { sections: [morning()], prayersByDate: { [TEST_TODAY]: all }, dayEndDone: { [TEST_TODAY]: true as const } };
    const view = renderApp('/today', data);
    expect(planOrder()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Создать раздел' })).toBeNull();
    view.unmount();
    const later = inM('позже', { date: '2026-12-01' });
    expect(openForDay([later], TEST_TODAY)).toEqual([]);
    expect(openForDay([later], TEST_TODAY, new Set(['m']))).toEqual([later]);
    renderApp('/today', { ...data, tasks: [later] });
    expect(rowsIn(block())).toEqual(['позже']);
  });

  it('обычный раздел «Прочего» (без today) на «Сегодня» не появляется', () => {
    renderApp('/today', { sections: [{ id: 'm', sphere: 'other', title: 'Утренние' }], tasks: [inM('Вода', { todaySectionId: undefined, sectionId: 'm', todayBlock: 'other' })] });
    expect(screen.queryByRole('region', { name: 'Утренние' })).toBeNull();
    expect(screen.getByLabelText('Вода').closest('[data-plan-id="list:other"]')).not.toBeNull();
  });

  it('нормализация: старые разделы как есть, today читается, битое убирается', () => {
    const old = { id: 'a', sphere: 'rizq', title: 'А' };
    const read = (s: object) => normalize({ tasks: [], sections: [s], prayerItemsMigrated: true })!.sections[0];
    expect(read(old)).toEqual(old);
    expect(read(morning('prayer:dhuhr'))).toEqual(morning('prayer:dhuhr'));
    expect(read({ ...old, today: 5 })).toEqual(old);
    expect(read({ ...old, today: { afterId: 7 } })).toEqual({ ...old, today: { afterId: null } });
  });

  it('экран раздела сферы: «Новый раздел» создаёт раздел той же сферы и открывает его', async () => {
    const user = userEvent.setup();
    renderApp('/sphere/rizq/section/s1', { sections: [{ id: 's1', sphere: 'rizq', title: 'Работа' }] });
    await user.click(screen.getByRole('button', { name: 'Новый раздел' }));
    await user.keyboard('Ремонт{Enter}');
    expect(appState.sections[1]).toMatchObject({ sphere: 'rizq', title: 'Ремонт' });
    expect(appState.sections[1]).not.toHaveProperty('today');
    expect(screen.getByRole('heading', { name: 'Ремонт' })).toBeTruthy();
  });
});
