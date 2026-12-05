import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useReturnFocus } from './use-return-focus'

function Harness({ kind, onClose }: { kind: 'dialog' | 'alert' | 'sheet'; onClose?: (e: Event) => void }) {
  const [open, setOpen] = useState(false)
  const body = <><button>inside</button></>
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      {kind === 'dialog' && <Dialog open={open} onOpenChange={setOpen}><DialogContent onCloseAutoFocus={onClose}><DialogTitle>T</DialogTitle><DialogDescription>d</DialogDescription>{body}</DialogContent></Dialog>}
      {kind === 'alert' && <AlertDialog open={open} onOpenChange={setOpen}><AlertDialogContent><AlertDialogTitle>T</AlertDialogTitle><AlertDialogDescription>d</AlertDialogDescription><AlertDialogCancel>cancel</AlertDialogCancel></AlertDialogContent></AlertDialog>}
      {kind === 'sheet' && <Sheet open={open} onOpenChange={setOpen}><SheetContent onCloseAutoFocus={onClose}><SheetTitle>T</SheetTitle><SheetDescription>d</SheetDescription>{body}</SheetContent></Sheet>}
    </>
  )
}

describe('focus returns to the element that opened a dialog, sheet or alert dialog', () => {
  it.each(['dialog', 'alert', 'sheet'] as const)('%s', async kind => {
    const user = userEvent.setup()
    render(<Harness kind={kind} />)
    const opener = screen.getByRole('button', { name: 'opener' })
    await user.click(opener)
    await screen.findByRole(kind === 'alert' ? 'alertdialog' : 'dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole(kind === 'alert' ? 'alertdialog' : 'dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(opener).toHaveFocus())
  })
  it('still calls a caller-supplied onCloseAutoFocus, and respects it when it prevents the default', async () => {
    const user = userEvent.setup(); let called = 0
    render(<Harness kind="dialog" onClose={e => { called++; e.preventDefault() }} />)
    const opener = screen.getByRole('button', { name: 'opener' })
    await user.click(opener); await screen.findByRole('dialog'); await user.keyboard('{Escape}')
    await waitFor(() => expect(called).toBe(1)); expect(opener).not.toHaveFocus()
  })
  it('uses the control that was pressed when the browser (Safari) did not focus it', async () => {
    const user = userEvent.setup()
    render(<Harness kind="dialog" />)
    const opener = screen.getByRole('button', { name: 'opener' })
    // Safari does not focus a clicked button, so activeElement stays <body>.
    opener.addEventListener('focus', () => opener.blur(), { once: true })
    await user.click(opener); await screen.findByRole('dialog'); await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(opener).toHaveFocus())
  })
  it('prefers the pressed button over a focusable ancestor that Safari focuses instead', async () => {
    const user = userEvent.setup()
    render(<main tabIndex={-1}><Harness kind="dialog" /></main>)
    const opener = screen.getByRole('button', { name: 'opener' })
    opener.addEventListener('focus', () => screen.getByRole('main').focus(), { once: true })
    await user.click(opener); await screen.findByRole('dialog'); await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(opener).toHaveFocus())
  })
  it('falls back to Radix behaviour when nothing had focus, and ignores an opener that has been removed', async () => {
    const event = new Event('x', { cancelable: true }); let Hook!: (e: Event) => void
    function Probe() { Hook = useReturnFocus<Event>(); return null }
    render(<Probe />); Hook(event); expect(event.defaultPrevented).toBe(false)
    const btn = document.createElement('button'); document.body.append(btn); btn.focus()
    const removed = render(<Probe />); btn.remove(); const e2 = new Event('x', { cancelable: true }); Hook(e2); expect(e2.defaultPrevented).toBe(false); removed.unmount()
  })
})
