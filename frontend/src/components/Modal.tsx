import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Native <dialog>: a centred dialog, or a side panel docked to the right (course detail).
 * Escape and a click on the backdrop close it; focus is trapped by the browser.
 */
export default function Modal({ label, onClose, children, variant = 'dialog', wide = false, className = '' }: {
  label: string
  onClose: () => void
  children: ReactNode
  variant?: 'dialog' | 'panel'
  wide?: boolean
  /** An extra class on the <dialog>, for a dialog with its own size or phone layout. */
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (dialog && !dialog.open) dialog.showModal()
    const prior = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prior
      dialog?.close()
      // React has already removed the dialog when this runs, so the browser does not hand focus
      // back by itself. Return it to what opened the dialog, if that is still on the page.
      if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true })
    }
  }, [])
  return <dialog
    ref={ref}
    aria-label={label}
    className={`${variant === 'panel' ? 'panel' : `dialog ${wide ? 'wide' : ''}`} ${className}`.trim()}
    onCancel={e => { e.preventDefault(); onClose() }}
    onClick={e => {
      if (e.target !== ref.current) return
      const r = ref.current.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose()
    }}
  >{children}</dialog>
}
