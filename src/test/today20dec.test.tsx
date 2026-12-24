import { describe, expect, it } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appState, makeTask, renderApp } from './renderApp';
import { normalize } from '../utils/userData';
import { isDayClear, openForDay } from '../utils/dayClear';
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

describe('п.3: Enter при правке открывает карточку следующей задачи', () => {
  it('блок Магриб: правка второй задачи, Enter — сохранено, открыта карточка с prayerId и фокусом; третья задача', async () => {
    const user = userEvent.setup();
    const a = makeTask('Азкары', { sphere: 'faith', prayerId: 'maghrib', date: TEST_TODAY });
    const b = makeTask('Сунна', { sphere: 'faith', prayerId: 'maghrib', date: TEST_TODAY });
    renderApp('/today', { tasks: [a, b] });
    await user.click(screen.getByRole('button', { name: 'Показать дела: Магриб' }));
    await user.click(within(screen.getByLabelText('Сунна')).getByRole('button', { name: /^Сунна/ }));
    const edit = screen.getByDisplayValue('Сунна') as HTMLInputElement;
    await user.clear(edit);
    await user.type(edit, 'Сунна 2 ракаата{Enter}');

    expect(appState.tasks.find((t) => t.id === b.id)!.title).toBe('Сунна 2 ракаата');
    const card = screen.getByPlaceholderText('Новый пункт') as HTMLInputElement;
    expect(document.activeElement).toBe(card);
    expect(card.value).toBe('');

    await user.type(card, 'Дуа{Enter}');
    const third = appState.tasks.find((t) => t.title === 'Дуа')!;
    expect(third).toMatchObject({ prayerId: 'maghrib', sphere: 'faith', date: TEST_TODAY });
    expect(appState.tasks).toHaveLength(3);
    const again = screen.getByPlaceholderText('Новый пункт') as HTMLInputElement;
    expect(again.value).toBe('');
    expect(document.activeElement).toBe(again);
  });

  it('вне блока: карточка открывается под строкой, со сферой и разделом правимой задачи', async () => {
    const user = userEvent.setup();
    const t = makeTask('Сайт', { sphere: 'rizq', sectionId: 's1', time: '10:00', date: TEST_TODAY, repeat: { kind: 'daily' } });
    renderApp('/sphere/rizq', { sections: [{ id: 's1', sphere: 'rizq', title: 'Работа' }], tasks: [t] });
    // вторая кнопка строки — название (первая — кружок)
    await user.click(within(screen.getByLabelText('Сайт')).getAllByRole('button')[1]);
    await user.type(screen.getByDisplayValue('Сайт'), '{Enter}');
    const card = screen.getByPlaceholderText('Новое дело') as HTMLInputElement;
    expect(document.activeElement).toBe(card);
    // сразу под строкой правленой задачи
    expect(screen.getByLabelText('Сайт').compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.type(card, 'Макет{Enter}');
    // время, повтор сбрасываются; сфера, раздел, дата — от правимой
    expect(appState.tasks.find((x) => x.title === 'Макет')).toMatchObject({ sphere: 'rizq', sectionId: 's1', date: TEST_TODAY, time: undefined, repeat: undefined });
  });

  it('пустое название и Enter: правка закрывается без новой карточки', async () => {
    const user = userEvent.setup();
    renderApp('/sphere/rizq', { tasks: [makeTask('Сайт', { sphere: 'rizq' })] });
    // вторая кнопка строки — название (первая — кружок)
    await user.click(within(screen.getByLabelText('Сайт')).getAllByRole('button')[1]);
    const edit = screen.getByDisplayValue('Сайт');
    await user.clear(edit);
    await user.type(edit, '{Enter}');
    expect(screen.queryByPlaceholderText('Новое дело')).toBeNull();
    expect(appState.tasks[0].title).toBe('Сайт');
  });
});

describe('п.4: время перед названием у каждой задачи', () => {
  /** текст строки названия (без заметки и мета-строки) */
  const title = (name: string) => {
    const row = screen.getByLabelText(name);
    const line = row.querySelector('p, span.block') as HTMLElement;
    return line.textContent?.replace(/\s+/g, ' ').trim();
  };

  it('«Сегодня» (окно): только время', () => {
    renderApp('/today', { tasks: [makeTask('Встреча', { date: TEST_TODAY, time: '18:00' })] });
    expect(title('Встреча')).toBe('18:00 Встреча');
  });

  it('«История»: только время', async () => {
    const user = userEvent.setup();
    renderApp('/today', { tasks: [makeTask('Звонок', { date: TEST_TODAY, time: '09:00', status: 'done', completedOn: TEST_TODAY })] });
    await user.click(historyToggle()!);
    expect(title('Звонок')).toBe('09:00 Звонок');
  });

  it('сфера: день недели и время; время без даты; дата без времени — день', () => {
    renderApp('/sphere/rizq', {
      tasks: [
      makeTask('С датой', { sphere: 'rizq', date: TEST_TODAY, time: '18:00' }),
      makeTask('Без даты', { sphere: 'rizq', time: '07:30' }),
      makeTask('Без времени', { sphere: 'rizq', date: TEST_TODAY }),
      makeTask('Просто', { sphere: 'rizq' })]

    });
    expect(title('С датой')).toBe('Вт 18:00 С датой');
    expect(title('Без даты')).toBe('07:30 Без даты');
    expect(title('Без времени')).toBe('Вт Без времени');
    expect(title('Просто')).toBe('Просто');
  });

  it('блок намаза: время перед названием, ↻ справа; повторяющееся — тоже; без времени — ничего', async () => {
    const user = userEvent.setup();
    renderApp('/today', {
      tasks: [
      makeTask('Азкары', { sphere: 'faith', prayerId: 'asr', date: TEST_TODAY, time: '15:20', repeat: { kind: 'daily' } }),
      makeTask('Дуа', { sphere: 'faith', prayerId: 'asr', date: TEST_TODAY })]

    });
    await user.click(screen.getByRole('button', { name: 'Показать дела: Аср' }));
    expect(title('Азкары')).toBe('15:20 Азкары');
    const row = screen.getByLabelText('Азкары');
    expect(row.textContent?.endsWith('↻')).toBe(true);
    expect(row.querySelector('.tabular-nums')!.className).toContain('text-white/70');
    expect(title('Дуа')).toBe('Дуа');
  });

  it('экран дня: время у повторяющегося дела', () => {
    renderApp(`/day/${TEST_TODAY}`, { tasks: [makeTask('Тренировка', { date: '2026-10-01', time: '18:00', repeat: { kind: 'daily' } })] });
    expect(title('Тренировка')).toBe('18:00 Тренировка');
  });
});

describe('п.5: всё выполнено — на «Сегодня» только «История»', () => {
  it('isDayClear: все варианты', () => {
    const all = [true, true, true, true, true, true];
    expect(isDayClear({ prayersDone: all, dayEndDone: true, openTasks: 0 })).toBe(true);
    expect(isDayClear({ prayersDone: [true, true, true, true, true, false], dayEndDone: true, openTasks: 0 })).toBe(false); // Тахаджуд
    expect(isDayClear({ prayersDone: all, dayEndDone: false, openTasks: 0 })).toBe(false);
    expect(isDayClear({ prayersDone: all, dayEndDone: true, openTasks: 1 })).toBe(false);
    expect(isDayClear({ prayersDone: [], dayEndDone: true, openTasks: 0 })).toBe(false); // расписания нет
  });

  it('openForDay: задачи намазов, вхождения повторов, закреплённое в «Уделе» и «Прочем»; выполненное не считается', () => {
    const tasks = [
    makeTask('Сунна', { sphere: 'faith', prayerId: 'asr', date: TEST_TODAY }),
    makeTask('Азкары', { sphere: 'faith', prayerId: 'fajr', date: '2026-10-01', repeat: { kind: 'daily' }, doneDates: [TEST_TODAY] }),
    makeTask('Хлеб', { sphere: 'other', todayBlock: 'other' }),
    makeTask('Не закреплено', { sphere: 'other' }),
    makeTask('Сайт', { sphere: 'rizq', status: 'done' }),
    makeTask('Завтра', { date: '2026-11-04' }),
    makeTask('Зал', { sphere: 'health' })];

    expect(openForDay(tasks, TEST_TODAY).map((t) => t.title)).toEqual(['Сунна', 'Хлеб']);
  });

  const allPrayers = { [TEST_TODAY]: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true, tahajjud: true } };

  it('всё выполнено: нет намазов, «Удел», «Прочее», «Свободно», строки «Сейчас», но есть раскрытая «История»; снять намаз — экран вернулся', async () => {
    const user = userEvent.setup();
    renderApp('/today', {
      prayersByDate: allPrayers,
      dayEndDone: { [TEST_TODAY]: true },
      tasks: [makeTask('Отчёт', { status: 'done', completedOn: TEST_TODAY })]
    });
    expect(screen.getByRole('heading', { name: 'Сегодня' })).toBeTruthy();
    expect(document.querySelector('[data-plan-id]')).toBeNull();
    expect(screen.queryByText(/Свободно/)).toBeNull();
    expect(screen.queryByText(/^Сейчас/)).toBeNull();
    // блоков «Удел» и «Прочее» нет (в том числе пустых)
    expect(screen.queryByRole('button', { name: /Свернуть «(Удел|Прочее)»/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Отметить намаз/ })).toBeNull();
    expect(historyToggle()!.getAttribute('aria-expanded')).toBe('true');
    expect(historyToggle()!.textContent).toContain('8'); // 6 намазов, «Завершение дня», дело

    await user.click(screen.getByRole('button', { name: 'Отменить выполнение: Аср' }));
    expect(screen.getByRole('button', { name: 'Отметить намаз: Аср' })).toBeTruthy();
    expect(document.querySelector('[data-plan-id="list:other"]')).not.toBeNull();
    expect(screen.getByText(/^Сейчас/)).toBeTruthy();
  });

  it('новое дело через «+» сразу возвращает обычный экран', async () => {
    const user = userEvent.setup();
    renderApp('/today', { prayersByDate: allPrayers, dayEndDone: { [TEST_TODAY]: true } });
    expect(document.querySelector('[data-plan-id]')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Создать задачу' }));
    await user.type(screen.getByRole('textbox', { name: 'Название' }), 'Купить хлеб{Enter}');
    expect(document.querySelector('[data-plan-id="list:other"]')).not.toBeNull();
    expect(screen.getByLabelText('Купить хлеб')).toBeTruthy();
  });
});
