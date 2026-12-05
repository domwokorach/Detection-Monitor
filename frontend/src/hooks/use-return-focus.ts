import { useState } from 'react'

// Safari does not focus a button when it is clicked, so document.activeElement is <body> at open time. Remember the
// control that was last pressed so focus can still be returned to it.
let lastPressed: HTMLElement | null = null
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', e => {
    lastPressed = e.target instanceof Element ? e.target.closest<HTMLElement>('button, [role="button"], a[href], [tabindex]:not([tabindex="-1"])') : null
  }, true)
}
const currentOpener = () => {
  const active = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
  const pressed = lastPressed?.isConnected ? lastPressed : null
  // Safari focuses the nearest focusable ancestor (such as <main tabindex="-1">) instead of the pressed button, so the
  // pressed control is the better opener whenever focus is on one of its ancestors.
  if (pressed && (!active || active.contains(pressed))) return pressed
  return active
}

/**
 * Radix returns focus to a DialogTrigger on close. This app opens its dialogs and sheets from ordinary buttons and table
 * rows (controlled `open`), so there is no trigger to return to and focus would drop to <body> (WCAG 2.4.3 Focus Order).
 * Call it in the content component: it remembers what had focus when the content mounted and restores it on close.
 */
export function useReturnFocus<E extends Event>(onCloseAutoFocus?: (event: E) => void) {
  // Initialised during the first render, before Radix moves focus into the content.
  const [opener] = useState(currentOpener)
  return (event: E) => {
    onCloseAutoFocus?.(event)
    if (event.defaultPrevented || !opener?.isConnected) return
    event.preventDefault()
    opener.focus()
  }
}
