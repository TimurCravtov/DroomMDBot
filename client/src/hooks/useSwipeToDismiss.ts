import { useRef, useState, type PointerEvent } from 'react';

/** How far (px) a card must be pulled down before letting go dismisses it. */
const THRESHOLD_PX = 70;

/**
 * Drag-down-to-close for a bottom card. Spread `handlers` on the grab handle; apply `style` to the
 * card, which follows the finger and springs back if it was not pulled far enough.
 */
export function useSwipeToDismiss(onDismiss: () => void) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startY = useRef<number | null>(null);
  const latest = useRef(0);

  const finish = (dismiss: boolean) => {
    startY.current = null;
    setDragging(false);
    setOffset(0);
    if (dismiss) onDismiss();
  };

  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      startY.current = e.clientY;
      latest.current = 0;
      setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (startY.current === null) return;
      latest.current = Math.max(0, e.clientY - startY.current);
      setOffset(latest.current);
    },
    onPointerUp: () => {
      if (startY.current !== null) finish(latest.current > THRESHOLD_PX);
    },
    onPointerCancel: () => finish(false),
  };

  const style = {
    transform: offset ? `translateY(${offset}px)` : undefined,
    transition: dragging ? 'none' : 'transform 200ms ease-out',
    opacity: offset ? Math.max(0.4, 1 - offset / 300) : undefined,
  };

  return { handlers, style };
}
