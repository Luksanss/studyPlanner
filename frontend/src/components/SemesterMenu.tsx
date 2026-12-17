import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { AlertTriangle, ChevronDown, Star } from 'lucide-react'
import type { SemesterOption } from '../lib/catalog'

/**
 * "Do semestru ▾": a button and a menu of the four semesters with their credits before and
 * after ("16 → 22 kr.") and what speaks against each, then Vybrané. The menu is fixed to the
 * window, so a scrolling table cannot clip it; it opens upwards when there is no room below.
 */
export default function SemesterMenu({ options, starred, onPick, onStar, primary = false, disabled = false }: {
  options: SemesterOption[]
  starred: boolean
  onPick: (semester: string) => void
  onStar: () => void
  primary?: boolean
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<{ top?: number; bottom?: number; right: number } | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  /** Placed before it opens, so it is visible (and focusable) from its first render. */
  function show() {
    if (open) return setOpen(false)
    const r = toggle.current!.getBoundingClientRect()
    const right = Math.max(8, window.innerWidth - r.right)
    setPlace(window.innerHeight - r.bottom < 300 && r.top > 300 ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right })
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus()
    const outside = (e: MouseEvent) => {
      const target = e.target as Node
      if (!menu.current?.contains(target) && !toggle.current?.contains(target)) setOpen(false)
    }
    const close = () => setOpen(false)
    document.addEventListener('mousedown', outside)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('mousedown', outside)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [open])

  function keys(e: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      toggle.current?.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      buttons[(at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  function pick(run: () => void) {
    setOpen(false)
    toggle.current?.focus()
    run()
  }

  return <>
    <button
      ref={toggle}
      type="button"
      className={`btn ${primary ? 'primary' : ''} semester-toggle`}
      aria-haspopup="menu"
      aria-expanded={open}
      disabled={disabled}
      onClick={show}
      onKeyDown={e => {
        // Escape closes only the menu, not the panel around it.
        if (open && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >Do semestru<ChevronDown size={14} aria-hidden="true" /></button>
    {open && <div
      ref={menu}
      className="menu semester-menu"
      role="menu"
      aria-label="Do semestru"
      style={{ top: place?.top, bottom: place?.bottom, right: place?.right }}
      onKeyDown={keys}
    >
      {options.map(o => <button
        key={o.id}
        type="button"
        role="menuitem"
        disabled={o.current}
        className={o.current ? 'current' : ''}
        onClick={() => pick(() => onPick(o.id))}
      >
        <span className="sem-line">
          <strong>{o.label}</strong>
          <span className="num">{o.current ? 'probíhá' : `${o.from} → ${o.to} kr.`}</span>
        </span>
        {o.warning && !o.current && <span className="sem-warn"><AlertTriangle size={12} aria-hidden="true" />{o.warning}</span>}
      </button>)}
      <span className="menu-sep" role="separator" />
      <button type="button" role="menuitem" className="star-item" onClick={() => pick(onStar)}>
        <Star size={14} aria-hidden="true" fill={starred ? 'currentColor' : 'none'} />
        {starred ? 'Odebrat z Vybraných' : 'Přidat do Vybraných'}
      </button>
    </div>}
  </>
}

/** The star toggle of a row or the detail: filled blue when the course is among Vybrané. */
export function StarButton({ starred, name, busy = false, onToggle, withLabel = false }: {
  starred: boolean
  name: string
  busy?: boolean
  onToggle: () => void
  withLabel?: boolean
}) {
  return <button
    type="button"
    className={withLabel ? 'btn star-btn' : 'icon-btn star-btn'}
    aria-pressed={starred}
    aria-label={withLabel ? undefined : starred ? `Odebrat ${name} z Vybraných` : `Přidat ${name} do Vybraných`}
    title={withLabel ? undefined : starred ? 'Ve Vybraných' : 'Přidat do Vybraných'}
    disabled={busy}
    onClick={onToggle}
  >
    <Star size={16} aria-hidden="true" fill={starred ? 'currentColor' : 'none'} />
    {withLabel && 'Vybrané'}
  </button>
}
