import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { AlertTriangle, Check, GripVertical, Plus, RotateCcw, Search } from 'lucide-react'
import { activePlan, completedCodes, repeatingCodes, SEMESTERS, type Course, type StudyState } from '../lib/model'
import { CURRENT_SEMESTER, plural, progress, semesterLoad, type Load, type Progress } from '../lib/insights'
import { searchCatalogue, type CatalogueHit } from '../lib/sources'
import {
  completedLine, courseFlags, defaultPoolFilter, filterPool, groupNote, groupStatuses, groupValue, moreLabel, newCatalogueHits,
  planBanner, poolCounts, poolCourses, poolFlags, roomLabel, roomSemester, SEASON_WORDS, searchStudy, semesterCourses,
  weekNotes, weekParts, weekScale, type CardFlag, type GroupStatus, type PoolFilter,
} from '../lib/plan'
import { Bar, fmt, RoleChip, Swatch, teachingHours, type Segment } from './ui'
import '../styles/plan.css'

const NEW_VARIANT = '__new-variant__'
const POOL = 'pool'
const POOL_LIMIT = 6
const SEARCH_DELAY_MS = 300

const TABS: { id: PoolFilter; label: string }[] = [
  { id: 'PV', label: 'PV' },
  { id: 'repeat', label: 'Opakování' },
  { id: 'all', label: 'Vše' },
]

const EMPTY_POOL: Record<PoolFilter, string> = {
  PV: 'Žádný povinně volitelný předmět nečeká na zařazení.',
  repeat: 'Nic k opakování mimo plán.',
  all: 'Zásobník je prázdný. Všechno je v plánu nebo splněné.',
}

type Remote = { query: string; status: 'ok'; hits: CatalogueHit[] } | { query: string; status: 'error'; error: string }

export interface PlanViewProps {
  state: StudyState
  /** Initial pool tab, e.g. from a "Vybrat předmět" issue action. */
  poolFilter?: PoolFilter
  /** null = back to the pool; the app shows move warnings and commits. */
  onMove: (code: string, semester: string | null) => void
  onCourse: (code: string) => void
  onAdd: () => void
  onAddFromCatalogue: (code: string) => Promise<void>
  onSwitchPlan: (id: string) => void
  onNewVariant: () => void
  onSettings: () => void
}

