import type { WheelEvent } from 'react';

/** Blur on wheel so the value does not change when scrolling over a focused `<input type="number">`. */
export function preventNumberInputScroll(e: WheelEvent<HTMLInputElement>): void {
  e.currentTarget.blur();
}
