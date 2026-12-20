import { describe, expect, it } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeTask, renderApp } from './renderApp';
import { TEST_TODAY } from './setup';

const historyToggle = () => screen.queryByRole('button', { name: /История/ });
const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

describe('п.1: выполненный намаз — в «Истории», восстанавливается', () => {
  it('отметить Зухр: блока нет в окне, он в «Истории» (+1); снять там — блок вернулся, из истории исчез', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [makeTask('Отчёт', { status: 'done', completedOn: TEST_TODAY })] });
    expect(historyToggle()!.textContent).toContain('1');

    await user.click(screen.getByRole('button', { name: 'Отметить намаз: Зухр' }));
    await wait(600);
    expect(screen.queryByRole('button', { name: 'Отметить намаз: Зухр' })).toBeNull();
    expect(historyToggle()!.textContent).toContain('2');

    await user.click(historyToggle()!);
    const history = historyToggle()!.closest('section') as HTMLElement;
    // строка «время название», намазы раньше дел
    const rows = within(history).getAllByRole('button', { name: /^Отменить выполнение/ });
    expect(rows.map((b) => b.getAttribute('aria-label'))).toEqual(['Отменить выполнение: Зухр', 'Отменить выполнение: Отчёт']);
    expect(history.textContent).toContain('12:40 Зухр');

    await user.click(within(history).getByRole('button', { name: 'Отменить выполнение: Зухр' }));
    expect(screen.getByRole('button', { name: 'Отметить намаз: Зухр' })).toBeTruthy();
    expect(within(history).queryByText(/Зухр/)).toBeNull();
    expect(historyToggle()!.textContent).toContain('1');
  });

  it('задачи намаза остаются привязанными и снова видны после восстановления', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [makeTask('Сунна', { sphere: 'faith', prayerId: 'dhuhr', date: TEST_TODAY })] });
    await user.click(screen.getByRole('button', { name: 'Отметить намаз: Зухр' }));
    await wait(600);
    await user.click(historyToggle()!);
    await user.click(screen.getByRole('button', { name: 'Отменить выполнение: Зухр' }));
    await user.click(screen.getByRole('button', { name: 'Показать дела: Зухр' }));
    expect(screen.getByLabelText('Сунна')).toBeTruthy();
  });
});
