import { expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay } from './setup';
import { swipeAnd, wait } from './swipe';
import { normalize } from '../utils/userData';

const NEXT = '2026-11-04';

it('сценарий 23.12 целиком: привычка Фаджра назавтра, дело с подзадачами, пропуск свайпом, порядок «Истории»', async () => {
  const user = userEvent.setup();
  const parent = makeTask('Уборка', { date: NEXT, time: '13:00' });
  const view = renderApp('/today', { tasks: [
    makeTask('Хлеб', { todayBlock: 'other' }), parent,
    makeTask('Кухня', { parentId: parent.id, date: NEXT }), makeTask('Окна', { parentId: parent.id, date: NEXT }),
    makeTask('Звонок', { date: NEXT, time: '16:00' })] });

  // привычка в блок Фаджра, сегодня выполнена
  await user.click(screen.getByRole('button', { name: 'Показать дела: Фаджр' }));
  await user.click(screen.getByRole('button', { name: 'добавить пункт' }));
  await user.keyboard('Азкары утра{Enter}{Enter}');
  await user.click(screen.getByRole('button', { name: 'Выполнить: Азкары утра' }));
  await wait(600);
  expect(screen.queryByRole('button', { name: 'Выполнить: Азкары утра' })).toBeNull();

  // завтра, после сохранения и загрузки: на месте и не выполнена
  const saved = normalize(JSON.parse(JSON.stringify({ tasks: appState.tasks, prayerItemsMigrated: true })))!;
  view.unmount();
  setTestDay(NEXT);
  renderApp('/today', { tasks: saved.tasks });
  await user.click(screen.getByRole('button', { name: 'Показать дела: Фаджр' }));
  expect(screen.getByRole('button', { name: 'Выполнить: Азкары утра' })).toBeTruthy();

  // отмечаем вразнобой: сначала поздние
  await user.click(screen.getByRole('button', { name: 'Выполнить: Завершение дня' }));
  await swipeAnd('Звонок', 'Не выполнено');
  await user.click(screen.getByRole('button', { name: 'Выполнить: Хлеб' }));
  await user.click(screen.getByRole('button', { name: 'Выполнить: Уборка' }));
  await wait(600);
  await user.click(screen.getByRole('button', { name: 'Выполнить: Азкары утра' }));
  await wait(600);
  for (const name of ['Аср', 'Фаджр', 'Зухр']) {
    await user.click(screen.getByRole('button', { name: `Отметить намаз: ${name}` }));
    await wait(500);
  }
  const by = (t: string) => appState.tasks.find((x) => x.title === t)!;
  ['Уборка', 'Кухня', 'Окна'].forEach((t) => expect(by(t).status).toBe('done'));

  const toggle = screen.getByRole('button', { name: /История/ });
  // намаз со своими привычками — один элемент
  expect(toggle.textContent).toContain('История · 7');
  await user.click(toggle);
  const block = toggle.closest('section')!;
  const names = Array.from(block.querySelectorAll('[aria-label^="Отменить выполнение"], [aria-label^="Вернуть дело"]')).map((b) => b.getAttribute('aria-label')!.replace('Отменить выполнение: ', ''));
  expect(names).toEqual(['Фаджр', 'Азкары утра', 'Зухр', 'Уборка', 'Кухня', 'Окна', 'Аср', 'Вернуть дело: Звонок', 'Хлеб', 'Завершение дня']);
  expect(within(block).getByLabelText('Кухня').closest('.border-l')).toBeTruthy();
  // вчерашняя отметка привычки не пропала
  expect(by('Азкары утра').doneDates).toEqual([TEST_TODAY, NEXT]);
}, 20000);
