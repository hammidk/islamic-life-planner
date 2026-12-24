import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY } from './setup';
import { normalize } from '../utils/userData';
import type { Section, Task } from '../types';

/** Строки на экране сверху вниз; открытая карточка создания — «[ ]» */
const rows = () =>
Array.from(document.querySelectorAll<HTMLElement>('[data-row-id], input[aria-label="Название"]')).map((el) =>
el.tagName === 'INPUT' ? '[ ]' : el.getAttribute('aria-label')
);

const nameInput = () => screen.getByRole('textbox', { name: 'Название' }) as HTMLInputElement;

/** курсор — в пустой строке создания */
const expectEmptyFocused = () => {
  expect(nameInput().value).toBe('');
  expect(document.activeElement).toBe(nameInput());
};

type User = ReturnType<typeof userEvent.setup>;

/** тап по названию (первая кнопка строки — кружок, вторая — название) */
const tapTitle = (user: User, title: string) =>
user.click(within(screen.getByLabelText(title)).getAllByRole('button')[1]);

interface Case {
  route: string;
  tasks: Task[];
  sections?: Section[];
  /** раскрыть блок намаза */
  prayer?: string;
}

const open = async (user: User, c: Case) => {
  const view = renderApp(c.route, { tasks: c.tasks, sections: c.sections });
  if (c.prayer) await user.click(screen.getByRole('button', { name: `Показать дела: ${c.prayer}` }));
  return view;
};

const abc = (patch: Partial<Task>) => ['А', 'Б', 'В'].map((t) => makeTask(t, patch));

const lists: [string, () => Case][] = [
['сфера', () => ({ route: '/sphere/rizq', tasks: abc({ sphere: 'rizq' }) })],
['сфера, раздел', () => ({
  route: '/sphere/rizq',
  sections: [{ id: 's1', sphere: 'rizq', title: 'Работа' }],
  tasks: abc({ sphere: 'rizq', sectionId: 's1' })
})],
['страница раздела', () => ({
  route: '/sphere/rizq/section/s1',
  sections: [{ id: 's1', sphere: 'rizq', title: 'Работа' }],
  tasks: abc({ sphere: 'rizq', sectionId: 's1' })
})],
['«Сегодня», «Прочее»', () => ({ route: '/today', tasks: abc({ todayBlock: 'other' }) })],
['«Сегодня», «Удел»', () => ({ route: '/today', tasks: abc({ sphere: 'rizq', todayBlock: 'rizq' }) })],
['«Сегодня», «Удел», раздел', () => ({
  route: '/today',
  sections: [{ id: 's1', sphere: 'rizq', title: 'Работа' }],
  tasks: abc({ sphere: 'rizq', sectionId: 's1', todayBlock: 'rizq' })
})],
['«Сегодня», окно: разное время', () => ({
  route: '/today',
  tasks: ['16:00', '16:30', '17:00'].map((time, i) => makeTask('АБВ'[i], { sphere: 'health', date: TEST_TODAY, time }))
})],
['«Сегодня», окно: одинаковое время', () => ({ route: '/today', tasks: abc({ sphere: 'health', date: TEST_TODAY, time: '16:00' }) })],
['блок намаза', () => ({ route: '/today', prayer: 'Аср', tasks: abc({ sphere: 'faith', prayerId: 'asr', date: TEST_TODAY }) })],
['экран дня, без времени', () => ({ route: '/day/2026-11-05', tasks: abc({ date: '2026-11-05' }) })],
['экран дня, со временем', () => ({ route: '/day/2026-11-05', tasks: abc({ date: '2026-11-05', time: '18:00' }) })],
['одинаковый order (старые данные)', () => ({ route: '/sphere/rizq', tasks: abc({ sphere: 'rizq', order: undefined }) })]];


