import { useEffect, useId, useRef, useState, type FormEvent, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, Check, ChevronDown, ExternalLink, MoreHorizontal, X } from 'lucide-react'
import { activePlan, cleanCode, isPassed, semesterLabel, type Course, type StudyState } from '../lib/model'
import { checkRequisites, seasonMismatch } from '../lib/insights'
import { kosLink, lookupCourse } from '../lib/sources'
import {
  applyHours, applyManual, attemptState, attemptTooltip, blankCourse, CODE_PATTERN, COMPLETION_OPTIONS,
  completionText, courseDeadlines, courseHistory, courseLinks, courseMeta, formatHours, groupOptions, historyLine, historyTitle,
  hoursByHand, hoursDraft, hoursProblem, hoursUserOwned, isOffCatalogue, lastOfferedText, manualDraft, manualProblem, manualRange,
  offlineCourse, parseSelfStudy, placementOptions, recommendedText, requisiteSummary, requisiteText, SEASON_OPTIONS,
  selfStudyInput, whereIs, type HoursDraft, type ManualDraft,
} from '../lib/course'
import type { Feeds } from './useFeeds'
import Modal from './Modal'
import { RoleChip, ROLE_NAMES, shortDay, Src, teachingHours } from './ui'
import '../styles/course.css'

/** The course detail side panel (Course.dc.html), or the add-course flow when `code` is null. */
export default function CoursePanel({ state, code, feeds, onClose, onSave, onMove, onRemove }: {
  state: StudyState
  code: string | null
  feeds: Feeds
  onClose: () => void
  onSave: (course: Course) => boolean
  onMove: (code: string, semester: string | null) => void
  onRemove: (code: string) => void
}): JSX.Element {
  // Add mode can hand over to the detail of a course that already exists.
  const [opened, setOpened] = useState<string | null>(null)
  const current = code ?? opened
  const course = current === null ? undefined : state.courses.find(c => c.code === current)
  const label = current === null ? 'Přidat předmět' : `Detail předmětu ${course?.name ?? current}`

  return <Modal variant="panel" label={label} onClose={onClose}>
    {current === null
      ? <AddCourse state={state} onClose={onClose} onSave={onSave} onOpen={setOpened} />
      : course
        ? <CourseDetail key={course.code} state={state} course={course} feeds={feeds} onClose={onClose} onSave={onSave} onMove={onMove} onRemove={onRemove} />
        : <Missing code={current} onClose={onClose} />}
  </Modal>
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return <button type="button" className="icon-btn" aria-label="Zavřít" onClick={onClose}><X size={16} /></button>
}

function Missing({ code, onClose }: { code: string; onClose: () => void }) {
  return <header className="panel-head course-head">
    <div className="panel-top">
      <span className="code mono">{code}</span>
      <span className="actions"><CloseButton onClose={onClose} /></span>
    </div>
    <h1 className="panel-title">Předmět nenajdu</h1>
    <p className="panel-meta">V datech už není. Možná jsi ho mezitím odebral v jiném okně.</p>
  </header>
}

// ---- Detail ----------------------------------------------------------------------------

