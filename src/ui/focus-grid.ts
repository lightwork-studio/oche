/**
 * Where the focus goes from one control to the next with the arrow keys or a gamepad, worked out from where
 * the controls are on screen. So a grid of cards, a column of buttons and a row of switches all work the
 * same, in every window's shape, without anybody writing down what is next to what.
 *
 * - **Left and right** go along the row. At its end they go on to the next row, as reading does, and from
 *   the last control round to the first.
 * - **Up and down** go to the nearest row that way, and in it to the control nearest across. From the last
 *   row they go round to the first.
 */
export type Direction = "up" | "down" | "left" | "right";

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** How much a step to the side counts against a step up or down. */
const ACROSS = 0.25;

/** The index in `boxes` the focus goes to from `from`, which is `from` when there is nowhere to go. */
export function nextInGrid(boxes: readonly Box[], from: number, to: Direction): number {
  const start = boxes[from];
  if (start === undefined) return from;
  const others = boxes.map((box, i) => ({ box, i })).filter(({ i }) => i !== from);
  if (to === "left" || to === "right") {
    const ahead = others.filter(
      ({ box }) => sameRow(box, start) && (to === "right") === midX(box) > midX(start),
    );
    if (ahead.length > 0) return nearest(ahead, ({ box }) => Math.abs(midX(box) - midX(start)));
    const order = reading(boxes);
    const at = order.indexOf(from) + (to === "right" ? 1 : -1);
    return order[(at + order.length) % order.length] ?? from;
  }
  const sign = to === "down" ? 1 : -1;
  const rows = others.filter(({ box }) => !sameRow(box, start));
  if (rows.length === 0) return from;
  const ahead = rows.filter(({ box }) => (midY(box) - midY(start)) * sign > 0);
  const across = (box: Box): number =>
    ACROSS * gap(box.left, box.right, start.left, start.right) +
    Math.abs(midX(box) - midX(start)) / 100;
  if (ahead.length > 0) {
    return nearest(
      ahead,
      ({ box }) => gap(box.top, box.bottom, start.top, start.bottom) + across(box),
    );
  }
  // Round to the other end: as far as there is.
  return nearest(rows, ({ box }) => sign * midY(box) + across(box));
}

/** The indices of `boxes` as they are read: row by row from the top, each from the left. */
export function reading(boxes: readonly Box[]): number[] {
  const left = boxes.map((_, i) => i).sort((a, b) => midY(at(boxes, a)) - midY(at(boxes, b)));
  const order: number[] = [];
  while (left.length > 0) {
    const first = at(boxes, left[0] ?? 0);
    const row = left.filter((i) => sameRow(at(boxes, i), first));
    order.push(...row.sort((a, b) => midX(at(boxes, a)) - midX(at(boxes, b))));
    for (const i of row) left.splice(left.indexOf(i), 1);
  }
  return order;
}

function at(boxes: readonly Box[], i: number): Box {
  return boxes[i] ?? { left: 0, top: 0, right: 0, bottom: 0 };
}

/** Whether two boxes stand beside each other: the middle of one is within the height of the other. */
function sameRow(a: Box, b: Box): boolean {
  const inside = (y: number, box: Box): boolean => y >= box.top && y <= box.bottom;
  return inside(midY(a), b) || inside(midY(b), a);
}

/** The space between two stretches, 0 when they overlap. */
function gap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, b0 - a1, a0 - b1);
}

function nearest(
  from: readonly { readonly box: Box; readonly i: number }[],
  cost: (one: { readonly box: Box; readonly i: number }) => number,
): number {
  let best = from[0];
  for (const one of from) if (best === undefined || cost(one) < cost(best)) best = one;
  return best?.i ?? 0;
}

const midX = (b: Box): number => (b.left + b.right) / 2;
const midY = (b: Box): number => (b.top + b.bottom) / 2;