describe('Enter при правке названия: новая задача сразу под текущей', () => {
  it.each(lists)('%s: А, Enter, «1», Enter, «2», Enter → А, 1, 2, [ ], Б, В', async (_name, make) => {
    const user = userEvent.setup();
    const c = make();
    const view = await open(user, c);
    expect(rows()).toEqual(['А', 'Б', 'В']);

    await tapTitle(user, 'А');
    expect(document.activeElement).toBe(nameInput());
    // ничего не меняем — просто Enter
    await user.keyboard('{Enter}');
    expect(rows()).toEqual(['А', '[ ]', 'Б', 'В']);
    expectEmptyFocused();

    await user.keyboard('1{Enter}');
    expect(rows()).toEqual(['А', '1', '[ ]', 'Б', 'В']);
    expectEmptyFocused();

    await user.keyboard('2{Enter}');
    expect(rows()).toEqual(['А', '1', '2', '[ ]', 'Б', 'В']);
    expectEmptyFocused();

    // Enter на пустой строке — строка исчезает, лишних задач нет
    await user.keyboard('{Enter}');
    expect(rows()).toEqual(['А', '1', '2', 'Б', 'В']);
    expect(appState.tasks).toHaveLength(5);

    // тот же порядок после сохранения и загрузки
    const saved = normalize(JSON.parse(JSON.stringify({ tasks: appState.tasks, sections: c.sections, prayerItemsMigrated: true })))!;
    view.unmount();
    await open(user, { ...c, tasks: saved.tasks });
    expect(rows()).toEqual(['А', '1', '2', 'Б', 'В']);
  });

  it('30 раз подряд: порядок не сбивается', async () => {
    const user = userEvent.setup();
    await open(user, { route: '/sphere/rizq', tasks: abc({ sphere: 'rizq' }) });
    await tapTitle(user, 'А');
    await user.keyboard('{Enter}');
    const names = Array.from({ length: 30 }, (_, i) => `н${i}`);
    for (const n of names) await user.keyboard(`${n}{Enter}`);
    expect(rows()).toEqual(['А', ...names, '[ ]', 'Б', 'В']);
  }, 30000);

  it('последняя задача списка', async () => {
    const user = userEvent.setup();
    await open(user, { route: '/today', tasks: abc({ todayBlock: 'other' }) });
    await tapTitle(user, 'В');
    await user.keyboard('{Enter}1{Enter}');
    expect(rows()).toEqual(['А', 'Б', 'В', '1', '[ ]']);
  });

  it('изменённое название сохраняется', async () => {
    const user = userEvent.setup();
    await open(user, { route: '/sphere/rizq', tasks: abc({ sphere: 'rizq' }) });
    await tapTitle(user, 'А');
    await user.keyboard('!{Enter}');
    expect(rows()).toEqual(['А!', '[ ]', 'Б', 'В']);
  });

  it('тап мимо: пустая строка исчезает без задачи, с текстом — задача остаётся на месте', async () => {
    const user = userEvent.setup();
    await open(user, { route: '/sphere/rizq', tasks: abc({ sphere: 'rizq' }) });
    await tapTitle(user, 'А');
    await user.keyboard('{Enter}');
    await user.click(document.body);
    expect(rows()).toEqual(['А', 'Б', 'В']);

    await tapTitle(user, 'А');
    await user.keyboard('{Enter}1');
    await user.click(document.body);
    expect(rows()).toEqual(['А', '1', 'Б', 'В']);
  });
});