function CourseDetail({ state: s, course: c, feeds, onClose, onSave, onMove, onRemove }: {
  state: StudyState
  course: Course
  feeds: Feeds
  onClose: () => void
  onSave: (course: Course) => boolean
  onMove: (code: string, semester: string | null) => void
  onRemove: (code: string) => void
}) {
  const history = courseHistory(s, c.code)
  const off = isOffCatalogue(s, c)
  const attempt = attemptState(history)
  const meta = courseMeta(c, s.settings.lessonMinutes)
  const passed = history.some(isPassed)
  // A course outside the catalogue with no hours yet opens straight in the form (States board).
  const [editing, setEditing] = useState(off && c.hoursKnown === false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const menuItems: MenuItem[] = [
    ...(off ? [{ label: 'Upravit údaje ručně', run: () => setEditing(true) }] : []),
    ...(history.length ? [] : [{ label: 'Odebrat předmět', danger: true, run: () => setConfirmRemove(true) }]),
    { label: 'Otevřít v KOSu', run: () => window.open(kosLink(c.code), '_blank', 'noopener,noreferrer') },
  ]

  return <>
    <header className="panel-head course-head">
      <div className="panel-top">
        <RoleChip role={c.role} />
        <span className="code mono">{c.code}</span>
        {off && <span className="tag">mimo katalog FEL</span>}
        {passed && <span className="tag ok">splněno</span>}
        {attempt && <span className={`tag attempt ${c.role === 'V' ? '' : attempt === 'none' ? 'bad' : 'warn'}`} title={attemptTooltip(c.role, attempt)}>
          <AlertTriangle size={12} aria-hidden="true" />{attempt === 'last' ? 'poslední pokus' : 'bez dalšího zápisu'}
        </span>}
        <span className="actions">
          <ActionsMenu items={menuItems} />
          <CloseButton onClose={onClose} />
        </span>
      </div>
      <h1 className="panel-title">{c.name}</h1>
      {editing
        ? <p className="panel-meta">V katalogu FEL ho nemám. Vyplň údaje podle KOSu.</p>
        : <div className="panel-meta"><strong>{meta.credits}</strong> · <strong>{meta.hours}</strong>{meta.rest}</div>}
    </header>

    {confirmRemove && <div className="confirm-strip" role="alert">
      <p>
        Odebrat {c.name} z plánu i zásobníku?
        {c.syncedAt && c.role !== 'V' && ' Je v plánu BIO 2018, takže ho denní aktualizace katalogu vrátí do zásobníku.'}
      </p>
      <div>
        <button type="button" className="btn danger" onClick={() => { onRemove(c.code); onClose() }}>Odebrat</button>
        <button type="button" className="btn" onClick={() => setConfirmRemove(false)}>Nechat</button>
      </div>
    </div>}

    {editing
      ? <ManualForm
          course={c}
          submitLabel="Uložit údaje"
          onCancel={() => setEditing(false)}
          onSubmit={next => {
            const ok = onSave(next)
            if (ok) setEditing(false)
            return ok
          }}
        />
      : <div className="panel-body course-body">
          <PlacementRow state={s} course={c} passed={passed} onMove={onMove} />
          <SelfStudyRow course={c} onSave={onSave} />
          <CatalogueRows state={s} course={c} off={off} onEdit={() => setEditing(true)} onSave={onSave} />
          {history.length > 0 && <div className="history-rows" role="group" aria-label={historyTitle(history)}>
            {history.map((e, i) => {
              const line = historyLine(e)
              const pending = line.result === 'probíhá' || line.result === 'zapsáno'
              return <div className="prop history-prop" key={e.id}>
                <span className="label">{i === 0 ? historyTitle(history) : ''}</span>
                <div className="value">
                  {pending
                    ? <><span>{line.semester}</span><span className={`history-pending ${line.result === 'probíhá' ? 'live' : ''}`}>{line.result}</span></>
                    : <span>{line.semester} · <strong className={`history-result ${line.tone === 'ok' ? 'ok-text' : line.tone === 'bad' ? 'bad-text' : 'muted'}`}>{line.result}</strong></span>}
                </div>
              </div>
            })}
          </div>}
          <NoteRow course={c} onSave={onSave} />
          <Deadlines feeds={feeds} code={c.code} />
          <LinkRow course={c} />
        </div>}
  </>
}

interface MenuItem {
  label: string
  danger?: boolean
  run: () => void
}

/** The "•••" menu. Escape and a click outside close it without closing the panel. */
function ActionsMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    menu.current?.querySelector('button')?.focus()
    const outside = (e: MouseEvent) => {
      const target = e.target as Node
      if (!menu.current?.contains(target) && !toggle.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])

  function keys(e: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...(menu.current?.querySelectorAll('button') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      toggle.current?.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
      buttons[next]?.focus()
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  return <>
    <button
      ref={toggle}
      type="button"
      className="icon-btn"
      aria-label="Další akce"
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    ><MoreHorizontal size={18} /></button>
    {open && <div ref={menu} className="menu" role="menu" onKeyDown={keys}>
      {items.map(item => <button
        key={item.label}
        type="button"
        role="menuitem"
        className={item.danger ? 'danger' : ''}
        onClick={() => { setOpen(false); item.run() }}
      >{item.label}</button>)}
    </div>}
  </>
}

function PlacementRow({ state: s, course: c, passed, onMove }: {
  state: StudyState
  course: Course
  passed: boolean
  onMove: (code: string, semester: string | null) => void
}) {
  const id = useId()
  const placement = activePlan(s).placements[c.code] ?? null
  const done = s.enrollments.filter(e => e.code === c.code && isPassed(e)).sort((a, b) => a.semester.localeCompare(b.semester))[0]
  const mismatch = !passed && !!placement && seasonMismatch(c, placement)
  return <div className={`prop ${done || mismatch ? 'top with-note' : ''}`}>
    <label className="label" htmlFor={id}>Zařazení</label>
    <div className="value">
      <select id={id} className="select" value={placement ?? ''} disabled={passed} onChange={e => onMove(c.code, e.target.value || null)}>
        {placementOptions().map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {done && <span className="prop-note">Splněno {semesterLabel(done.semester).toLowerCase()}, do plánu už nepatří.</span>}
      {mismatch && <span className="prop-note warn-text">
        Podle katalogu se vyučuje {c.season === 'winter' ? 'jen v zimě' : 'jen v létě'}. Ověř vypsání v KOSu.
      </span>}
    </div>
  </div>
}

/** Self-study in ordinary hours a week. Empty means unknown; saved on blur or Enter. */
function SelfStudyRow({ course, onSave }: { course: Course; onSave: (course: Course) => boolean }) {
  const id = useId()
  const [draft, setDraft] = useState(selfStudyInput(course.selfStudy))
  const [seen, setSeen] = useState(course.selfStudy)
  const [problem, setProblem] = useState('')
  if (seen !== course.selfStudy) {
    setSeen(course.selfStudy)
    setDraft(selfStudyInput(course.selfStudy))
  }

  function commit() {
    const value = parseSelfStudy(draft)
    if (value === undefined) {
      setProblem('Zadej 0 až 168 h, nebo nech prázdné, když nevíš.')
      return
    }
    setProblem('')
    if (value === course.selfStudy) {
      setDraft(selfStudyInput(value))
      return
    }
    if (!onSave({ ...course, selfStudy: value })) {
      setProblem('Odhad se nepodařilo uložit.')
      setDraft(selfStudyInput(course.selfStudy))
    }
  }

  return <div className="prop">
    <label className="label" htmlFor={id}>Samostudium</label>
    <div className="value">
      <span className={`inline-input ${problem ? 'invalid' : ''}`}>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="nevím"
          value={draft}
          aria-invalid={!!problem}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit() } }}
        />
        <span>h / týden</span>
      </span>
      {problem && <span className="prop-note error" role="alert">{problem}</span>}
    </div>
  </div>
}

