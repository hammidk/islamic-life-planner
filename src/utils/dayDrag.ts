export interface DragRect {
  id: string;
  top: number;
  bottom: number;
}

/** Подзадачи — часть своего дела: вставить между ними нельзя */
export function groupRects(rects: DragRect[], parentOf: (id: string) => string | undefined): DragRect[] {
  const ids = new Set(rects.map((r) => r.id));
  const out: DragRect[] = [];
  rects.forEach((r) => {
    const parent = parentOf(r.id);
    const last = out[out.length - 1];
    if (parent && ids.has(parent) && last?.id === parent) out[out.length - 1] = { ...last, bottom: Math.max(last.bottom, r.bottom) };else
    out.push(r);
  });
  return out;
}

/** элемент под пальцем */
export const rectAt = (rects: DragRect[], y: number): DragRect | undefined => rects.find((r) => y >= r.top && y < r.bottom);

/** Высота линии вставки, когда выше остаётся at элементов */
export function lineAt(rects: DragRect[], at: number, y: number): number {
  if (rects.length === 0) return y;
  if (at >= rects.length) return rects[rects.length - 1].bottom;
  return at === 0 ? rects[0].top : (rects[at - 1].bottom + rects[at].top) / 2;
}
