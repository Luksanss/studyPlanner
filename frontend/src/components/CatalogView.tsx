import { useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Check, ChevronRight, Info, Search, SlidersHorizontal, Star, X } from 'lucide-react'
import { completedCodes, type StudyState } from '../lib/model'
import {
  catalogueRows, chips, clearFilters, COMPLETIONS, countLabel, CREDIT_BANDS, departments, emptySuggestions, filterCount,
  filterRows, forMe, HOUR_BANDS, isOpen, LANGUAGES, planContext, ROLE_FILTERS, SCOPES, SEASON_FILTERS, SEASON_SHORT,
  semesterOptions, shortName, SORTS, sortRows, type CatalogueFilters, type CatalogueRow, type CatalogueSort, type ForMe,
  type PlanContext,
} from '../lib/catalog'
import { loadCatalogueList, loadPlan, type CatalogueList } from '../lib/sources'
import type { SourcePlan } from '../lib/sourceTypes'
import { moreLabel } from '../lib/plan'
import CatalogDetail from './CatalogDetail'
import SemesterMenu, { StarButton } from './SemesterMenu'
import { fmt, RoleChip } from './ui'
import '../styles/catalog.css'

const PAGE = 50
const PHONE = '(max-width: 760px)'

type ListState = { status: 'loading'; bytes: number } | { status: 'ready'; list: CatalogueList } | { status: 'error'; message: string }

function usePhone() {
  return useSyncExternalStore(
    notify => {
      const query = window.matchMedia(PHONE)
      query.addEventListener('change', notify)
      return () => query.removeEventListener('change', notify)
    },
    () => window.matchMedia(PHONE).matches,
  )
}

const dateFormat = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' })

export interface CatalogViewProps {
  state: StudyState
  filters: CatalogueFilters
  sort: CatalogueSort
  onFilters: (filters: CatalogueFilters) => void
  onSort: (sort: CatalogueSort) => void
  /** The course panel, for a course already planned or passed. */
  onCourse: (code: string) => void
  /** Star or unstar; a course the study lacks is looked up and added first. */
  onStar: (code: string) => Promise<void>
  /** Into a semester; the app shows move warnings and commits. */
  onAddToPlan: (code: string, semester: string) => Promise<void>
}

