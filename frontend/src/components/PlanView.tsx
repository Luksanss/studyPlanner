import { useCallback, useEffect, useMemo, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from 'react'
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type AutoScrollOptions, type CollisionDetection, type DragEndEvent, type DragOverEvent,
  type DragPendingEvent, type DragStartEvent, type KeyboardSensorOptions, type Modifier, type SensorProps,
  type TouchSensorOptions,
} from '@dnd-kit/core'
import { AlertTriangle, Check, GripVertical, Plus, RotateCcw, Search } from 'lucide-react'
import { activePlan, completedCodes, repeatingCodes, SEMESTERS, type Course, type StudyState } from '../lib/model'
import { CURRENT_SEMESTER, plural, progress, semesterLoad, type Load, type Progress } from '../lib/insights'
import { searchCatalogue, type CatalogueHit } from '../lib/sources'
import {
  completedLine, courseFlags, defaultPoolFilter, dropMove, filterPool, groupNote, groupStatuses, groupValue, moreLabel,
  newCatalogueHits, placementKey, planBanner, POOL_KEY, poolCounts, poolCourses, poolFlags, roomLabel, roomSemester,
  SEASON_WORDS, searchStudy, semesterCourses, stepTarget, targetWords, weekNotes, weekParts, weekScale,
  type CardFlag, type GroupStatus, type PoolFilter,
} from '../lib/plan'
import { Bar, fmt, RoleChip, Swatch, teachingHours, type Segment } from './ui'
import '../styles/plan.css'

const NEW_VARIANT = '__new-variant__'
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

// ---- Moving courses (@dnd-kit/core) ----
// Mouse: drag after 4 px, so a click still opens the course. Touch: a long press anywhere on a
// card, so ordinary scrolling keeps working; from the grip (touch-action: none) a short move is
// enough. Keyboard: Space picks a course up, the arrows choose a target in the dock, Space or
// Enter drops it, Escape cancels; Enter on a card at rest opens it.

const MOUSE = { activationConstraint: { distance: 4 } }
const TOUCH: TouchSensorOptions = { activationConstraint: { delay: 250, tolerance: 8 } }
const GRIP_TOUCH = { distance: 4 }
const KEYS = { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] }
/** A click right after a drop is the end of the drag, not a request to open the course. */
const CLICK_AFTER_DROP_MS = 350

const INSTRUCTIONS = {
  draggable: 'Mezerníkem předmět zvedneš, šipkami doleva a doprava vybereš semestr nebo zásobník a mezerníkem ho položíš. Escape přesun zruší, Enter otevře detail.',
}

/** The touch sensor, except that a touch on the grip starts after a short move instead of a long press. */
class CardTouchSensor extends TouchSensor {
  constructor(props: SensorProps<TouchSensorOptions>) {
    const target = props.event.target
    const grip = target instanceof Element && !!target.closest('.grip')
    super(grip ? { ...props, options: { ...props.options, activationConstraint: GRIP_TOUCH } } : props)
  }
}

function eventPoint(e: Event | null) {
  if (!e) return null
  if (typeof TouchEvent !== 'undefined' && e instanceof TouchEvent) {
    const t = e.touches[0] ?? e.changedTouches[0]
    return t ? { x: t.clientX, y: t.clientY } : null
  }
  return e instanceof MouseEvent ? { x: e.clientX, y: e.clientY } : null
}

/**
 * The overlay follows the pointer: held by its grip under a mouse, above the finger on touch so
 * the finger does not cover it, and never past the sides of the window. Keyboard moves place it
 * themselves (aboveDock).
 */
const followPointer: Modifier = ({ activatorEvent, draggingNodeRect: rect, transform, windowRect }) => {
  const p = eventPoint(activatorEvent)
  if (!p || !rect) return transform
  const touch = activatorEvent?.type.startsWith('touch')
  let x = p.x + transform.x - (touch ? rect.width / 2 : 14)
  const y = p.y + transform.y - (touch ? rect.height + 24 : rect.height / 2)
  if (windowRect) x = Math.max(8, Math.min(x, windowRect.width - rect.width - 8))
  return { ...transform, x: x - rect.left, y: y - rect.top }
}
const OVERLAY_MODIFIERS = [followPointer]