/**
 * Catalogue-owned rows, read-only with the KOS mark. Shared by the detail and the add preview.
 * The one exception: when KOS gives no weekly hours ("4s"), the detail lets you enter them.
 */
function CatalogueRows({ state, course, off, onEdit, onSave }: {
  state: StudyState
  course: Course
  off: boolean
  onEdit?: () => void
  onSave?: (course: Course) => boolean
}) {
  const mark = off ? null : <Src>KOS</Src>
  const completion = completionText(course.completion)
  const range = off ? manualRange(course) : course.range ?? ''
  const incomplete = off && (course.hoursKnown === false || !completion)
  const userHours = !off && !!onSave && hoursUserOwned(course)
  const checks = checkRequisites(state, course)
  const summary = requisiteSummary(checks)
  return <>
    <div className="prop">
      <span className="label">Zakončení a rozsah</span>
      <div className="value">
        {completion || range
          ? <span className="num">{completion}{completion && range ? ' · ' : ''}{range && <span className="range">{range}</span>}</span>
          : !incomplete && <span className="faint">—</span>}
        {incomplete && onEdit && <button type="button" className="link-btn" onClick={onEdit}>Doplnit</button>}
        {mark}
      </div>
    </div>
    {userHours && onSave && <div className="prop top wrap">
      <span className="label with-btn">Výuka</span>
      <HoursLine course={course} lessonMinutes={state.settings.lessonMinutes} onSave={onSave} />
    </div>}
    {recommendedText(course) && <div className="prop">
      <span className="label">Doporučený sem.</span>
      <div className="value"><span>{recommendedText(course)}</span>{mark}</div>
    </div>}
    {lastOfferedText(course) && <div className="prop">
      <span className="label">Naposledy vypsán</span>
      <div className="value"><span>{lastOfferedText(course)}</span>{mark}</div>
    </div>}
    <div className="prop top">
      <span className="label">Podmínky zápisu</span>
      <div className="value">
        {summary.kind === 'none'
          ? <span className="faint">—</span>
          : <details className="req-details">
              <summary>
                <span className={`req-status ${summary.kind}`}>
                  {summary.kind === 'ok' && <Check size={14} aria-hidden="true" />}
                  {summary.kind === 'broken' && <AlertTriangle size={14} aria-hidden="true" />}
                  {summary.label}
                </span>
                <ChevronDown size={14} className="chev" aria-hidden="true" />
              </summary>
              {checks.map((check, i) => <p key={i} className={`req-line ${check.ok ? '' : 'missing'}`} title={check.requisite.text}>{requisiteText(check)}</p>)}
            </details>}
      </div>
    </div>
  </>
}

