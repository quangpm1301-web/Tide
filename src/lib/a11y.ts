import type { KeyboardEvent } from 'react';

/**
 * Standard WAI-ARIA horizontal tablist keyboard handler (ArrowLeft / ArrowRight / Home / End).
 * Moves focus and activates the adjacent tab cleanly without hijacking other keys.
 */
export function handleTabListKeyDown<T extends string>(
  e: KeyboardEvent<HTMLElement>,
  ids: readonly T[],
  activeId: T,
  onSelect: (id: T) => void
): void {
  const idx = ids.indexOf(activeId);
  if (idx === -1) return;

  let nextIdx = -1;
  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % ids.length;
  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + ids.length) % ids.length;
  else if (e.key === 'Home') nextIdx = 0;
  else if (e.key === 'End') nextIdx = ids.length - 1;

  if (nextIdx === -1) return;
  e.preventDefault();
  const nextId = ids[nextIdx];
  if (!nextId) return;
  onSelect(nextId);

  const tablist = e.currentTarget.closest('[role="tablist"]');
  const tabs = tablist?.querySelectorAll<HTMLElement>('[role="tab"]');
  tabs?.[nextIdx]?.focus();
}

/**
 * Standard WAI-ARIA vertical menu keyboard handler (ArrowDown / ArrowUp / Home / End).
 */
export function handleMenuKeyDown(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
  if (items.length === 0) return;
  e.preventDefault();

  const curr = items.indexOf(document.activeElement as HTMLElement);
  let next = 0;
  if (e.key === 'ArrowDown') next = curr === -1 ? 0 : (curr + 1) % items.length;
  else if (e.key === 'ArrowUp') next = curr === -1 ? items.length - 1 : (curr - 1 + items.length) % items.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = items.length - 1;

  items[next]?.focus();
}