/** "Katalog" (Catalog.dc.html, MCatalog*.dc.html): every FEL course, filtered and ranked for this study. */
export default function CatalogView({ state: s, filters, sort, onFilters, onSort, onCourse, onStar, onAddToPlan }: CatalogViewProps) {
  const phone = usePhone()
  const [list, setList] = useState<ListState>({ status: 'loading', bytes: 0 })
  const [plan, setPlan] = useState<SourcePlan | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [shown, setShown] = useState(PAGE)
  const [detail, setDetail] = useState<string | null>(null)
  const [sheet, setSheet] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    loadCatalogueList(bytes => { if (!stale) setList({ status: 'loading', bytes }) }, attempt > 0).then(
      result => { if (!stale) setList({ status: 'ready', list: result }) },
      (err: unknown) => { if (!stale) setList({ status: 'error', message: err instanceof Error ? err.message : '' }) },
    )
    loadPlan().then(r => { if (!stale) setPlan(r.data) }, () => {})
    return () => { stale = true }
  }, [attempt])

  function retry() {
    setList({ status: 'loading', bytes: 0 })
    setAttempt(n => n + 1)
  }

  const query = useDeferredValue(filters.query)
  const ctx = useMemo(() => planContext(s), [s])
  const entries = list.status === 'ready' ? list.list.entries : null
  const rows = useMemo(() => (list.status === 'loading' ? [] : catalogueRows(s, entries, plan)), [s, entries, plan, list.status])
  const active = useMemo(() => ({ ...filters, query }), [filters, query])
  const results = useMemo(() => sortRows(ctx, filterRows(ctx, rows, active), sort), [ctx, rows, active, sort])
  const departmentList = useMemo(() => departments(rows), [rows])
  const starredCount = useMemo(() => {
    const done = completedCodes(s)
    return s.courses.filter(c => c.starred && !done.has(c.code)).length
  }, [s])

  // A new search or filter starts at the top of the list again.
  const [lastKey, setLastKey] = useState('')
  const key = JSON.stringify([active, sort])
  if (key !== lastKey) {
    setLastKey(key)
    setShown(PAGE)
  }

  const set = (patch: Partial<CatalogueFilters>) => onFilters({ ...filters, ...patch })
  const toggle = <K extends keyof CatalogueFilters>(k: K, value: CatalogueFilters[K] extends (infer T)[] ? T : never) => {
    const current = filters[k] as unknown[]
    set({ [k]: current.includes(value) ? current.filter(v => v !== value) : [...current, value] } as Partial<CatalogueFilters>)
  }

  async function run(code: string, action: () => Promise<void>) {
    if (busy) return
    setBusy(code)
    try {
      await action()
    } finally {
      setBusy(null)
    }
  }

  const star = (row: CatalogueRow) => run(row.code, () => onStar(row.code))
  const pick = (row: CatalogueRow, semester: string) => run(row.code, () => onAddToPlan(row.code, semester))
  function open(row: CatalogueRow) {
    if (row.course && !isOpen(ctx, row)) onCourse(row.code)
    else setDetail(row.code)
  }

  const detailRow = detail ? rows.find(r => r.code === detail) ?? null : null
  const visible = results.slice(0, shown)
  const activeChips = chips(filters)
  const loading = list.status === 'loading'

  const filterPanel = <Filters
    filters={filters}
    phone={phone}
    starredCount={starredCount}
    departments={departmentList}
    onSet={set}
    onToggle={toggle}
  />

  return <main className="page catalog-page">
    <div className="catalog-head">
      <h1 className="page-title">Katalog</h1>
      <label className="search catalog-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          aria-label="Hledat předmět"
          placeholder={phone ? 'Kód nebo název' : 'Kód nebo název, klidně bez diakritiky'}
          value={filters.query}
          onChange={e => set({ query: e.target.value })}
          onKeyDown={e => { if (e.key === 'Escape') set({ query: '' }) }}
        />
      </label>
      {!phone && <Segmented label="Rozsah katalogu" value={filters.scope} options={SCOPES} onChange={scope => set({ scope })} />}
    </div>

    <div className="catalog-layout">
      {!phone && <aside className="catalog-filters" aria-label="Filtry">{filterPanel}</aside>}

      <section className="catalog-results" aria-label="Výsledky">
        <div className="results-bar">
          {phone && <button type="button" className="btn primary filters-btn" onClick={() => setSheet(true)}>
            <SlidersHorizontal size={14} aria-hidden="true" />Filtry{filterCount(filters) ? ` · ${filterCount(filters)}` : ''}
          </button>}
          {!phone && !loading && <span className="results-count">{countLabel(results.length)}</span>}
          <div className="chip-row">
            {activeChips.map(c => <span key={c.key} className="filter-chip">
              {c.label}
              <button type="button" aria-label={`Zrušit filtr ${c.label}`} onClick={() => onFilters(c.without(filters))}><X size={12} aria-hidden="true" /></button>
            </span>)}
            {!phone && activeChips.length > 0 && <button type="button" className="link-btn" onClick={() => onFilters(clearFilters(filters))}>Zrušit filtry</button>}
          </div>
          <label className="sort">
            {!phone && 'Řadit'}
            <select className="select" aria-label="Řadit" value={sort} onChange={e => onSort(e.target.value as CatalogueSort)}>
              {SORTS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        </div>
        {phone && !loading && <span className="results-count">{countLabel(results.length)}</span>}

        {list.status === 'error' && <div className="alert" role="status">
          <Info size={16} aria-hidden="true" />
          <div>Katalog je teď nedostupný. Ukazuju jen tvůj plán a Vybrané. <button type="button" className="link-btn" onClick={retry}>Zkusit znovu</button></div>
        </div>}
        {list.status === 'ready' && list.list.offline && <div className="alert" role="status">
          <Info size={16} aria-hidden="true" />
          <div><strong>Katalog se mi nepodařilo aktualizovat.</strong> Používám data uložená {dateFormat.format(new Date(list.list.savedAt))}. <button type="button" className="link-btn" onClick={retry}>Zkusit znovu</button></div>
        </div>}

        {loading && <div className="card catalog-loading" role="status">
          <div className="loading-top"><strong>Načítám katalog FEL…</strong>{list.bytes > 0 && <span className="mono">{fmt(list.bytes / 1e6)} MB</span>}</div>
          <span className="loading-bar" aria-hidden="true"><span /></span>
          <div className="skeleton" aria-hidden="true"><span style={{ width: '62%' }} /><span style={{ width: '48%' }} /><span style={{ width: '56%' }} /><span style={{ width: '40%' }} /></div>
        </div>}

        {!loading && !results.length && <Empty
          suggestions={emptySuggestions(ctx, rows, active)}
          onApply={f => onFilters({ ...f, query: filters.query })}
        />}

        {!loading && results.length > 0 && (phone
          ? <ul className="catalog-cards">
              {visible.map(row => <Card key={row.code} row={row} ctx={ctx} busy={busy === row.code} onOpen={() => open(row)} onStar={() => star(row)} />)}
            </ul>
          : <div className="table-wrap catalog-table">
              <table className="t">
                <thead><tr>
                  <th scope="col" className="star-col"><span className="sr-only">Vybrané</span><Star size={14} aria-hidden="true" /></th>
                  <th scope="col">Předmět</th>
                  <th scope="col" className="r">Kr.</th>
                  <th scope="col">Týdně</th>
                  <th scope="col">Semestr</th>
                  <th scope="col">Pro mě</th>
                  <th scope="col" className="r"><span className="sr-only">Akce</span></th>
                </tr></thead>
                <tbody>
                  {visible.map(row => <Row
                    key={row.code}
                    row={row}
                    ctx={ctx}
                    busy={busy === row.code}
                    onOpen={() => open(row)}
                    onStar={() => star(row)}
                    onPick={sem => pick(row, sem)}
                  />)}
                </tbody>
              </table>
            </div>)}

        {!loading && results.length > shown && <button type="button" className="link-btn more-btn" onClick={() => setShown(shown + PAGE)}>
          {moreLabel(Math.min(PAGE, results.length - shown))}
        </button>}
      </section>
    </div>

    {phone && sheet && <FilterSheet count={results.length} onClose={() => setSheet(false)} onClear={() => onFilters(clearFilters(filters))}>
      {filterPanel}
    </FilterSheet>}

    {detailRow && <CatalogDetail
      key={detailRow.code}
      state={s}
      row={detailRow}
      ctx={ctx}
      plan={plan}
      busy={busy === detailRow.code}
      onClose={() => setDetail(null)}
      onStar={() => star(detailRow)}
      onPick={sem => pick(detailRow, sem)}
    />}
  </main>
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return <div className="segmented scope" role="group" aria-label={label}>
    {options.map(o => <button type="button" key={o.id} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>)}
  </div>
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="pill" aria-pressed={on} onClick={onClick}>{children}</button>
}