const EMPTY_HOURS: HoursDraft = { lectures: '', practices: '', labs: '' }

/**
 * Teaching hours for a catalogue course whose KOS extent has none: "Doplnit hodiny", or the
 * hours entered by hand (no KOS mark) with "Upravit". Opens a small inline editor.
 */
function HoursLine({ course, lessonMinutes, onSave }: { course: Course; lessonMinutes: number; onSave: (course: Course) => boolean }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<HoursDraft>(EMPTY_HOURS)
  const [problem, setProblem] = useState('')
  const link = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  // Only hours the user typed are shown as theirs; a legacy 0 h from a V1 import is "unknown".
  const byHand = hoursByHand(course)

  useEffect(() => {
    if (open || !refocus.current) return
    refocus.current = false
    link.current?.focus()
  }, [open])

  function close() {
    refocus.current = true
    setOpen(false)
  }

  if (!open) {
    return <div className="value">
      {byHand
        ? <><span className="strong-500">{formatHours(teachingHours(course, lessonMinutes))} h týdně</span><span className="hours-by-hand">ručně</span></>
        : <span className="muted">KOS uvádí <span className="range">{course.range || '—'}</span></span>}
      <button ref={link} type="button" className="btn" onClick={() => {
        setDraft(byHand ? hoursDraft(course) : EMPTY_HOURS)
        setProblem('')
        setOpen(true)
      }}>{byHand ? 'Upravit' : 'Doplnit hodiny'}</button>
    </div>
  }

  function save() {
    const p = hoursProblem(draft)
    if (p) {
      setProblem(p)
      return
    }
    if (onSave(applyHours(course, draft))) close()
    else setProblem('Hodiny se nepodařilo uložit.')
  }

  const fields = [['lectures', 'Přednášky'], ['practices', 'Cvičení'], ['labs', 'Laboratoře']] as const
  return <div
    className="hours-edit"
    role="group"
    aria-label="Hodiny výuky týdně"
    onKeyDown={e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
        e.preventDefault()
        save()
      }
    }}
  >
    <div className="form-grid three">
      {fields.map(([key, label], i) => <div className="field" key={key}>
        <label htmlFor={`${id}-${key}`}>{label}</label>
        <input
          id={`${id}-${key}`}
          className="input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          autoFocus={i === 0}
          value={draft[key]}
          onChange={e => {
            setDraft(d => ({ ...d, [key]: e.target.value }))
            setProblem('')
          }}
        />
      </div>)}
    </div>
    <p className="hint">KOS rozsah v hodinách týdně neuvádí. Zadej je podle rozvrhu, např. 2P+2C jsou 2 a 2. Když necháš všechna pole prázdná, beru je zase jako neznámé.</p>
    {problem && <p className="error" role="alert">{problem}</p>}
    <div className="hours-actions">
      <button type="button" className="btn" onClick={close}>Zrušit</button>
      <button type="button" className="btn primary" onClick={save}>Uložit</button>
    </div>
  </div>
}

/**
 * The user's own note: "Přidat" / "Upravit" opens a textarea. It saves with "Hotovo" or when focus
 * leaves the editor; Escape drops the edit. Closing returns focus to the link, except when focus moved elsewhere.
 */
