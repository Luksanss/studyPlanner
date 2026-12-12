import type { ReactNode } from 'react'
import type { Role } from '../lib/model'

export const ROLE_NAMES: Record<Role, string> = { P: 'Povinný', PV: 'Povinně volitelný', V: 'Volitelný' }

export function RoleChip({ role }: { role: Role }) {
  return <span className={`role role-${role}`} title={ROLE_NAMES[role]}>{role}</span>
}

/** The "semester" mark: eight bars, four done, one current, three to go. */
export function Logo() {
  return <svg aria-hidden="true" width="39" height="14" viewBox="0 0 39 14" style={{ flex: 'none' }}>
    {[0, 5, 10, 15].map(x => <rect key={x} x={x} y="0" width="3.5" height="14" rx="0.5" fill="#17181A" />)}
    <rect x="20" y="0" width="3.5" height="14" rx="0.5" fill="#2443B8" />
    {[25.5, 30.5, 35.5].map(x => <rect key={x} x={x} y="0.5" width="2.5" height="13" rx="0.5" fill="none" stroke="#CFCFCA" />)}
  </svg>
}

export interface Segment {
  value: number
  className: string
  label?: string
}

/** A stacked bar. `max` adds an empty tail so several bars can share one scale. */
export function Bar({ segments, max, variant = '' }: { segments: Segment[]; max?: number; variant?: '' | 'thin' | 'hair' }) {
  const used = segments.reduce((n, s) => n + Math.max(0, s.value), 0)
  const rest = max !== undefined ? Math.max(0, max - used) : 0
  return <span className={`bar ${variant}`} aria-hidden="true">
    {segments.filter(s => s.value > 0).map((s, i) => <span key={i} className={s.className} style={{ flex: `${s.value} 1 0` }} />)}
    {rest > 0 && <span className="seg-empty" style={{ flex: `${rest} 1 0` }} />}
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
