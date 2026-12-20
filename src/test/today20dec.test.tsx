import { describe, expect, it } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { normalize } from '../utils/userData';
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

describe('п.2: «Завершение дня» — кружок выполняет и отправляет в «Историю»', () => {
  it('тап по кружку: строка ушла в «Историю»; тап там — вернулась в окно Иша', async () => {
    const user = userEvent.setup();
    renderApp('/today');
    const circle = screen.getByRole('button', { name: 'Выполнить: Завершение дня' });
    expect(circle.className).toContain('p-[10.5px]'); // область 44px
    await user.click(circle);
    expect(appState.dayEndDone).toEqual({ [TEST_TODAY]: true });
    expect(screen.queryByRole('button', { name: 'Выполнить: Завершение дня' })).toBeNull();
    expect(document.querySelector('[data-plan-id="dayEnd"]')).toBeNull();

    await user.click(historyToggle()!);
    const history = historyToggle()!.closest('section') as HTMLElement;
    expect(history.textContent).toContain('Завершение дня');
    await user.click(within(history).getByRole('button', { name: 'Отменить выполнение: Завершение дня' }));
    expect(appState.dayEndDone).toEqual({});
    expect(screen.getByRole('button', { name: 'Выполнить: Завершение дня' })).toBeTruthy();
    // под блоком Иша
    const isha = document.querySelector('[data-plan-id="prayer:isha"]')!;
    expect(isha.nextElementSibling?.getAttribute('data-plan-id')).toBe('dayEnd');
  });

  it('тап по названию открывает запись дня и не меняет отметку', async () => {
    const user = userEvent.setup();
    renderApp('/today');
    await user.click(screen.getByRole('button', { name: /Завершение дня.*Благодарность/ }));
    expect(screen.queryByRole('heading', { name: 'Сегодня' })).toBeNull();
    expect(appState.dayEndDone).toEqual({});
  });

  it('снятие отметки не удаляет запись дня', async () => {
    const user = userEvent.setup();
    const entry = { id: 'j1', date: TEST_TODAY, label: 'Сегодня', gratitude: 'за всё', important: '', improve: '' };
    renderApp('/today', { journal: [entry], dayEndDone: { [TEST_TODAY]: true } });
    await user.click(historyToggle()!);
    await user.click(screen.getByRole('button', { name: 'Отменить выполнение: Завершение дня' }));
    expect(appState.dayEndDone).toEqual({});
    expect(screen.getByRole('button', { name: 'Выполнить: Завершение дня' })).toBeTruthy();
  });

  it('«Завершить день» в дневнике тоже отмечает выполнение (прежнее поведение)', async () => {
    const user = userEvent.setup();
    renderApp('/journal');
    await user.click(screen.getByRole('button', { name: 'Завершить день' }));
    expect(appState.dayEndDone).toEqual({ [TEST_TODAY]: true });
  });

  it('нормализация: старые данные читаются, старше 60 дней чистится, запись дня за сегодня = выполнено', () => {
    expect(normalize({ tasks: [] })!.dayEndDone).toEqual({});
    expect(
      normalize({ dayEndDone: { '2026-11-01': true, '2026-08-01': true, '2026-11-02': false, мусор: true } })!.dayEndDone
    ).toEqual({ '2026-11-01': true });
    expect(normalize({ journal: [{ id: 'j', date: TEST_TODAY }] })!.dayEndDone).toEqual({ [TEST_TODAY]: true });
  });
});