function NoteRow({ course, onSave }: { course: Course; onSave: (course: Course) => boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState('')
  const link = useRef<HTMLButtonElement>(null)
  const done = useRef<HTMLButtonElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const closing = useRef(false)
  const refocus = useRef(false)

  useEffect(() => {
    if (editing || !refocus.current) return
    refocus.current = false
    link.current?.focus()
  }, [editing])

  function open() {
    closing.current = false
    setDraft(course.note ?? '')
    setProblem('')
    setEditing(true)
  }

  function close(returnFocus: boolean) {
    closing.current = true
    refocus.current = returnFocus
    setProblem('')
    setEditing(false)
  }

  /** Saves a changed note and closes; on failure the editor stays open with the error. */
  function commit(returnFocus: boolean) {
    if (closing.current) return
    const note = draft.trim()
    if (note !== (course.note ?? '').trim() && !onSave({ ...course, note: note || undefined })) {
      setProblem('Poznámku se nepodařilo uložit.')
      return
    }
    close(returnFocus)
  }

  return <div className="prop note-prop">
    <span className="label">Poznámka</span>
    <div className="value">
      {!editing && <button ref={link} type="button" className="link-btn" onClick={open}>{course.note ? 'Upravit' : 'Přidat'}</button>}
    </div>
    {!editing && course.note && <p className="note-text">{course.note}</p>}
    {editing && <div className="note-edit">
      <textarea
        ref={area}
        className="note-box"
        rows={3}
        maxLength={2000}
        aria-label="Poznámka k předmětu"
        placeholder="Co si pohlídat…"
        autoFocus
        value={draft}
        onFocus={e => {
          const end = e.currentTarget.value.length
          e.currentTarget.setSelectionRange(end, end)
        }}
        onChange={e => setDraft(e.target.value)}
        onBlur={e => {
          // Tabbing to "Hotovo" must not close the editor under it; Hotovo saves itself.
          if (e.relatedTarget !== done.current) commit(false)
        }}
        onKeyDown={e => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            close(true)
          }
        }}
      />
      {problem && <span className="error" role="alert">{problem}</span>}
      <button
        ref={done}
        type="button"
        className="btn"
        // Keep focus in the textarea on a mouse click, so blur does not save first.
        onMouseDown={e => e.preventDefault()}
        onClick={() => commit(true)}
        onBlur={e => { if (e.relatedTarget !== area.current) commit(false) }}
      >Hotovo</button>
    </div>}
  </div>
}

function Deadlines({ feeds, code }: { feeds: Feeds; code: string }) {
  const state = feeds.deadlines
  const events = state?.status === 'ok' ? courseDeadlines(state.events, code) : []
  if (!events.length) return null
  return <section className="panel-section" aria-labelledby="course-deadlines">
    <div className="panel-section-head"><h2 id="course-deadlines">Nejbližší termíny</h2><Src>Moodle</Src></div>
    <ul className="deadline-list">
      {events.map(e => <li key={e.uid}>
        <span className="feed-when">{shortDay(e.start)}</span>
        <span className="deadline-title">{e.summary}</span>
      </li>)}
    </ul>
  </section>
}

function LinkRow({ course }: { course: Course }) {
  const links = courseLinks(course)
  if (!links.length) return null
  return <nav className="link-row course-links" aria-label="Odkazy předmětu">
    {links.map(l => <a key={l.label} className="btn" href={l.href} target="_blank" rel="noreferrer" title={l.title}>
      {l.label}<ExternalLink size={13} color="#5E6166" aria-hidden="true" />
    </a>)}
  </nav>
}

// ---- Manual form (outside the FEL catalogue) -------------------------------------------

