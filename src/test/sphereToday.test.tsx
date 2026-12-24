import { describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { TEST_TODAY, setTestDay, testLive } from './setup';
import { wait } from './swipe';
import { setLiveSnapshot } from '../utils/live';

type User = ReturnType<typeof userEvent.setup>;
const TODAY = '2026-12-24';
const health = (title: string, patch = {}) => makeTask(title, { id: title, sphere: 'health', ...patch });

/** в каком окне намаза стоит дело: последний намаз (или его место) над строкой */
const windowOf = (title: string) => {
  const row = screen.getByLabelText(title);
  const prayers = Array.from(document.querySelectorAll<HTMLElement>('[data-plan-id^="prayer:"]'));
  return prayers.filter((p) => p.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)?.dataset.planId;
};

const spin = async (label: string, n: number) => {
  const wheel = screen.getByRole('listbox', { name: label });
  wheel.scrollTop = n * 36;
  fireEvent.scroll(wheel);
  await wait(120);
};
/** экран «Дата и время»: включить время и докрутить колесо */
const pickTime = async (user: User, hours: number, minutes = 0) => {
  const screenBox = screen.getByRole('dialog', { name: 'Дата и время' });
  await user.click(within(screenBox).getByRole('switch', { name: 'Время' }));
  await spin('Часы', hours);
  await spin('Минуты', minutes);
  await user.click(within(screenBox).getByRole('button', { name: 'Применить' }));
};
const chooseDate = async (user: User, item: string) => {
  await user.click(screen.getByRole('button', { name: /^Дата/ }));
  await user.click(await screen.findByRole('menuitemradio', { name: new RegExp(`^${item}`) }));
};

describe('дело сферы на «Сегодня»', () => {
  it('создано на экране «Здоровье»: быстрое добавление, затем «Дата и время» 22:00 — стоит в окне Иши', async () => {
    const user = userEvent.setup();
    setTestDay(TODAY);
    const view = renderApp('/sphere/health');
    await user.click(screen.getByRole('textbox', { name: 'Добавить дело' }));
    await user.keyboard('Разминка{Enter}');
    await user.click(within(screen.getByLabelText('Разминка')).getAllByRole('button')[1]);
    await chooseDate(user, 'Сегодня');
    await chooseDate(user, 'Настроить');
    await pickTime(user, 22);
    fireEvent.pointerDown(document.body);
    await wait(50);
    expect(appState.tasks[0]).toMatchObject({ title: 'Разминка', sphere: 'health', date: TODAY, time: '22:00', status: 'open' });
    const { tasks } = appState;
    view.unmount();
    renderApp('/today', { tasks });
    expect(windowOf('Разминка')).toBe('prayer:isha');
  });

  it('выбрано только время — дата «Сегодня»; дело в каждом окне, и ночью после Иши', () => {
    const times = { fajr: '07:00', dhuhr: '13:00', asr: '16:00', maghrib: '18:00', isha: '22:00' };
    const tasks = [...Object.entries(times).map(([w, time]) => health(w, { date: TEST_TODAY, time })),
    health('после Иши', { date: TEST_TODAY, time: '01:00' }), health('в Тахаджуд', { date: TEST_TODAY, time: '04:00' }),
    health('завтрашнее', { date: '2026-11-04', time: '22:00' })];
    renderApp('/today', { tasks });
    Object.keys(times).forEach((w) => expect(windowOf(w)).toBe(`prayer:${w}`));
    expect(windowOf('после Иши')).toBe('prayer:isha');
    expect(windowOf('в Тахаджуд')).toBe('prayer:tahajjud');
    expect(screen.queryByLabelText('завтрашнее')).toBeNull();
  });

  it('отложенное дело («Перенести») с новой датой снова в работе и видно', async () => {
    const user = userEvent.setup();
    const task = health('Разминка', { status: 'postponed' });
    const view = renderApp('/sphere/health', { tasks: [task] });
    await user.click(within(screen.getByLabelText('Разминка')).getAllByRole('button')[1]);
    await chooseDate(user, 'Сегодня');
    await chooseDate(user, 'Настроить');
    await pickTime(user, 22);
    fireEvent.pointerDown(document.body);
    await wait(50);
    expect(appState.tasks[0]).toMatchObject({ date: TEST_TODAY, time: '22:00' });
    const { tasks } = appState;
    view.unmount();
    renderApp('/today', { tasks });
    expect(windowOf('Разминка')).toBe('prayer:isha');
  });

  it('на сегодня без времени (кнопка «На сегодня» в сфере) — ниже дел со временем текущего окна', async () => {
    const user = userEvent.setup();
    const view = renderApp('/sphere/health', { tasks: [health('Витамины'), health('Прогулка', { date: TEST_TODAY, time: '09:00' })] });
    await user.click(screen.getByRole('button', { name: 'Отметить «Витамины» на сегодня' }));
    const { tasks } = appState;
    view.unmount();
    renderApp('/today', { tasks });
    expect(windowOf('Витамины')).toBe('prayer:fajr');
    const rows = Array.from(document.querySelectorAll('[data-row-id]')).map((r) => r.getAttribute('aria-label'));
    expect(rows).toEqual(['Прогулка', 'Витамины']);
  });

  it('времена намазов не загрузились — дела дня всё равно видны', () => {
    Object.assign(testLive, { status: 'error', prayers: testLive.prayers.map((p) => ({ ...p, time: '––:––' })) });
    setLiveSnapshot(testLive);
    renderApp('/today', { tasks: [health('Разминка', { date: TEST_TODAY, time: '22:00' })] });
    expect(screen.getByLabelText('Разминка')).toBeTruthy();
  });
});
