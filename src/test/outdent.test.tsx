import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY } from './setup';
import { swipe, swipeAnd } from './swipe';
import { normalize } from '../utils/userData';

const rows = () => Array.from(document.querySelectorAll('[data-row-id]')).map((el) => el.getAttribute('aria-label'));
const get = (title: string) => appState.tasks.find((t) => t.title === title)!;

/** то, что уйдёт в облако и вернётся */
const reloaded = () => normalize(JSON.parse(JSON.stringify({ tasks: appState.tasks, prayerItemsMigrated: true })))!.tasks;

describe('вложить свайпом вправо и вынести свайпом влево', () => {
  it.each(['кнопкой «Вынести»', 'полным свайпом'])('список сферы: %s', async (how) => {
    const tasks = ['А', 'Б', 'В'].map((t) => makeTask(t, { sphere: 'rizq' }));
    const view = renderApp('/sphere/rizq', { tasks });
    await swipe('Б', 90);
    expect(get('Б').parentId).toBe(tasks[0].id);
    if (how === 'полным свайпом') await swipe('Б', -260);else
    await swipeAnd('Б', 'Вынести');
    expect(get('Б')).toBeTruthy();
    expect(get('Б').parentId).toBeUndefined();
    expect(rows()).toEqual(['А', 'Б', 'В']);

    const saved = reloaded();
    expect(saved.find((t) => t.title === 'Б')).not.toHaveProperty('parentId');
    view.unmount();
    renderApp('/sphere/rizq', { tasks: saved });
    expect(rows()).toEqual(['А', 'Б', 'В']);
  });

  it('блок намаза: остаётся в нём, сразу под бывшим родителем', async () => {
    const user = userEvent.setup();
    const p = { sphere: 'faith', prayerId: 'asr' as const, date: TEST_TODAY };
    // «В» привязано к намазу из другой сферы, порядок у него между «А» и «Г»
    const tasks = [
    makeTask('А', { ...p, order: 10 }), makeTask('Б', { ...p, order: 11 }),
    makeTask('В', { ...p, sphere: 'health', order: 12 }), makeTask('Г', { ...p, order: 100 })];

    const view = renderApp('/today', { tasks });
    await user.click(screen.getByRole('button', { name: 'Показать дела: Аср' }));
    await swipe('Б', 90);
    expect(get('Б').parentId).toBe(tasks[0].id);
    await swipeAnd('Б', 'Вынести');
    expect(get('Б')).toMatchObject({ prayerId: 'asr', parentId: undefined });
    expect(rows()).toEqual(['А', 'Б', 'В', 'Г']);
    const saved = reloaded();
    view.unmount();
    renderApp('/today', { tasks: saved });
    await user.click(screen.getByRole('button', { name: 'Показать дела: Аср' }));
    expect(rows()).toEqual(['А', 'Б', 'В', 'Г']);
  });

  it('старые данные без order: тоже сразу под бывшим родителем', async () => {
    const tasks = ['А', 'Б', 'В'].map((t) => makeTask(t, { sphere: 'rizq', order: undefined }));
    renderApp('/sphere/rizq', { tasks });
    await swipe('Б', 90);
    await swipeAnd('Б', 'Вынести');
    expect(get('Б').parentId).toBeUndefined();
    expect(rows()).toEqual(['А', 'Б', 'В']);
  });

  it('обычное дело: свайп влево по-прежнему открывает «Удалить», полный — удаляет', async () => {
    renderApp('/sphere/rizq', { tasks: ['А', 'Б'].map((t) => makeTask(t, { sphere: 'rizq' })) });
    await swipe('Б', -90);
    expect(rows()).toEqual(['А', 'Б']);
    await swipe('А', -260);
    expect(rows()).toEqual(['Б']);
  });

  it('меню: «Сделать обычным делом»', async () => {
    const user = userEvent.setup();
    const a = makeTask('А', { sphere: 'rizq' });
    renderApp('/sphere/rizq', { tasks: [a, makeTask('Б', { sphere: 'rizq', parentId: a.id }), makeTask('В', { sphere: 'rizq' })] });
    fireEvent.contextMenu(screen.getByLabelText('Б'));
    await user.click(screen.getByRole('button', { name: 'Сделать обычным делом' }));
    expect(get('Б').parentId).toBeUndefined();
    expect(rows()).toEqual(['А', 'Б', 'В']);
  });
});
