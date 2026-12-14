import type { PointerEvent } from 'react';
import { useI18n } from '../i18n';

interface Props {
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLElement>) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
  };
}

/**
 * The small grey bar at the top of a bottom card: pull it down to dismiss the card. It is a
 * large invisible touch area around a thin visible bar, and only shown on phones, where cards
 * sit against the bottom edge.
 */
export function SheetHandle({ handlers }: Props) {
  const { t } = useI18n();
  return (
    <div
      aria-hidden
      title={t('common.close')}
      className="-mx-4 -mt-4 mb-1 flex h-7 cursor-grab touch-none items-center justify-center sm:hidden"
      {...handlers}
    >
      <span className="h-1 w-9 rounded-full bg-ink-200 dark:bg-ink-600" />
    </div>
  );
}