/**
 * The drop target under a point, found by hit testing rather than measured rectangles, so the
 * sticky side column, auto-scroll and the dock on top of the page all just work. Anywhere on
 * the dock counts as its nearest target.
 */
function dropAt(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y)
  const hit = el?.closest<HTMLElement>('[data-drop]')
  if (hit) return hit.dataset.drop ?? null
  const dock = el?.closest('.plan-dock')
  if (!dock) return null
  let best: string | null = null
  let distance = Infinity
  for (const target of dock.querySelectorAll<HTMLElement>('[data-drop]')) {
    const r = target.getBoundingClientRect()
    const d = Math.abs(x - (r.left + r.width / 2))
    if (d < distance) {
      distance = d
      best = target.dataset.drop ?? null
    }
  }
  return best
}

/** Keyboard moves: the overlay sits just above the chosen dock target. */
function aboveDock(key: string, size: { width: number; height: number }) {
  const target = document.querySelector(`[data-drop="dock:${key}"]`)
  if (!target) return undefined
  const r = target.getBoundingClientRect()
  const x = Math.max(8, Math.min(r.left + r.width / 2 - size.width / 2, window.innerWidth - size.width - 8))
  return { x, y: r.top - size.height - 12 }
}

const keyOf = (data: { current?: Record<string, unknown> } | undefined) => {
  const key = data?.current?.key
  return typeof key === 'string' ? key : null
}
const codeOf = (data: { current?: Record<string, unknown> } | undefined) => String(data?.current?.code ?? '')
const sentence = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}.`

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

  // ---- Moving courses ----

  /** The course being moved and where it sits (a semester id or POOL_KEY). */
  const [drag, setDrag] = useState<{ code: string; from: string } | null>(null)
  /** The target under the pointer (a semester id or POOL_KEY). */
  const [over, setOver] = useState<string | null>(null)
  /** The card under a long press that has not started yet. */
  const [pressing, setPressing] = useState<string | null>(null)
  /** Where the course being moved sits, for handlers that run outside render. */
  const source = useRef(POOL_KEY)
  const keyboardTarget = useRef<string | null>(null)
  const onDock = useRef(false)
  const droppedAt = useRef(0)

  const movable = (code: string) => s.courses.some(c => c.code === code) && !board.done.has(code)
  /** Highlight a target only where the drop would change something. */
  const lit = (key: string) => drag !== null && over === key && key !== drag.from

  const keyboard = useMemo<KeyboardSensorOptions>(() => ({
    keyboardCodes: KEYS,
    coordinateGetter: (event, { context }) => {
      const step = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0
      if (!step) return undefined
      const key = stepTarget(keyboardTarget.current ?? source.current, step)
      keyboardTarget.current = key
      // An arrow pressed right after Space can come before the overlay is measured: use the card's
      // size then, or a typical one, rather than dropping the key.
      return aboveDock(key, context.collisionRect ?? context.activeNode?.getBoundingClientRect() ?? { width: 240, height: 40 })
    },
  }), [])
  const sensors = useSensors(useSensor(MouseSensor, MOUSE), useSensor(CardTouchSensor, TOUCH), useSensor(KeyboardSensor, keyboard))
  /** No sideways page scroll; vertical scrolling in the outer 18 % of the window, but never over the dock. */
  const autoScroll = useMemo<AutoScrollOptions>(() => ({ threshold: { x: 0, y: 0.18 }, acceleration: 12, canScroll: () => !onDock.current }), [])

  /** Pointer: whatever is under it. Keyboard: the dock target chosen with the arrows. */
  const collide: CollisionDetection = ({ droppableContainers, pointerCoordinates: p }) => {
    const id = p ? dropAt(p.x, p.y) : keyboardTarget.current && `dock:${keyboardTarget.current}`
    onDock.current = !!id?.startsWith('dock:')
    return id && droppableContainers.some(c => c.id === id) ? [{ id }] : []
  }

  function dragPending({ id, constraint }: DragPendingEvent) {
    if ('delay' in constraint) setPressing(String(id))
  }

  function dragStart({ active, activatorEvent }: DragStartEvent) {
    const code = codeOf(active.data)
    source.current = placementKey(s, code)
    keyboardTarget.current = null
    setPressing(null)
    setOver(null)
    setDrag({ code, from: source.current })
    if (activatorEvent.type.startsWith('touch')) navigator.vibrate?.(8)
  }

  function dragOver({ over: target }: DragOverEvent) {
    setOver(keyOf(target?.data))
  }

  function dragEnd({ active, over: target }: DragEndEvent) {
    const move = dropMove(s, codeOf(active.data), keyOf(target?.data))
    finishDrag()
    if (move) onMove(move.code, move.target)
  }

  function finishDrag() {
    setDrag(null)
    setOver(null)
    setPressing(null)
    keyboardTarget.current = null
    onDock.current = false
    droppedAt.current = performance.now()
  }

  function open(code: string) {
    if (performance.now() - droppedAt.current < CLICK_AFTER_DROP_MS) return
    onCourse(code)
  }

  const nameOf = (code: string) => s.courses.find(c => c.code === code)?.name ?? code
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Předmět ${nameOf(codeOf(active.data))} je zvednutý.`,
    onDragOver: ({ over: target }) => {
      const key = keyOf(target?.data)
      if (!key) return 'Mimo cíl.'
      return key === source.current ? 'Původní místo.' : sentence(targetWords(key).over)
    },
    onDragEnd: ({ active, over: target }) => {
      const code = codeOf(active.data)
      const key = keyOf(target?.data)
      return key && dropMove(s, code, key) ? `Předmět ${nameOf(code)} jde ${targetWords(key).to}.` : `Předmět ${nameOf(code)} zůstává na místě.`
    },
    onDragCancel: ({ active }) => `Přesun zrušen, předmět ${nameOf(codeOf(active.data))} zůstává na místě.`,
  }

  const dragged = drag ? s.courses.find(c => c.code === drag.code) ?? null : null
  // Phones get "Zima 26" instead of "Zima 2026", so five targets fit in one row.
  const dock = [
    ...board.semesters.map(sem => ({ key: sem.id, label: sem.short, compact: sem.short.replace(/ 20(\d\d)$/, ' $1'), value: `${sem.credits} kr.` })),
    { key: POOL_KEY, label: 'Zásobník', compact: 'Zásobník', value: `${board.counts.all} př.` },
  ]

  // ---- Render ----

  const list = filterPool(board.pool, tab, board.repeating)
  const shown = expanded ? list : list.slice(0, POOL_LIMIT)
  const local = searching ? searchStudy(s, q) : []
  const hits = remote?.status === 'ok' && remote.query === q ? newCatalogueHits(s, remote.hits) : []

  function hoursText(c: Course) {
    return c.hoursKnown === false ? <span className="warn-text">? h</span> : `${fmt(teachingHours(c, lessonMinutes))} h`
  }

  function card(c: Course, flags: CardFlag[], pool = false) {
    const id = `card:${c.code}`
    return <DragItem
      key={c.code}
      id={id}
      code={c.code}
      enabled={movable(c.code)}
      busy={drag !== null}
      className={`course-card ${pool ? 'pool' : ''} ${pressing === id ? 'pressing' : ''}`}
      onOpen={open}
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
    </DragItem>
  }

  function localRow(c: Course) {
    const done = board.done.has(c.code)
    const placed = plan.placements[c.code]
    const where = done ? 'splněno' : placed ? SEMESTERS.find(sem => sem.id === placed)?.short : null
    const id = `find:${c.code}`
    return <DragItem
      key={c.code}
      id={id}
      code={c.code}
      enabled={movable(c.code)}
      busy={drag !== null}
      className={`result-row ${pressing === id ? 'pressing' : ''}`}
      onOpen={open}
    >
      <RoleChip role={c.role} />
      <span className="name">{c.name}</span>
      <span className="meta">{c.credits} kr. · {c.hoursKnown === false ? '? h' : `${fmt(teachingHours(c, lessonMinutes))} h`}{where ? ` · ${where}` : ''}</span>
    </DragItem>
  }

  return <main className={`page plan-page ${drag ? 'is-dragging' : ''}`}>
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

    <DndContext
      sensors={sensors}
      collisionDetection={collide}
      autoScroll={autoScroll}
      accessibility={{ announcements, screenReaderInstructions: INSTRUCTIONS }}
      onDragPending={dragPending}
      onDragAbort={() => setPressing(null)}
      onDragStart={dragStart}
      onDragOver={dragOver}
      onDragEnd={dragEnd}
      onDragCancel={finishDrag}
    >
      <div className="plan-layout">
        <div className="semesters">
          {board.semesters.map(sem => {
            const current = sem.id === CURRENT_SEMESTER
            return <DropSection
              key={sem.id}
              id={`col:${sem.id}`}
              dropKey={sem.id}
              aria-label={`${sem.index}. semestr, ${sem.name}`}
              className={`semester ${current ? 'current' : ''} ${lit(sem.id) ? 'drop-over' : ''}`}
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
                : <div className="dropzone">
                  <span className="hint-fine">Přetáhni sem předmět</span>
                  <span className="hint-touch">Podrž předmět a přetáhni ho sem</span>
                </div>}
            </DropSection>
          })}
        </div>

        <aside className="plan-side" aria-label="Podmínky a zásobník předmětů">
          <Requirements groups={board.groups} progress={p} />

          <DropSection
            id={`col:${POOL_KEY}`}
            dropKey={POOL_KEY}
            sectionRef={poolRef}
            aria-labelledby="pool-h"
            className={`card pool-card ${lit(POOL_KEY) ? 'drop-over' : ''}`}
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
          </DropSection>
        </aside>
      </div>

      {drag && <div className="plan-dock" aria-hidden="true">
        {dock.map(t => <DockTarget key={t.key} target={t.key} label={t.label} compact={t.compact} value={t.value} from={t.key === drag.from} over={lit(t.key)} />)}
      </div>}
      <DragOverlay className="plan-overlay" dropAnimation={null} modifiers={OVERLAY_MODIFIERS}>
        {dragged && <div className="drag-chip">
          <GripVertical size={14} aria-hidden="true" />
          <RoleChip role={dragged.role} />
          <span className="title">{dragged.name}</span>
          <span className="cr">{dragged.credits}<span> kr.</span></span>
        </div>}
      </DragOverlay>
    </DndContext>
  </main>
}