export default function PlanView({ state: s, poolFilter, onMove, onCourse, onAdd, onAddFromCatalogue, onSwitchPlan, onNewVariant, onSettings }: PlanViewProps) {
  const plan = activePlan(s)
  const lessonMinutes = s.settings.lessonMinutes

  const board = useMemo(() => {
    const repeating = repeatingCodes(s)
    const pool = poolCourses(s, repeating)
    return {
      repeating,
      done: completedCodes(s),
      progress: progress(s),
      banner: planBanner(s),
      room: roomSemester(s),
      scale: weekScale(s),
      groups: groupStatuses(s),
      pool,
      counts: poolCounts(pool, repeating),
      semesters: SEMESTERS.map(sem => {
        const courses = semesterCourses(s, sem.id, repeating)
        return {
          ...sem,
          courses: courses.map(c => ({ course: c, flags: courseFlags(s, c, sem.id, repeating) })),
          credits: courses.reduce((n, c) => n + c.credits, 0),
          load: semesterLoad(s, sem.id),
        }
      }),
    }
  }, [s])
  const p = board.progress
  const hasSelfStudy = board.semesters.some(sem => sem.load.selfStudy > 0)

  // ---- Pool tab, search and catalogue lookup ----

  const [tab, setTab] = useState<PoolFilter>(() => poolFilter ?? defaultPoolFilter(board.pool, board.repeating))
  const [lastPoolFilter, setLastPoolFilter] = useState(poolFilter)
  if (poolFilter !== lastPoolFilter) {
    setLastPoolFilter(poolFilter)
    if (poolFilter) setTab(poolFilter)
  }
  const [expanded, setExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState<Remote | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [addError, setAddError] = useState('')
  const poolRef = useRef<HTMLElement>(null)

  const q = query.trim()
  const searching = q.length > 0
  const remoteOn = q.length >= 3
  const loading = remoteOn && remote?.query !== q

  useEffect(() => {
    if (!remoteOn) return
    let stale = false
    const timer = window.setTimeout(() => {
      searchCatalogue(q).then(
        hits => { if (!stale) setRemote({ query: q, status: 'ok', hits }) },
        (err: unknown) => { if (!stale) setRemote({ query: q, status: 'error', error: err instanceof Error ? err.message : '' }) },
      )
    }, SEARCH_DELAY_MS)
    return () => {
      stale = true
      window.clearTimeout(timer)
    }
  }, [q, remoteOn])

  function revealPool() {
    const el = poolRef.current
    if (!el) return
    const top = el.getBoundingClientRect().top
    if (top < 64 || top > window.innerHeight - 160) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function showElectives() {
    setTab('PV')
    setExpanded(false)
    setQuery('')
    revealPool()
  }

  async function addFromCatalogue(code: string) {
    if (adding) return
    setAdding(code)
    setAddError('')
    try {
      await onAddFromCatalogue(code)
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` ${err.message}` : ''
      setAddError(`Předmět ${code} se nepodařilo přidat.${detail}`)
    } finally {
      setAdding(null)
    }
  }

  // ---- Drag and drop ----

  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  const movable = (code: string) => s.courses.some(c => c.code === code) && !board.done.has(code)

  function dragSource(code: string) {
    return {
      draggable: true,
      onDragStart: (e: DragEvent<HTMLElement>) => {
        e.dataTransfer.setData('text/plain', code)
        e.dataTransfer.effectAllowed = 'move'
        setDrag(code)
      },
      onDragEnd: () => {
        setDrag(null)
        setOver(null)
      },
    }
  }

  function dropTarget(target: string | null) {
    const key = target ?? POOL
    return {
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!drag) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (over !== key) setOver(key)
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(o => (o === key ? null : o))
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!drag) return
        e.preventDefault()
        const code = drag
        setDrag(null)
        setOver(null)
        if (movable(code) && (plan.placements[code] ?? null) !== target) onMove(code, target)
      },
    }
  }

  const activate = (code: string) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onCourse(code)
    }
  }

  // ---- Render ----

  const list = filterPool(board.pool, tab, board.repeating)
  const shown = expanded ? list : list.slice(0, POOL_LIMIT)
  const local = searching ? searchStudy(s, q) : []
  const hits = remote?.status === 'ok' && remote.query === q ? newCatalogueHits(s, remote.hits) : []

  function hoursText(c: Course) {
    return c.hoursKnown === false ? <span className="warn-text">? h</span> : `${fmt(teachingHours(c, lessonMinutes))} h`
  }

  function card(c: Course, flags: CardFlag[], pool = false) {
    return <div
      key={c.code}
      role="button"
      tabIndex={0}
      className={`course-card ${pool ? 'pool' : ''} ${drag === c.code ? 'dragging' : ''}`}
      {...dragSource(c.code)}
      onClick={() => onCourse(c.code)}
      onKeyDown={activate(c.code)}
    >
      <span className="grip" aria-hidden="true"><GripVertical size={14} /></span>
      <span className="body">
        <span className="row1">
          <span className="title">{c.name}</span>
          <span className="cr">{c.credits}<span> kr.</span></span>
        </span>
        <span className="row2">
          <RoleChip role={c.role} />
          <span className="code">{c.code}</span>
          <span aria-hidden="true">·</span>
          {pool && <><span>{SEASON_WORDS[c.season]}</span><span aria-hidden="true">·</span></>}
          <span className="num">{hoursText(c)}</span>
          {pool && flags.map(f => <FlagTag key={f.text} flag={f} />)}
        </span>
        {!pool && flags.length > 0 && <span className="flags">{flags.map(f => <FlagTag key={f.text} flag={f} />)}</span>}
      </span>
    </div>
  }

  function localRow(c: Course) {
    const done = board.done.has(c.code)
    const placed = plan.placements[c.code]
    const where = done ? 'splněno' : placed ? SEMESTERS.find(sem => sem.id === placed)?.short : null
    return <div
      key={c.code}
      role="button"
      tabIndex={0}
      className={`result-row ${drag === c.code ? 'dragging' : ''}`}
      {...(done ? { draggable: false } : dragSource(c.code))}
      onClick={() => onCourse(c.code)}
      onKeyDown={activate(c.code)}
    >
      <RoleChip role={c.role} />
      <span className="name">{c.name}</span>
      <span className="meta">{c.credits} kr. · {c.hoursKnown === false ? '? h' : `${fmt(teachingHours(c, lessonMinutes))} h`}{where ? ` · ${where}` : ''}</span>
    </div>
  }

  return <main className="page plan-page">
    <div className="plan-head">
      <h1 className="page-title">Plán semestrů</h1>
      <label className="variant">
        Varianta
        <select
          className="select"
          value={plan.id}
          onChange={e => (e.target.value === NEW_VARIANT ? onNewVariant() : onSwitchPlan(e.target.value))}
        >
          {s.plans.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          <option value={NEW_VARIANT}>Nová varianta…</option>
        </select>
      </label>
      <div className="plan-tools">
        <button type="button" className="btn primary lg" onClick={onAdd}><Plus size={14} />Přidat předmět</button>
      </div>
    </div>

    <div className="plan-legend">
      <span><RoleChip role="P" />povinný</span>
      <span><RoleChip role="PV" />povinně volitelný</span>
      <span><RoleChip role="V" />volitelný</span>
      <span className="sep" aria-hidden="true" />
      <span><Swatch className="seg-teach" />výuka</span>
      <span><Swatch className="seg-work" />práce {fmt(s.settings.workHours)} h</span>
      {hasSelfStudy && <span><Swatch className="seg-self" />samostudium</span>}
      {s.settings.weekBudget === null
        ? <span>limit týdne nenastaven · <button type="button" className="link-btn" onClick={onSettings}>Nastavit</button></span>
        : <span>limit {fmt(s.settings.weekBudget)} h</span>}
    </div>

    {board.banner && <div className="banner" role="status">
      <strong><AlertTriangle size={16} />{board.banner.title}</strong>
      <span>{board.banner.detail}</span>
    </div>}

    <div className="plan-layout">
      <div className="semesters">
        {board.semesters.map(sem => {
          const current = sem.id === CURRENT_SEMESTER
          return <section
            key={sem.id}
            aria-label={`${sem.index}. semestr, ${sem.name}`}
            className={`semester ${current ? 'current' : ''} ${over === sem.id ? 'drop-over' : ''}`}
            {...dropTarget(sem.id)}
          >
            <header className="semester-head">
              <div className="semester-title">
                <span><span className="no">{sem.index}</span><span className="name">{sem.name}</span></span>
                {current && <span className="live-dot">probíhá</span>}
              </div>
              <div className="semester-sum">
                <span className="cr"><strong>{sem.credits}</strong><span>kr.</span></span>
                <span>{sem.courses.length} {plural(sem.courses.length, 'předmět', 'předměty', 'předmětů')}</span>
              </div>
              <Week load={sem.load} scale={board.scale} />
            </header>
            <div className="semester-body">
              {sem.courses.map(({ course, flags }) => card(course, flags))}
            </div>
            {board.room === sem.id
              ? <button type="button" className="dropzone room" onClick={showElectives}><Plus size={14} />{roomLabel(p.missing)}</button>
              : <div className="dropzone">Přetáhni sem předmět</div>}
          </section>
        })}
      </div>

      <aside className="plan-side" aria-label="Podmínky a zásobník předmětů">
        <Requirements groups={board.groups} progress={p} />

        <section
          ref={poolRef}
          aria-labelledby="pool-h"
          className={`card pool-card ${over === POOL ? 'drop-over' : ''}`}
          {...dropTarget(null)}
        >
          <div className="pool-tools">
            <h2 id="pool-h" className="pool-title">Zásobník<span className="count">{board.counts.all}</span></h2>
            <label className="search">
              <Search size={14} />
              <input
                type="search"
                aria-label="Hledat v plánu i v katalogu FEL"
                placeholder="Kód nebo název, i mimo plán"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') setQuery('') }}
              />
            </label>
            {!searching && <div className="segmented" role="group" aria-label="Filtr zásobníku">
              {TABS.map(t => <button
                type="button"
                key={t.id}
                aria-pressed={tab === t.id}
                onClick={() => {
                  setTab(t.id)
                  setExpanded(false)
                }}
              >
                {t.label} <span className="mono">{board.counts[t.id]}</span>
              </button>)}
            </div>}
          </div>

          {!searching && <>
            <div>{shown.map(c => card(c, poolFlags(s, c, board.repeating), true))}</div>
            {!list.length && <p className="pool-hint">{EMPTY_POOL[tab]}</p>}
            {list.length > POOL_LIMIT && <div className="pool-more">
              <button type="button" className="link-btn" onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Zobrazit méně' : moreLabel(list.length - POOL_LIMIT)}
              </button>
            </div>}
          </>}

          {searching && <>
            <div className="pool-section"><span>V plánu</span></div>
            {local.length ? local.map(localRow) : <p className="pool-hint">Ve studiu nic takového nemám.</p>}
            <div className="pool-section">
              <span>Katalog FEL</span>
              <span className="pool-status" aria-live="polite">{loading ? 'hledám…' : ''}</span>
            </div>
            {!remoteOn && <p className="pool-hint">V katalogu hledám od 3 znaků.</p>}
            {loading && <div className="skeleton" aria-hidden="true">
              <span style={{ width: '70%' }} />
              <span style={{ width: '55%' }} />
              <span style={{ width: '62%' }} />
            </div>}
            {remoteOn && !loading && remote?.status === 'error' && <p className="pool-hint bad-text" role="alert">
              Katalog FEL se nepodařilo prohledat.{remote.error ? ` ${remote.error}` : ''}
            </p>}
            {remoteOn && !loading && remote?.status === 'ok' && (hits.length
              ? hits.map(h => <button
                type="button"
                key={h.code}
                className="result-row"
                disabled={!!adding}
                onClick={() => addFromCatalogue(h.code)}
              >
                <span className="code">{h.code}</span>
                <span className="name">{h.name}</span>
                <span className="meta add">{adding === h.code ? 'přidávám…' : <><Plus size={12} />Přidat</>}</span>
              </button>)
              : <p className="pool-hint">V katalogu FEL nic dalšího není.</p>)}
            {addError && <p className="pool-hint bad-text" role="alert">{addError}</p>}
          </>}
        </section>
      </aside>
    </div>
  </main>
}

