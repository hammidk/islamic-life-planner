import { expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, renderApp } from './renderApp';
import { swipe, swipeAnd } from './swipe';
import { normalize } from '../utils/userData';

/** весь экран сверху вниз: намазы, разделы и дела; «[ ]» — пустое поле */
const screenRows = () =>
Array.from(document.querySelectorAll<HTMLElement>('[data-plan-id^="prayer:"], [data-plan-id^="section:"], [data-row-id], [data-inline-create]')).
map((el) => el.dataset.planId?.replace(/^section:.*/, 'РАЗДЕЛ') ?? el.getAttribute('aria-label') ?? '[ ]');

it('сценарий 22.12 целиком: раздел с делами и подзадачей, дело под Фаджром, Enter, вложить и вынести, перенос после Зухра', async () => {
  const user = userEvent.setup();
  const view = renderApp('/today');

  // раздел с двумя делами
  await user.click(screen.getByRole('button', { name: 'Создать раздел' }));
  await user.keyboard('Утренние привычки{Enter}');
  await user.click(screen.getByRole('textbox', { name: 'Дело в «Утренние привычки»' }));
  await user.keyboard('Вода{Enter}Стакан{Enter}Зарядка{Enter}');
  // подзадача
  await swipe('Стакан', 90);
  const get = (t: string) => appState.tasks.find((x) => x.title === t)!;
  expect(get('Стакан').parentId).toBe(get('Вода').id);

  // дело под Фаджром и ещё одно по Enter
  await user.click(screen.getByRole('button', { name: 'Добавить дело под намазом: Фаджр' }));
  await user.keyboard('Прогулка{Enter}');
  expect(screenRows().slice(0, 7)).toEqual(['РАЗДЕЛ', 'Вода', 'Стакан', 'Зарядка', 'prayer:fajr', 'Прогулка', '[ ]']);
  await user.keyboard('Чтение{Enter}{Enter}');
  expect(screenRows().slice(4, 8)).toEqual(['prayer:fajr', 'Прогулка', 'Чтение', 'prayer:dhuhr']);

  // вложить и вынести
  await swipe('Чтение', 90);
  expect(get('Чтение').parentId).toBe(get('Прогулка').id);
  await swipeAnd('Чтение', 'Вынести');
  await swipeAnd('Стакан', 'Вынести');
  expect([get('Чтение').parentId, get('Стакан').parentId]).toEqual([undefined, undefined]);
  expect(screenRows().slice(0, 7)).toEqual(['РАЗДЕЛ', 'Вода', 'Стакан', 'Зарядка', 'prayer:fajr', 'Прогулка', 'Чтение']);

  // раздел — после Зухра
  while (screenRows().indexOf('РАЗДЕЛ') < screenRows().indexOf('prayer:dhuhr')) {
    await user.click(screen.getByRole('button', { name: 'Меню раздела «Утренние привычки»' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Опустить' }));
  }
  const final = ['prayer:fajr', 'Прогулка', 'Чтение', 'prayer:dhuhr', 'РАЗДЕЛ', 'Вода', 'Стакан', 'Зарядка', 'prayer:asr'];
  expect(screenRows().slice(0, 9)).toEqual(final);
  expect(appState.sections[0].today).toEqual({ afterId: 'prayer:dhuhr' });

  // то же после сохранения и загрузки
  const saved = normalize(JSON.parse(JSON.stringify({ tasks: appState.tasks, sections: appState.sections, prayerItemsMigrated: true })))!;
  const block = () => screen.getByRole('region', { name: 'Утренние привычки' });
  expect(within(block()).getByLabelText('Вода')).toBeTruthy();
  view.unmount();
  renderApp('/today', { tasks: saved.tasks, sections: saved.sections });
  expect(screenRows().slice(0, 9)).toEqual(final);
}, 20000);