/**
 * A course card or search row that can be moved. It stays one role="button" with nothing
 * focusable inside: Enter (or a click or tap) opens the course; Space picks it up for a
 * keyboard move. Passed courses only open.
 */
function DragItem({ id, code, enabled, busy, className, onOpen, children }: {
  id: string
  code: string
  enabled: boolean
  /** A move is under way, so Enter belongs to it. */
  busy: boolean
  className: string
  onOpen: (code: string) => void
  children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id,
    data: { code },
    disabled: !enabled,
    attributes: { roleDescription: 'přesouvatelný předmět' },
  })
  return <div
    ref={setNodeRef}
    {...(enabled ? attributes : {})}
    {...listeners}
    role="button"
    tabIndex={0}
    className={`${className} ${isDragging ? 'dragging' : ''}`}
    onClick={() => onOpen(code)}
    onKeyDown={e => {
      listeners?.onKeyDown?.(e)
      if (busy || e.defaultPrevented || e.target !== e.currentTarget) return
      if (e.key === 'Enter' || (!enabled && e.key === ' ')) {
        e.preventDefault()
        onOpen(code)
      }
    }}
  >{children}</div>
}

/** A semester column or the pool card: a drop anywhere inside counts. */
function DropSection({ id, dropKey, sectionRef, children, ...rest }: {
  id: string
  dropKey: string
  sectionRef?: RefObject<HTMLElement | null>
  children: ReactNode
} & HTMLAttributes<HTMLElement>) {
  const { setNodeRef } = useDroppable({ id, data: { key: dropKey } })
  const ref = useCallback((el: HTMLElement | null) => {
    setNodeRef(el)
    if (sectionRef) sectionRef.current = el
  }, [setNodeRef, sectionRef])
  return <section ref={ref} data-drop={id} {...rest}>{children}</section>
}

/** One target of the dock that appears at the bottom of the window while a course is moved. */
function DockTarget({ target, label, compact, value, from, over }: {
  target: string
  label: string
  compact: string
  value: string
  from: boolean
  over: boolean
}) {
  const id = `dock:${target}`
  const { setNodeRef } = useDroppable({ id, data: { key: target } })
  return <div ref={setNodeRef} data-drop={id} className={`dock-target ${from ? 'from' : ''} ${over ? 'over' : ''}`}>
    <span className="dock-name"><span className="wide">{label}</span><span className="compact">{compact}</span></span>
    <span className="dock-value">{value}</span>
  </div>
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