function FlagTag({ flag }: { flag: CardFlag }) {
  return <span className={`tag ${flag.tone === 'warn' ? 'warn' : ''}`}>
    {flag.icon === 'repeat' && <RotateCcw size={12} aria-hidden="true" />}
    {flag.icon === 'alert' && <AlertTriangle size={12} aria-hidden="true" />}
    {flag.text}
  </span>
}

function Week({ load, scale }: { load: Load; scale: number }) {
  const unknown = load.unknownTeaching ? ' + ?' : ''
  const rest = load.limit !== null ? `${unknown} / ${fmt(load.limit)} h` : unknown || (load.unknownSelfStudy ? ' + samostudium' : '')
  return <div className="week">
    <div className="week-row">
      <span className="muted">Týden</span>
      <span className={load.over > 0 ? 'warn-text' : ''}><strong>{fmt(load.known)} h</strong>{rest}</span>
    </div>
    <Bar variant="thin" unit="h" max={scale} segments={weekParts(load)} />
    {weekNotes(load).map(n => <span key={n.text} className={`week-note ${n.warn ? 'warn-text' : ''}`}>{n.text}</span>)}
  </div>
}

function Requirements({ groups, progress: p }: { groups: GroupStatus[]; progress: Progress }) {
  const [all, setAll] = useState(false)
  const short = groups.filter(g => g.status === 'short')
  const met = groups.filter(g => g.status === 'met')
  const done = groups.filter(g => g.status === 'done')
  const line = completedLine(groups)
  return <section className="card" aria-labelledby="req-h">
    <div className="side-head">
      <h2 id="req-h">Podmínky po tomto plánu</h2>
      {done.length > 0 && <button type="button" className="link-btn" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Méně' : 'Všechny'}</button>}
    </div>
    <ul className="list">
      <ReqItem
        ok={!p.missing}
        unit="kr."
        label="Celkem"
        value={`${p.total} / ${p.target} kr.`}
        segments={[
          { value: p.earned, className: 'seg-done' },
          { value: p.inProgress + p.planned, className: 'seg-plan' },
          { value: p.missing, className: 'seg-missing' },
        ]}
        note={p.missing ? `chybí ${p.missing} kr.` : null}
      />
      {short.map(g => <GroupItem key={g.id} group={g} />)}
      {met.map(g => <GroupItem key={g.id} group={g} />)}
      {all
        ? done.map(g => <GroupItem key={g.id} group={g} />)
        : line && <li className="req-item">
          <div className="top"><Check size={14} color="#1D6B45" aria-hidden="true" /><span className="label">{line}</span></div>
        </li>}
    </ul>
  </section>
}

function GroupItem({ group: g }: { group: GroupStatus }) {
  const credits = g.credits > 0
  const target = credits ? g.credits : g.count
  const done = credits ? g.earned : g.passedCount
  const planned = credits ? g.planned : g.haveCount - g.passedCount
  return <ReqItem
    ok={g.status !== 'short'}
    unit={credits ? 'kr.' : 'př.'}
    label={g.name}
    value={groupValue(g)}
    segments={[
      { value: done, className: 'seg-done' },
      { value: planned, className: 'seg-plan' },
      { value: Math.max(0, target - done - planned), className: 'seg-missing' },
    ]}
    note={g.status === 'short' ? groupNote(g) : null}
  />
}

function ReqItem({ ok, label, value, segments, note, unit }: { ok: boolean; label: string; value: string; segments: Segment[]; note: string | null; unit: string }) {
  return <li className="req-item">
    <div className="top">
      {ok ? <Check size={14} color="#1D6B45" aria-hidden="true" /> : <AlertTriangle size={14} color="#B34A0A" aria-hidden="true" />}
      <span className="label">{label}</span>
      <span className={`val ${ok ? '' : 'warn-text'}`}>{value}</span>
    </div>
    <Bar variant="hair" unit={unit} segments={segments} />
    {note && <span className="note warn-text">{note}</span>}
  </li>
}
