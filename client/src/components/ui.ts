// Shared class strings so every floating control themes the same way.
// Dark styles apply when <html> has the `dark` class (see hooks/useTheme.ts).

/**
 * Floating card / button background, text and outline: frosted glass, so the map shows through
 * a little, like the controls of a native maps app.
 */
export const surface =
  'bg-white/85 text-ink-800 ring-1 ring-ink-200/80 backdrop-blur-xl backdrop-saturate-150 dark:bg-ink-800/85 dark:text-ink-100 dark:ring-ink-700/80';

/** The same look without transparency, for full-screen sheets where the map is only a backdrop. */
export const surfaceSolid =
  'bg-white text-ink-800 ring-1 ring-ink-200 dark:bg-ink-800 dark:text-ink-100 dark:ring-ink-700';

/** Rows and buttons also darken under the finger (`hover:` only fires with a real pointer). */
export const hoverRow =
  'hover:bg-ink-50 active:bg-ink-100 dark:hover:bg-ink-700 dark:active:bg-ink-600';

/** A tap makes the control sink a little, like a native button. */
export const press = 'transition-transform duration-100 active:scale-95';

export const mutedText = 'text-ink-500 dark:text-ink-400';

export const closeButton =
  'rounded-full p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 active:bg-ink-200 dark:hover:bg-ink-700 dark:hover:text-ink-200 dark:active:bg-ink-600';

/** 44px round map button: the smallest comfortable touch target. */
export const roundButton = `flex h-11 w-11 items-center justify-center rounded-full shadow-lg ${surface} ${hoverRow} ${press}`;