describe('что наследует новая задача', () => {
  const chain = async (c: Case, target: string) => {
    const user = userEvent.setup();
    await open(user, c);
    await tapTitle(user, target);
    await user.keyboard('{Enter}1{Enter}2{Enter}');
    return ['1', '2'].map((t) => appState.tasks.find((x) => x.title === t)!);
  };

  it('повторяющаяся на экране дня: дата — открытый день, повтора нет', async () => {
    const tasks = [
    makeTask('А', { date: '2026-10-01', repeat: { kind: 'daily' }, duration: 40, description: 'заметка' }),
    makeTask('Б', { date: '2026-11-05' })];

    const created = await chain({ route: '/day/2026-11-05', tasks }, 'А');
    expect(rows()).toEqual(['А', '1', '2', '[ ]', 'Б']);
    created.forEach((t) => {
      expect(t.date).toBe('2026-11-05');
      expect(t.repeat).toBeUndefined();
      expect(t.duration).toBeUndefined();
      expect(t.description).toBeUndefined();
    });
  });

  it('повторяющаяся в сфере: дата — сегодня', async () => {
    const created = await chain(
      { route: '/sphere/rizq', tasks: [makeTask('А', { sphere: 'rizq', date: '2026-10-01', repeat: { kind: 'daily' } })] }, 'А');
    created.forEach((t) => expect(t).toMatchObject({ date: TEST_TODAY, sphere: 'rizq' }));
  });

  it('повторяющаяся в блоке намаза', async () => {
    const tasks = [
    makeTask('А', { sphere: 'faith', prayerId: 'asr', date: '2026-10-01', repeat: { kind: 'daily' } }),
    makeTask('Б', { sphere: 'faith', prayerId: 'asr', date: TEST_TODAY })];

    const created = await chain({ route: '/today', prayer: 'Аср', tasks }, 'А');
    expect(rows()).toEqual(['А', '1', '2', '[ ]', 'Б']);
    created.forEach((t) => expect(t).toMatchObject({ prayerId: 'asr', sphere: 'faith', date: TEST_TODAY }));
  });

  it('время не наследуется: на «Сегодня» новая держится под текущей полем after', async () => {
    const a = makeTask('А', { sphere: 'health', date: TEST_TODAY, time: '16:00' });
    const day = await chain({ route: '/today', tasks: [a] }, 'А');
    day.forEach((t) => expect(t).toMatchObject({ time: undefined, date: TEST_TODAY, after: `task:${a.id}` }));
  });

  it('в сфере время не наследуется', async () => {
    const created = await chain(
      { route: '/sphere/health', tasks: [makeTask('А', { sphere: 'health', date: TEST_TODAY, time: '16:00' }), makeTask('Б', { sphere: 'health' })] }, 'А');
    expect(rows()).toEqual(['А', '1', '2', '[ ]', 'Б']);
    created.forEach((t) => expect(t).toMatchObject({ date: TEST_TODAY, time: undefined }));
  });

  it('дело без даты в «Прочее» — новое тоже без даты и закреплено (завтра не пропадёт)', async () => {
    const created = await chain({ route: '/today', tasks: [makeTask('А', { todayBlock: 'other' })] }, 'А');
    created.forEach((t) => expect([t.date, t.todayBlock]).toEqual([undefined, 'other']));
  });

  it('подзадача: новая — соседняя подзадача того же родителя', async () => {
    const parent = makeTask('А', { sphere: 'rizq' });
    const tasks = [
    parent,
    makeTask('а1', { sphere: 'rizq', parentId: parent.id }),
    makeTask('а2', { sphere: 'rizq', parentId: parent.id }),
    makeTask('Б', { sphere: 'rizq' })];

    const created = await chain({ route: '/sphere/rizq', tasks }, 'а1');
    expect(rows()).toEqual(['А', 'а1', '1', '2', '[ ]', 'а2', 'Б']);
    created.forEach((t) => expect(t.parentId).toBe(parent.id));
  });

  it('задача с подзадачами: новая — после её подзадач', async () => {
    const parent = makeTask('А', { sphere: 'rizq' });
    const tasks = [parent, makeTask('а1', { sphere: 'rizq', parentId: parent.id }), makeTask('Б', { sphere: 'rizq' })];
    const created = await chain({ route: '/sphere/rizq', tasks }, 'А');
    expect(rows()).toEqual(['А', 'а1', '1', '2', '[ ]', 'Б']);
    created.forEach((t) => expect(t.parentId).toBeUndefined());
  });
});

describe('крайние случаи', () => {
  it('в «Истории» Enter только сохраняет: новой строки там нет', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [makeTask('А', { sphere: 'health', status: 'done', completedOn: TEST_TODAY, date: TEST_TODAY })] });
    await user.click(screen.getByRole('button', { name: /История/ }));
    await tapTitle(user, 'А');
    await user.keyboard('!{Enter}');
    expect(rows()).toEqual(['А!']);
  });

  it('новой задаче выбрали другой день — она ушла из списка, пустая строка осталась на месте', async () => {
    const user = userEvent.setup();
    await open(user, { route: '/day/2026-11-05', tasks: abc({ date: '2026-11-05' }) });
    await tapTitle(user, 'А');
    await user.keyboard('{Enter}1');
    await user.click(screen.getByRole('button', { name: /^Дата/ }));
    await user.click(screen.getByRole('menuitemradio', { name: /Сегодня/ }));
    await user.click(nameInput());
    await user.keyboard('{Enter}');
    expect(rows()).toEqual(['А', '[ ]', 'Б', 'В']);
    expectEmptyFocused();
    await user.keyboard('2{Enter}');
    expect(rows()).toEqual(['А', '2', '[ ]', 'Б', 'В']);
  });
});
