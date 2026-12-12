import { useState, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { Check, RotateCcw, Search, Upload } from 'lucide-react'
import { completedCodes, earnedCredits, type StudyState } from '../lib/model'
import { plural } from '../lib/insights'
import {
  completionLabel, filterCounts, filterRows, fromDate, resultRows, rowLabel, semesterNote, semesterSummaries, STATUS_LABELS,
  type ResultFilter, type ResultRow, type RowStatus, type SemesterNote, type SemesterSummary,
} from '../lib/results'
import { fmt2, RoleChip } from './ui'
import '../styles/results.css'

const FILTERS: { id: ResultFilter; label: string }[] = [
  { id: 'all', label: 'Vše' },
  { id: 'passed', label: 'Splněné' },
  { id: 'failed', label: 'Nesplněné' },
  { id: 'none', label: 'Bez výsledku' },
]

const COLUMNS: { label: string; width: string; className?: string }[] = [
  { label: 'Předmět', width: '28%' },
  { label: 'Kód', width: '10%' },
  { label: 'Role', width: '6%' },
  { label: 'Kr.', width: '5%', className: 'r' },
  { label: 'Ukončení', width: '8%' },
  { label: 'Zápočet', width: '7%', className: 'c' },
  { label: 'Známka', width: '7%', className: 'c' },
  { label: 'Datum', width: '9%' },
  { label: 'Vyučující', width: '8%' },
  { label: 'Stav', width: '12%' },
]

const TONE: Record<SemesterNote['tone'], string> = { blue: 'blue-text', warn: 'warn-text', muted: 'muted' }

const STATUS: Record<RowStatus, { className: string; icon: ReactNode }> = {
  'passed': { className: 'ok-text', icon: <Check size={13} /> },
  'failed': { className: 'bad-text', icon: <RotateCcw size={13} /> },
  'passed-later': { className: 'muted', icon: <Check size={13} /> },
  'enrolled': { className: 'blue-text', icon: <span className="results-dot" aria-hidden="true" /> },
  'no-result': { className: 'muted', icon: null },
}

export default function ResultsView({ state: s, onImport, onCourse }: {
  state: StudyState
  onImport: () => void
  onCourse: (code: string) => void
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ResultFilter>('all')
  const rows = resultRows(s)
  const counts = filterCounts(rows, query)
  const visible = filterRows(rows, query, filter)
  const semesters = semesterSummaries(rows).filter(t => visible.some(r => r.enrollment.semester === t.id))
  const passed = completedCodes(s).size
  const { weightedAverage, average, importedAt } = s.official

  function reset() {
    setQuery('')
    setFilter('all')
  }

  return <main className="page results-page">
    <div className="page-head">
      <div>
        <h1 className="page-title">Výsledky a historie</h1>
        <p className="page-sub">
          {earnedCredits(s)} kr. · {passed} {plural(passed, 'splněný předmět', 'splněné předměty', 'splněných předmětů')}
          {weightedAverage !== null && <> · vážený průměr <strong>{fmt2(weightedAverage)}</strong></>}
          {average !== null && <> · průměr <strong>{fmt2(average)}</strong></>}
          {importedAt && ` · z výpisu ${fromDate(importedAt)}`}
        </p>
      </div>
      <button type="button" className="btn" onClick={onImport}><Upload size={14} />Nahrát nový výpis (PDF)</button>
    </div>

    {rows.length > 0 && <div className="results-tools">
      <label className="search">
        <Search size={14} />
        <input
          type="search"
          aria-label="Hledat předmět"
          placeholder="Předmět, kód nebo vyučující"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </label>
      <div className="segmented" role="group" aria-label="Filtr výsledků">
        {FILTERS.map(f => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
          {f.label} <span className="mono">{counts[f.id]}</span>
        </button>)}
      </div>
      <span className="results-note">Kredity za opakovaný předmět počítám do postupu jen jednou.</span>
    </div>}

    {!rows.length && <div className="results-empty">
      <p>Zatím tu nejsou žádné výsledky. Nahraj výpis z KOSu a ukážu ti je po semestrech.</p>
    </div>}

    {rows.length > 0 && !visible.length && <div className="results-empty">
      <p>Ve výpisu nic takového nemám.</p>
      <button type="button" className="link-btn" onClick={reset}>{query && filter !== 'all' ? 'Zrušit hledání a filtr' : query ? 'Zrušit hledání' : 'Zobrazit vše'}</button>
    </div>}

    {semesters.map(t => <Semester key={t.id} summary={t} rows={visible.filter(r => r.enrollment.semester === t.id)} onCourse={onCourse} />)}
  </main>
}

function Semester({ summary: t, rows, onCourse }: { summary: SemesterSummary; rows: ResultRow[]; onCourse: (code: string) => void }) {
  const note = semesterNote(t)
  const headingId = `results-${t.id}`
  return <section className="results-semester" aria-labelledby={headingId}>
    <div className="results-semester-head">
      <h2 id={headingId} className="h2">{t.name}</h2>
      <span className="mono">{t.id}</span>
      <span className="results-semester-sum">
        <span className={TONE[note.tone]}>{note.text}</span>
        <strong>{t.earned} / {t.enrolled} kr.</strong>
      </span>
    </div>
    <div className="table-wrap">
      <table className="t results-table">
        <thead>
          <tr>{COLUMNS.map(c => <th key={c.label} scope="col" className={c.className} style={{ width: c.width }}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(r => <Row key={r.enrollment.id} row={r} onCourse={onCourse} />)}
        </tbody>
      </table>
    </div>
  </section>
}

function Row({ row, onCourse }: { row: ResultRow; onCourse: (code: string) => void }) {
  const e = row.enrollment
  const status = STATUS[row.status]
  const open = () => onCourse(e.code)
  // Enter and Space, like a native button; preventDefault keeps Space from scrolling the page.
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    if (!event.repeat) open()
  }
  return <tr className="clickable" role="button" tabIndex={0} aria-label={rowLabel(row)} onClick={open} onKeyDown={onKeyDown}>
    <th scope="row">{row.name}</th>
    <td className="results-code">{e.code}</td>
    <td><RoleChip role={e.role} /></td>
    <td className="r results-credits">{e.credits}</td>
    <td className="muted">{completionLabel(e.completion)}</td>
    <td className="c">{e.assessment ? <span className={`results-mark ${e.assessment === 'N' ? 'bad-text' : ''}`}>{e.assessment}</span> : <Dash />}</td>
    <td className="c">{e.grade ? <span className={`results-grade ${e.grade === 'F' ? 'bad-text' : ''}`}>{e.grade}</span> : <Dash />}</td>
    <td className="results-nowrap">{e.date || <Dash />}</td>
    <td className="muted results-nowrap">{e.teacher || <Dash />}</td>
    <td className={status.className}><span className="status">{status.icon}{STATUS_LABELS[row.status]}</span></td>
  </tr>
}

function Dash() {
  return <span className="faint">—</span>
}