/** Credits, completion, season, group and teaching hours, as on the States board. */
function ManualForm({ course, withName = false, before, submitLabel, onSubmit, onCancel }: {
  course: Course
  withName?: boolean
  before?: ReactNode
  submitLabel: string
  onSubmit: (course: Course) => boolean
  onCancel?: () => void
}) {
  const id = useId()
  const [d, setD] = useState<ManualDraft>(() => manualDraft(course))
  const [problem, setProblem] = useState('')
  const set = <K extends keyof ManualDraft>(key: K, value: ManualDraft[K]) => {
    setD(x => ({ ...x, [key]: value }))
    setProblem('')
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const p = manualProblem(d)
    if (p) {
      setProblem(p)
      return
    }
    setProblem(onSubmit(applyManual(course, d)) ? '' : 'Předmět se nepodařilo uložit.')
  }

  const hours = [['lectures', 'Přednášky'], ['practices', 'Cvičení'], ['labs', 'Laboratoře']] as const

  return <form className="course-form" onSubmit={submit} noValidate>
    <div className="panel-body course-body">
      {before}
      <div className="off-catalogue">
        {withName && <div className="field">
          <label htmlFor={`${id}-name`}>Název předmětu</label>
          <input id={`${id}-name`} className="input" maxLength={200} value={d.name} onChange={e => set('name', e.target.value)} />
        </div>}
        <div className="form-grid">
          <div className="field">
            <label htmlFor={`${id}-credits`}>Kredity</label>
            <input id={`${id}-credits`} className="input" type="number" min={0} max={999} step={1} value={d.credits} onChange={e => set('credits', e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-completion`}>Zakončení</label>
            <select id={`${id}-completion`} className="select" value={d.completion} onChange={e => set('completion', e.target.value)}>
              {COMPLETION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-season`}>Období</label>
            <select id={`${id}-season`} className="select" value={d.season} onChange={e => set('season', e.target.value as ManualDraft['season'])}>
              {SEASON_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-group`}>Skupina</label>
            <select id={`${id}-group`} className="select" value={d.group} onChange={e => set('group', e.target.value as ManualDraft['group'])}>
              {groupOptions(course.group).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        </div>
        <div className="form-grid three">
          {hours.map(([key, label]) => <div className="field" key={key}>
            <label htmlFor={`${id}-${key}`}>{label}</label>
            <input id={`${id}-${key}`} className="input" type="text" inputMode="decimal" autoComplete="off" placeholder="0" value={d[key]} onChange={e => set(key, e.target.value)} />
          </div>)}
        </div>
        <p className="hint">Hodiny výuky týdně podle rozsahu v KOSu, např. 2P+2C jsou 2 a 2. Když je necháš prázdné, beru rozsah jako neznámý.</p>
        {problem && <p className="error" role="alert">{problem}</p>}
      </div>
    </div>
    <div className="panel-foot">
      {onCancel && <button type="button" className="btn" onClick={onCancel}>Zrušit</button>}
      <button type="submit" className="btn primary">{submitLabel}</button>
    </div>
  </form>
}

// ---- Add mode --------------------------------------------------------------------------

type Phase =
  | { kind: 'idle' }
  | { kind: 'invalid' }
  | { kind: 'loading'; code: string }
  | { kind: 'exists'; code: string }
  | { kind: 'found'; course: Course; note: string; offline: boolean }
  | { kind: 'manual'; code: string; reason: string }

function AddCourse({ state: s, onClose, onSave, onOpen }: {
  state: StudyState
  onClose: () => void
  onSave: (course: Course) => boolean
  onOpen: (code: string) => void
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const [query, setQuery] = useState('')
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [error, setError] = useState('')

  // The dialog focuses its first control when it opens; the code field is what you want here.
  useEffect(() => {
    const timer = window.setTimeout(() => input.current?.focus())
    return () => window.clearTimeout(timer)
  }, [])

  async function find() {
    const code = cleanCode(query)
    if (!code || phase.kind === 'loading') return
    setError('')
    if (!CODE_PATTERN.test(code)) {
      setPhase({ kind: 'invalid' })
      return
    }
    if (s.courses.some(c => c.code === code)) {
      setPhase({ kind: 'exists', code })
      return
    }
    const ticket = ++request.current
    setPhase({ kind: 'loading', code })
    try {
      const { course, inPlan } = await lookupCourse(code)
      if (ticket !== request.current) return
      setPhase({
        kind: 'found',
        course,
        offline: false,
        note: inPlan
          ? `Načteno z Bílé knihy. V plánu BIO 2018 je jako ${ROLE_NAMES[course.role].toLowerCase()}.`
          : 'Načteno z Bílé knihy. V plánu BIO 2018 není, počítám ho jako volitelný.',
      })
    } catch (e) {
      if (ticket !== request.current) return
      const reason = e instanceof Error ? e.message : 'Bílá kniha není dostupná.'
      const offline = offlineCourse(code)
      setPhase(offline
        ? { kind: 'found', course: offline, offline: true, note: `${reason} Beru uložená data plánu BIO 2018, můžou být starší.` }
        : { kind: 'manual', code, reason })
    }
  }

  function add(course: Course) {
    if (s.courses.some(c => c.code === course.code)) {
      setPhase({ kind: 'exists', code: course.code })
      return false
    }
    if (!onSave(course)) {
      setError('Předmět se nepodařilo uložit.')
      return false
    }
    onClose()
    return true
  }

  const lookup = <div className="lookup">
    <div className="field">
      <label htmlFor={`${id}-code`}>Kód nebo odkaz z KOSu</label>
      <div className="lookup-row">
        <input
          ref={input}
          id={`${id}-code`}
          className={`input mono ${phase.kind === 'invalid' ? 'invalid' : ''}`}
          placeholder="např. B0B36DBS"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void find() } }}
        />
        <button type="button" className="btn lg" disabled={phase.kind === 'loading' || !query.trim()} onClick={() => void find()}>
          {phase.kind === 'loading' ? 'Hledám…' : 'Načíst'}
        </button>
      </div>
    </div>
    {phase.kind === 'idle' && <p className="hint">Najdu ho v Bílé knize ČVUT, veřejném katalogu z KOSu. I předměty mimo plán BIO.</p>}
    {phase.kind === 'loading' && <p className="hint" role="status">Hledám {phase.code} v Bílé knize…</p>}
    {phase.kind === 'invalid' && <p className="error" role="alert">Tohle nevypadá jako kód předmětu. Zkus třeba B0B36DBS nebo odkaz z KOSu.</p>}
    {phase.kind === 'exists' && <div className="lookup-exists" role="status">
      <span>{phase.code} už máš. {whereIs(s, phase.code, activePlan(s).placements[phase.code])}</span>
      <button type="button" className="btn" onClick={() => onOpen(phase.code)}>Otevřít</button>
    </div>}
    {phase.kind === 'found' && <p className="hint" role="status">{phase.note}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>

  const head = <header className="panel-head course-head">
    <div className="panel-top">
      <span className="panel-kicker">Nový předmět</span>
      <span className="actions"><CloseButton onClose={onClose} /></span>
    </div>
    <h1 className="panel-title">Přidat předmět</h1>
  </header>

  if (phase.kind === 'manual') {
    const code = phase.code
    return <>
      {head}
      <ManualForm
        key={code}
        course={blankCourse(code)}
        withName
        submitLabel="Přidat do zásobníku"
        onSubmit={add}
        before={<>
          {lookup}
          <div className="course-preview">
            <div className="panel-top">
              <span className="code mono">{code}</span>
              <span className="tag">mimo katalog FEL</span>
            </div>
            <p className="hint">{phase.reason} Vyplň údaje podle KOSu.</p>
          </div>
        </>}
      />
    </>
  }

  const found = phase.kind === 'found' ? phase : null
  const meta = found ? courseMeta(found.course, s.settings.lessonMinutes) : null
  return <>
    {head}
    <div className="panel-body course-body">
      {lookup}
      {found && meta && <section className="course-preview" aria-label="Náhled předmětu">
        <div className="panel-top">
          <RoleChip role={found.course.role} />
          <span className="code mono">{found.course.code}</span>
          {found.offline && <span className="tag">uložená data</span>}
        </div>
        <h2 className="preview-title">{found.course.name}</h2>
        <div className="panel-meta"><strong>{meta.credits}</strong> · <strong>{meta.hours}</strong>{meta.rest}</div>
        <div className="preview-rows">
          <CatalogueRows state={s} course={found.course} off={false} />
        </div>
        <LinkRow course={found.course} />
      </section>}
    </div>
    {found && <div className="panel-foot">
      <button type="button" className="btn primary" onClick={() => add(found.course)}>Přidat do zásobníku</button>
    </div>}
  </>
}
