import { useState } from 'react'

/**
 * Radix returns focus to a DialogTrigger on close. This app opens its dialogs and sheets from ordinary buttons and table
 * rows (controlled `open`), so there is no trigger to return to and focus would drop to <body> (WCAG 2.4.3 Focus Order).
 * Call it in the content component: it remembers what had focus when the content mounted and restores it on close.
 */
export function useReturnFocus<E extends Event>(onCloseAutoFocus?: (event: E) => void) {
  // Initialised during the first render, before Radix moves focus into the content.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null))
  return (event: E) => {
    onCloseAutoFocus?.(event)
    if (event.defaultPrevented || !opener?.isConnected) return
    event.preventDefault()
    opener.focus()
  }
}