/** The sidebar (Catalog.dc.html) or, on a phone, the bottom sheet's body (MCatalogFilters.dc.html). */
function Filters({ filters: f, phone, starredCount, departments: depts, onSet, onToggle }: {
  filters: CatalogueFilters
  phone: boolean
  starredCount: number
  departments: string[]
  onSet: (patch: Partial<CatalogueFilters>) => void
  onToggle: <K extends keyof CatalogueFilters>(k: K, value: CatalogueFilters[K] extends (infer T)[] ? T : never) => void
}) {
  const group = (legend: string, body: ReactNode) => <div className="filter-group" role="group" aria-label={legend}>
    <span className="filter-legend" aria-hidden="true">{legend}</span>
    {body}
  </div>
  return <>
    {phone && group('Rozsah', <div className="pills">{SCOPES.map(o => <Pill key={o.id} on={f.scope === o.id} onClick={() => onSet({ scope: o.id })}>{o.label}</Pill>)}</div>)}
    <label className="check-line starred-line">
      <input type="checkbox" checked={f.starredOnly} onChange={e => onSet({ starredOnly: e.target.checked })} />
      <Star size={14} className="blue-text" fill="currentColor" aria-hidden="true" />Jen vybrané <span className="mono muted">{starredCount}</span>
    </label>
    {group('Role v plánu', phone
      ? <div className="pills">{ROLE_FILTERS.map(r => <Pill key={r.id} on={f.roles.includes(r.id)} onClick={() => onToggle('roles', r.id)}>{r.label}</Pill>)}</div>
      : ROLE_FILTERS.map(r => <label key={r.id} className="check-line">
          <input type="checkbox" checked={f.roles.includes(r.id)} onChange={() => onToggle('roles', r.id)} />
          {r.chip && <RoleChip role={r.chip} />}{r.label}
        </label>))}
    {group('Semestr', <div className="pills">{SEASON_FILTERS.map(o => <Pill key={o.id} on={f.seasons.includes(o.id)} onClick={() => onToggle('seasons', o.id)}>{o.label}</Pill>)}</div>)}
    {group('Vypsáno', <div className="pills">
      <Pill on={f.offeredNow} onClick={() => onSet({ offeredNow: true })}>teď</Pill>
      <Pill on={!f.offeredNow} onClick={() => onSet({ offeredNow: false })}>kdykoli</Pill>
    </div>)}
    {group('Kredity', <div className="pills">{CREDIT_BANDS.map(o => <Pill key={o.id} on={f.credits.includes(o.id)} onClick={() => onToggle('credits', o.id)}>{o.label}</Pill>)}</div>)}
    {group('Hodiny týdně', <div className="pills">{HOUR_BANDS.map(o => <Pill key={o.id} on={f.hours.includes(o.id)} onClick={() => onToggle('hours', o.id)}>{o.label}</Pill>)}</div>)}
    {group('Zakončení', <div className="pills">{COMPLETIONS.map(o => <Pill key={o} on={f.completion.includes(o)} onClick={() => onToggle('completion', o)}>{o}</Pill>)}</div>)}
    {group('Jazyk a katedra', <>
      <div className="pills">{LANGUAGES.map(o => <Pill key={o} on={f.languages.includes(o)} onClick={() => onToggle('languages', o)}>{o}</Pill>)}</div>
      <select className="select dept" aria-label="Katedra" value={f.department} onChange={e => onSet({ department: e.target.value })}>
        <option value="">Všechny katedry</option>
        {depts.map(d => <option key={d} value={d}>{d}</option>)}
      </select>
    </>)}
    <label className={`check-line taken-line ${phone ? 'end' : ''}`}>
      <input type="checkbox" checked={f.hideTaken} onChange={e => onSet({ hideTaken: e.target.checked })} />
      Skrýt splněné a naplánované
    </label>
  </>
}

