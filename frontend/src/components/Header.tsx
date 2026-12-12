import { Upload } from 'lucide-react'
import { Logo } from './ui'
import { fromDate } from '../lib/results'

export type View = 'overview' | 'plan' | 'results' | 'advisor' | 'settings'

const NAV: { id: View; label: string }[] = [
  { id: 'overview', label: 'Přehled' },
  { id: 'plan', label: 'Plán' },
  { id: 'results', label: 'Výsledky' },
  { id: 'advisor', label: 'Poradce' },
]

export default function Header({ view, name, importedAt, onView, onImport }: {
  view: View
  name: string
  importedAt: string | null
  onView: (view: View) => void
  onImport: () => void
}) {
  const initial = name.trim().charAt(0).toUpperCase() || 'S'
  return <header className="topbar">
    <button type="button" className="brand" aria-label="Semester, přehled" onClick={() => onView('overview')}>
      <Logo />
      <span className="brand-word">semester</span>
    </button>
    <nav className="nav" aria-label="Hlavní navigace">
      {NAV.map(item => <button type="button" key={item.id} aria-current={view === item.id ? 'page' : undefined} onClick={() => onView(item.id)}>{item.label}</button>)}
    </nav>
    <div className="topbar-end">
      {importedAt && <span className="topbar-note">Výpis {fromDate(importedAt)}</span>}
      <button type="button" className="btn" onClick={onImport}><Upload size={14} />Nahrát nový výpis (PDF)</button>
      <button type="button" className="avatar" aria-label={`Nastavení (profil ${name})`} aria-current={view === 'settings' ? 'page' : undefined} onClick={() => onView('settings')}>{initial}</button>
    </div>
  </header>
}
