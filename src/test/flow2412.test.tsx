import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { setTestDay } from './setup';
import { bottomOf, grabTask, inBlock, layout, middleOf, order, topOf } from './drag';
import { wait } from './swipe';
import { normalize } from '../utils/userData';

const DAY = '2026-12-24';
const NEXT = '2026-12-25';
/** как после перезапуска приложения: данные прошли через сохранение и чтение */
const reload = () => {
  const { tasks, sections, blockPlacement } = appState;
  const saved = normalize(JSON.parse(JSON.stringify({ tasks, sections, blockPlacement, prayerItemsMigrated: true })))!;
  return { tasks: saved.tasks, sections: saved.sections, blockPlacement: saved.blockPlacement };
};
const by = (title: string) => appState.tasks.find((t) => t.title === title)!;
const spin = async (label: string, n: number) => {
  const wheel = screen.getByRole('listbox', { name: label });
  wheel.scrollTop = n * 36;
  fireEvent.scroll(wheel);
  await wait(120);
};

afterEach(() => {
  vi.restoreAllMocks();
});

it('сценарий 24.12 целиком: «Здоровье» 22:00, раздел, блок «Прочее», перенос, подсветка, подзадачи', async () => {
  const user = userEvent.setup();
  setTestDay(DAY);

  // 1. дело сферы «Здоровье» на 22:00 — в окне Иши
  let view = renderApp('/sphere/health');
  await user.click(screen.getByRole('textbox', { name: 'Добавить дело' }));
  await user.keyboard('Разминка{Enter}');
  await user.click(within(screen.getByLabelText('Разминка')).getAllByRole('button')[1]);
  await user.click(screen.getByRole('button', { name: /^Дата/ }));
  await user.click(await screen.findByRole('menuitemradio', { name: /^Настроить/ }));
  const box = screen.getByRole('dialog', { name: 'Дата и время' });
  await user.click(within(box).getByRole('switch', { name: 'Время' }));
  await spin('Часы', 22);
  await spin('Минуты', 0);
  await user.click(within(box).getByRole('button', { name: 'Применить' }));
  fireEvent.pointerDown(document.body);
  await wait(50);
  let data = reload();
  view.unmount();
  view = renderApp('/today', data);
  const warmup = `task:${by('Разминка').id}`;
  expect(by('Разминка')).toMatchObject({ sphere: 'health', time: '22:00', date: DAY });
  const ids = order();
  expect(ids.slice(0, ids.indexOf(warmup)).filter((id) => id.startsWith('prayer:')).at(-1)).toBe('prayer:isha');

  // 2. его же — в раздел «Утренние привычки»: видно и в разделе, и на экране сферы
  await user.click(screen.getByRole('button', { name: 'Создать раздел' }));
  await user.keyboard('Утренние привычки{Enter}');
  fireEvent.contextMenu(screen.getByLabelText('Разминка'));
  await user.click(await screen.findByRole('button', { name: /^Добавить на «Сегодня»/ }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Добавить на «Сегодня»' })).getByRole('button', { name: 'Утренние привычки' }));
  await wait(50);
  expect(within(screen.getByRole('region', { name: 'Утренние привычки' })).getByLabelText('Разминка')).toBeTruthy();
  expect(order()).not.toContain(warmup);

  // 3. дело в блоке «Прочее»
  await user.click(within(document.querySelector<HTMLElement>('[data-plan-id="list:other"]')!).getByRole('button', { name: 'Добавить задачу' }));
  await user.keyboard('Хлеб{Enter}{Enter}');
  data = reload();
  view.unmount();
  view = renderApp('/sphere/health', data);
  expect(screen.getByLabelText('Разминка')).toBeTruthy();
  view.unmount();
  setTestDay(NEXT);
  view = renderApp('/today', data);
  expect(inBlock('other')).toEqual([by('Хлеб').id]);
  expect(within(screen.getByRole('region', { name: 'Утренние привычки' })).getByLabelText('Разминка')).toBeTruthy();
  view.unmount();

  // 4. дело с 9:00 — выше дела 8:00
  setTestDay(DAY);
  const day = (id: string, patch = {}) => makeTask(id, { id, sphere: 'health', date: DAY, ...patch });
  view = renderApp('/today', { ...data, tasks: [...data.tasks,
    day('восемь', { time: '08:00' }), day('девять', { time: '09:00' }),
    day('уборка', { time: '16:00' }), ...['кухня', 'окна', 'полы'].map((id) => day(id, { parentId: 'уборка' }))] });
  layout();
  let finger = await grabTask('девять');
  await finger.move(topOf('task:восемь') + 5);
  await finger.release();
  expect(order().filter((id) => ['task:восемь', 'task:девять'].includes(id))).toEqual(['task:девять', 'task:восемь']);
  await wait(420);

  // 5. подержали над «Прочим»: блок подсвечен, дело внутри
  finger = await grabTask('восемь');
  await finger.move(bottomOf('prayer:maghrib'));
  await finger.move(middleOf('list:other'), 340);
  expect(document.querySelector<HTMLElement>('[data-armed]')?.dataset.planId).toBe('list:other');
  await finger.release();
  expect(inBlock('other')).toContain('восемь');
  expect(by('восемь')).toMatchObject({ todayBlock: 'other', sphere: 'health', time: '08:00' });
  await wait(420);

  // 6. три подзадачи: стрелка скрывает и показывает; часы теста стоят, а тап сразу после переноса не срабатывает
  setTestDay(DAY, 10 * 60 + 1);
  const subs = () => ['кухня', 'окна', 'полы'].filter((id) => screen.queryByLabelText(id));
  expect(subs()).toHaveLength(3);
  await user.click(screen.getByRole('button', { name: 'Скрыть подзадачи: уборка' }));
  expect(subs()).toEqual([]);
  expect(screen.getByRole('button', { name: 'Показать подзадачи: уборка' }).textContent).toBe('0/3');
  await user.click(screen.getByRole('button', { name: 'Показать подзадачи: уборка' }));
  expect(subs()).toHaveLength(3);
}, 20000);