function FilterSheet({ count, onClose, onClear, children }: { count: number; onClose: () => void; onClear: () => void; children: ReactNode }) {
  return <dialog
    className="sheet"
    aria-label="Filtry"
    ref={el => { if (el && !el.open) el.showModal() }}
    onCancel={e => { e.preventDefault(); onClose() }}
    onClick={e => { if (e.target === e.currentTarget) onClose() }}
  >
    <div className="sheet-grip" aria-hidden="true" />
    <div className="sheet-head">
      <h2>Filtry</h2>
      <button type="button" className="link-btn" onClick={onClear}>Zrušit filtry</button>
    </div>
    <div className="sheet-body">{children}</div>
    <div className="sheet-foot"><button type="button" className="btn primary block" onClick={onClose}>Zobrazit {countLabel(count)}</button></div>
  </dialog>
}

function Empty({ suggestions, onApply }: { suggestions: { label: string; filters: CatalogueFilters }[]; onApply: (f: CatalogueFilters) => void }) {
  return <div className="card catalog-empty">
    <strong>Nic nenalezeno</strong>
    {suggestions.length > 0 && <div className="pills">
      {suggestions.map(sg => <button type="button" key={sg.label} className="pill" onClick={() => onApply(sg.filters)}>{sg.label}</button>)}
    </div>}
  </div>
}

function Offered({ row }: { row: CatalogueRow }) {
  return row.offered.length
    ? <span className="offered on">vypsáno</span>
    : <span className="offered">nevypsáno</span>
}

function hoursText(row: CatalogueRow) {
  return row.hours === null ? '? h' : `${fmt(row.hours)} h`
}

/** The "Pro mě" cell (desktop): two short lines. */
function ForMeCell({ me }: { me: ForMe }) {
  switch (me.kind) {
    case 'passed':
      return <div className="for-me"><span className="ok-text strong"><Check size={14} aria-hidden="true" />Splněno</span><span className="muted">{me.detail}</span></div>
    case 'placed':
      return <div className="for-me"><span className="strong"><span className="placed-mark" aria-hidden="true" />V plánu</span><span className="muted">{me.semester}</span></div>
    case 'outside':
      return <div className="for-me"><span className="strong">Mimo katalog FEL</span>{me.detail && <span className="warn-text">{me.detail}</span>}</div>
    case 'nowhere':
      return <div className="for-me"><span className="strong">Nehodí se nikam</span><span className="warn-text">{me.reason}{me.repeat ? ' · k opakování' : ''}</span></div>
    case 'fits': {
      const where = me.semesters.map(shortName).join(' · ')
      return <div className="for-me">
        {me.offeredNow
          ? <span className="blue-text strong"><Check size={14} aria-hidden="true" />{where}</span>
          : <span className="strong">{where}</span>}
        {me.offeredNow
          ? <span className={me.repeat ? 'warn-text' : 'muted'}>{me.repeat ? 'k opakování · ' : ''}{me.counts.text}</span>
          : <span className="warn-text">teď nevypsán</span>}
      </div>
    }
  }
}

