import { act, fireEvent, screen } from '@testing-library/react';

export const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

/** настоящий жест пальцем по строке: события указателя, а не вызов функции */
export async function swipe(title: string, dx: number) {
  const row = screen.getByLabelText(title);
  const at = (x: number, buttons: number) => ({ clientX: x, clientY: 100, pointerId: 1, pointerType: 'touch', button: 0, buttons, isPrimary: true });
  const fire = (kind: 'Down' | 'Move' | 'Up', x: number, buttons: number) => fireEvent[`pointer${kind}`](row, at(x, buttons));
  fire('Down', 200, 1);
  for (let i = 1; i <= 5; i++) {
    await wait(20);
    fire('Move', 200 + dx * i / 5, 1);
  }
  await wait(20);
  fire('Up', 200 + dx, 0);
  await wait(450);
}
