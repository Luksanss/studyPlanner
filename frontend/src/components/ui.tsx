import { useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react'
import type { Role } from '../lib/model'

/** The app's phone breakpoint (index.css uses the same width). */
const PHONE = '(max-width: 760px)'

function subscribePhone(notify: () => void) {
  const query = window.matchMedia(PHONE)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}

/** True on phone widths, where some screens draw their M*.dc.html board instead of the desktop one. */
export const usePhone = () => useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE).matches)

export const ROLE_NAMES: Record<Role, string> = { P: 'Povinný', PV: 'Povinně volitelný', V: 'Volitelný' }

export function RoleChip({ role }: { role: Role }) {
  return <span className={`role role-${role}`} title={ROLE_NAMES[role]}>{role}</span>
}

/** The felvrh mark (the design's Brand board): a small timetable, the current lesson in blue. */
export function Logo({ size = 18, dark = false }: { size?: number; dark?: boolean }) {
  const ink = dark ? '#FFFFFF' : '#17181A'
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 18 18" style={{ flex: 'none' }}>
    <rect x="0.5" y="0.5" width="17" height="17" rx="3" fill="none" stroke={dark ? '#45474C' : '#CFCFCA'} />
    <rect x="3" y="3" width="2.4" height="7" rx="0.6" fill={ink} />
    <rect x="6.6" y="7" width="2.4" height="8" rx="0.6" fill={dark ? '#8EA2E6' : '#2443B8'} />
    <rect x="10.2" y="3" width="2.4" height="4" rx="0.6" fill={ink} />
    <rect x="13.8" y="9" width="2.4" height="6" rx="0.6" fill={ink} />
  </svg>
}

/** "felvrh": always lower case and one word, "fel" a weight heavier. */
export function Wordmark() {
  return <span className="brand-word"><span className="brand-fel">fel</span>vrh</span>
}

export interface Segment {
  value: number
  className: string
  /** Hover text; by default the segment's name from its class plus the value and unit. */
  label?: string
}

const SEGMENT_NAMES: Record<string, string> = {
  'seg-done': 'Splněno', 'seg-now': 'Probíhá', 'seg-plan': 'V plánu', 'seg-missing': 'Chybí',
  'seg-teach': 'Výuka', 'seg-work': 'Práce', 'seg-self': 'Samostudium', 'seg-over': 'Přes limit',
}

function segmentText(s: Segment, unit?: string) {
  if (s.label) return s.label
  const name = SEGMENT_NAMES[s.className]
  return name ? `${name}: ${fmt(s.value)}${unit ? ` ${unit}` : ''}` : null
}

/**
 * A stacked bar. `max` adds an empty tail so several bars can share one scale. Hovering (or
 * tapping) shows what the segment under the pointer is, e.g. "Splněno: 106 kr."; the hit area is
 * taller than the bar so thin bars are easy to hit. The numbers are always also written next
 * to the bar, so the bar itself stays hidden from screen readers.
 */
export function Bar({ segments, max, variant = '', unit }: { segments: Segment[]; max?: number; variant?: '' | 'thin' | 'hair'; unit?: string }) {
  const used = segments.reduce((n, s) => n + Math.max(0, s.value), 0)
  const rest = max !== undefined ? Math.max(0, max - used) : 0
  const visible = segments.filter(s => s.value > 0)
  const wrap = useRef<HTMLSpanElement>(null)
  const parts = useRef<(HTMLSpanElement | null)[]>([])
  const [tip, setTip] = useState<{ index: number; text: string; left: number; align: 'start' | 'center' | 'end' } | null>(null)

  function point(e: PointerEvent<HTMLSpanElement>) {
    const box = wrap.current?.getBoundingClientRect()
    if (!box) return
    const index = parts.current.findIndex(el => {
      const r = el?.getBoundingClientRect()
      return r && e.clientX >= r.left && e.clientX <= r.right
    })
    const text = index >= 0 ? segmentText(visible[index], unit) : null
    if (!text) return setTip(null)
    const r = parts.current[index]!.getBoundingClientRect()
    const left = r.left + r.width / 2 - box.left
    setTip({ index, text, left, align: left < 56 ? 'start' : left > box.width - 56 ? 'end' : 'center' })
  }

  return <span className="bar-wrap" ref={wrap} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setTip(null)}>
    <span className={`bar ${variant} ${tip ? 'pointing' : ''}`} aria-hidden="true">
      {visible.map((s, i) => <span
        key={i}
        ref={el => { parts.current[i] = el }}
        className={`${s.className} ${tip?.index === i ? 'active' : ''}`}
        style={{ flex: `${s.value} 1 0` }}
      />)}
      {rest > 0 && <span className="seg-empty" style={{ flex: `${rest} 1 0` }} />}
    </span>
    {tip && <span className={`bar-tip ${tip.align}`} style={{ left: tip.align === 'start' ? 0 : tip.align === 'end' ? undefined : tip.left, right: tip.align === 'end' ? 0 : undefined }} aria-hidden="true">{tip.text}</span>}
  </span>
}

export function Swatch({ className }: { className: string }) {
  return <span className={`swatch ${className}`} aria-hidden="true" />
}

export function Src({ children }: { children: ReactNode }) {
  return <span className="src">{children}</span>
}

const numberFormat = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 })
export const fmt = (n: number) => numberFormat.format(n)
export const fmt2 = (n: number | null) => (n === null ? '—' : new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 }).format(n))

/** "pá 18. 12." */
export function shortDay(iso: string) {
  const d = new Date(iso)
  return `${d.toLocaleDateString('cs-CZ', { weekday: 'short' })} ${d.getDate()}. ${d.getMonth() + 1}.`
}

export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })
}

/** "dnes 7:02", "včera 18:10" or "11. 12. 2026" */
export function when(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000)
  if (days === 0) return `dnes ${clock(iso)}`
  if (days === 1) return `včera ${clock(iso)}`
  return d.toLocaleDateString('cs-CZ')
}

/** Teaching hours of a course in real hours, given lesson length. */
export const teachingHours = (c: { lectures: number; practices: number; labs: number }, lessonMinutes: number) =>
  ((c.lectures + c.practices + c.labs) * lessonMinutes) / 60