/** The phone card's third line: "Hodí se: Léto 2027 · Odborné PV". */
function forMeLine(me: ForMe): { text: string; tone: string } {
  switch (me.kind) {
    case 'passed': return { text: `Splněno · ${me.detail}`, tone: 'ok-text' }
    case 'placed': return { text: `V plánu · ${me.semester}`, tone: '' }
    case 'outside': return { text: `Mimo katalog FEL${me.detail ? ` · ${me.detail}` : ''}`, tone: me.detail ? 'warn-text' : '' }
    case 'nowhere': return { text: `Nehodí se nikam · ${me.reason}`, tone: 'warn-text' }
    case 'fits': {
      const where = me.semesters.map(shortName).join(', ')
      if (!me.offeredNow) return { text: `${where} · teď nevypsán`, tone: 'warn-text' }
      return { text: `Hodí se: ${where} · ${me.counts.text.split(' · ')[0]}`, tone: 'blue-text' }
    }
  }
}

function Row({ row, ctx, busy, onOpen, onStar, onPick }: {
  row: CatalogueRow
  ctx: PlanContext
  busy: boolean
  onOpen: () => void
  onStar: () => void
  onPick: (semester: string) => void
}) {
  const me = forMe(ctx, row)
  const starred = !!row.course?.starred
  const open = isOpen(ctx, row)
  return <tr className="clickable" onClick={onOpen}>
    <td className="star-col" onClick={e => e.stopPropagation()}>
      <StarButton starred={starred} name={row.name} busy={busy} onToggle={onStar} />
    </td>
    <th scope="row" className="course-cell">
      <span className="name-line">{row.role ? <RoleChip role={row.role} /> : <span className="role role-out" title="Mimo plán">–</span>}<span className="name">{row.name}</span></span>
      <span className="sub-line"><span className="code">{row.code}</span>{row.department && <span>{row.department}</span>}{row.completion && <span>{row.completion}</span>}</span>
    </th>
    <td className="r credits">{fmt(row.credits)}</td>
    <td><div className="two-line"><span className="strong-500">{hoursText(row)}</span><span className="range-mono">{row.range || 'rozsah ?'}</span></div></td>
    <td><div className="two-line"><span>{SEASON_SHORT[row.season]}</span><Offered row={row} /></div></td>
    <td><ForMeCell me={me} /></td>
    <td className="r" onClick={e => e.stopPropagation()}>
      <div className="row-actions">
        {open && <SemesterMenu options={semesterOptions(ctx, row)} starred={starred} disabled={busy} onPick={onPick} onStar={onStar} />}
        <button type="button" className="icon-btn chevron" aria-label={`Detail předmětu ${row.name}`} onClick={onOpen}><ChevronRight size={16} aria-hidden="true" /></button>
      </div>
    </td>
  </tr>
}

function Card({ row, ctx, busy, onOpen, onStar }: { row: CatalogueRow; ctx: PlanContext; busy: boolean; onOpen: () => void; onStar: () => void }) {
  const line = forMeLine(forMe(ctx, row))
  return <li className="catalog-card">
    <button type="button" className="card-main" onClick={onOpen}>
      <span className="name-line">
        {row.role ? <RoleChip role={row.role} /> : <span className="role role-out" title="Mimo plán">–</span>}
        <span className="name">{row.name}</span>
        <span className="cr">{fmt(row.credits)}<span> kr.</span></span>
      </span>
      <span className="sub-line"><span className="code">{row.code}</span><span>{hoursText(row)}</span><span>{SEASON_SHORT[row.season]}</span><Offered row={row} /></span>
      <span className={`for-line ${line.tone}`}>{line.text}</span>
    </button>
    <StarButton starred={!!row.course?.starred} name={row.name} busy={busy} onToggle={onStar} />
  </li>
}
