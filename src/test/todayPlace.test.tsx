import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay, testLive } from './setup';
import { setLiveSnapshot } from '../utils/live';
import { wait } from './swipe';
import { normalize } from '../utils/userData';
import type { Section } from '../types';

type User = ReturnType<typeof userEvent.setup>;
const DAY1 = '2026-12-24';
const DAY2 = '2026-12-25';
const sec = (id: string, title = id): Section => ({ id, sphere: 'other', title, today: { afterId: null } });
const region = (title: string) => screen.queryByRole('region', { name: title });
/** данные так, как их прочитает приложение после перезапуска */
const reload = () => {
  const saved = normalize(JSON.parse(JSON.stringify({ tasks: appState.tasks, sections: appState.sections, prayerItemsMigrated: true })))!;
  return { tasks: saved.tasks, sections: saved.sections };
};
const pickInMenu = async (user: User, title: string, option: string) => {
  fireEvent.contextMenu(screen.getByLabelText(title));
  await user.click(await screen.findByRole('button', { name: /^Добавить на «Сегодня»/ }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Добавить на «Сегодня»' })).getByRole('button', { name: option }));
  await wait(50);
};

describe('раздел «Сегодня» живёт только на «Сегодня»', () => {
  it('создан и заполнен 24.12, всё выполнено — 25.12 после перезапуска раздел на месте', async () => {
    const user = userEvent.setup();
    setTestDay(DAY1);
    let view = renderApp('/today');
    await user.click(screen.getByRole('button', { name: 'Создать раздел' }));
    await user.keyboard('Утренние привычки{Enter}');
    await user.click(screen.getByRole('textbox', { name: 'Дело в «Утренние привычки»' }));
    await user.keyboard('Вода{Enter}');
    const id = appState.sections[0].id;
    const [task] = appState.tasks;
    expect([task.sphere, task.todaySectionId, task.sectionId, task.repeat]).toEqual(['other', id, undefined, undefined]);
    await user.click(screen.getByRole('button', { name: 'Выполнить: Вода' }));
    await wait(600);
    const data = reload();
    view.unmount();

    setTestDay(DAY2);
    view = renderApp('/today', data);
    expect(region('Утренние привычки')).toBeTruthy();
    expect(screen.queryByLabelText('Вода')).toBeNull();
  });

  it('пустой раздел и раздел с невыполненным делом на следующий день тоже на месте; дело не повторяется, но и не теряется', () => {
    setTestDay(DAY2);
    renderApp('/today', { sections: [sec('пустой'), sec('с делом')], tasks: [makeTask('Вода', { todaySectionId: 'с делом', date: DAY1 })] });
    expect(region('пустой')).toBeTruthy();
    expect(within(region('с делом')!).getByLabelText('Вода')).toBeTruthy();
  });

  it('времена намазов на новый день не загрузились — раздел и его дела всё равно на экране', () => {
    setTestDay(DAY2);
    Object.assign(testLive, { status: 'error', prayers: testLive.prayers.map((p) => ({ ...p, time: '––:––' })) });
    setLiveSnapshot(testLive);
    renderApp('/today', { sections: [sec('Утро')], tasks: [makeTask('Вода', { todaySectionId: 'Утро' })] });
    expect(within(region('Утро')!).getByLabelText('Вода')).toBeTruthy();
    expect(screen.getAllByLabelText('Вода')).toHaveLength(1);
  });

  it('его нет на экране сферы, в её подразделах, в выборе раздела и в «Переместить в список»', async () => {
    const user = userEvent.setup();
    const data = { sections: [sec('t', 'Утро'), { id: 's', sphere: 'other', title: 'Дом' }], tasks: [makeTask('Вода', { id: 'в', todaySectionId: 't' })] };
    let view = renderApp('/sphere/other', data);
    expect(screen.queryByText('Утро')).toBeNull();
    expect(screen.getByText('Дом')).toBeTruthy();
    expect(screen.getByLabelText('Вода')).toBeTruthy();
    fireEvent.contextMenu(screen.getByLabelText('Вода'));
    await user.click(await screen.findByRole('button', { name: /Переместить в список/ }));
    const move = await screen.findByRole('dialog', { name: 'Переместить в список' });
    expect(within(move).queryByText('Утро')).toBeNull();
    expect(within(move).getByText('Дом')).toBeTruthy();
    view.unmount();
    view = renderApp('/task/в', data);
    await user.click(screen.getByRole('button', { name: /^Раздел/ }));
    const pick = await screen.findByRole('dialog', { name: /Раздел/ });
    expect(within(pick).queryByText('Утро')).toBeNull();
    expect(within(pick).getByText('Дом')).toBeTruthy();
  });

  it('дело «Здоровья» добавлено в раздел: видно в разделе со временем и на экране сферы, больше нигде', async () => {
    const user = userEvent.setup();
    const data = { sections: [sec('t', 'Утро')], tasks: [makeTask('Разминка', { id: 'р', sphere: 'health', date: TEST_TODAY, time: '22:00' })] };
    let view = renderApp('/sphere/health', data);
    await pickInMenu(user, 'Разминка', 'Утро');
    expect(appState.tasks[0]).toMatchObject({ sphere: 'health', todaySectionId: 't', time: '22:00' });
    expect(screen.getByLabelText('Разминка')).toBeTruthy();
    const saved = reload();
    view.unmount();
    view = renderApp('/today', saved);
    expect(screen.getAllByLabelText('Разминка')).toHaveLength(1);
    const row = within(region('Утро')!).getByLabelText('Разминка');
    expect(row.textContent).toMatch(/22:00.*Разминка/);

    await pickInMenu(user, 'Разминка', 'Убрать с «Сегодня»');
    expect(appState.tasks[0]).toMatchObject({ sphere: 'health', todaySectionId: undefined });
  });

  it('карточка дела: строка «На «Сегодня»», «Без раздела» и «Убрать»', async () => {
    const user = userEvent.setup();
    renderApp('/task/к', { sections: [sec('t', 'Утро')], tasks: [makeTask('Книга', { id: 'к', sphere: 'knowledge' })] });
    const open = () => user.click(screen.getByRole('button', { name: /^На «Сегодня»/ }));
    await open();
    await user.click(await screen.findByRole('button', { name: 'Утро' }));
    expect(appState.tasks[0].todaySectionId).toBe('t');
    await open();
    await user.click(await screen.findByRole('button', { name: 'Без раздела' }));
    expect(appState.tasks[0]).toMatchObject({ todaySectionId: undefined, date: TEST_TODAY });
    await open();
    await user.click(await screen.findByRole('button', { name: 'Убрать с «Сегодня»' }));
    expect(appState.tasks[0].date).toBeUndefined();
    expect(appState.tasks[0].sphere).toBe('knowledge');
  });

  it('подзадачи переходят в раздел вместе с делом и создаются в нём же', async () => {
    const user = userEvent.setup();
    renderApp('/sphere/health', { sections: [sec('t', 'Утро')], tasks: [makeTask('Зал', { id: 'з', sphere: 'health' }), makeTask('Пресс', { sphere: 'health', parentId: 'з' })] });
    await pickInMenu(user, 'Зал', 'Утро');
    expect(appState.tasks.map((t) => t.todaySectionId)).toEqual(['t', 't']);
  });

  it('старые данные: sectionId раздела «Сегодня» становится todaySectionId; повторный запуск ничего не меняет', () => {
    const raw = { tasks: [makeTask('Вода', { id: 'a', sectionId: 't' }), makeTask('Дом', { id: 'b', sectionId: 's' })], sections: [sec('t'), { id: 's', sphere: 'other', title: 'Дом' }], prayerItemsMigrated: true };
    const once = normalize(JSON.parse(JSON.stringify(raw)))!;
    expect(once.tasks[0].todaySectionId).toBe('t');
    expect(once.tasks[0]).not.toHaveProperty('sectionId');
    expect(once.tasks[1]).toMatchObject({ sectionId: 's' });
    expect(once.tasks[1]).not.toHaveProperty('todaySectionId');
    expect(normalize(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});
