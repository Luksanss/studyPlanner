import { useEffect, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ExternalLink, Info, X } from 'lucide-react'
import type { Course, StudyState } from '../lib/model'
import { checkRequisites } from '../lib/insights'
import { completionText, courseLinks, requisiteSummary, requisiteText } from '../lib/course'
import {
  countsToward, forMe, isOpen, roomIn, SEASON_SHORT, semesterOptions, shortName, type CatalogueRow, type PlanContext,
} from '../lib/catalog'
import { kosLink, loadCourse, toCourse, anketaLink } from '../lib/sources'
import type { SourceCourse, SourcePlan } from '../lib/sourceTypes'
import Modal from './Modal'
import SemesterMenu, { StarButton } from './SemesterMenu'
import { fmt, RoleChip, Src } from './ui'

type Loaded = { status: 'loading' } | { status: 'ok'; source: SourceCourse } | { status: 'error' }

/**
 * A course from the Katalog (CatalogDetail.dc.html): where it fits and what it counts towards,
 * Vybrané and "Do semestru", then its catalogue facts. Annotation, outline and enrolment
 * conditions load from Bílá kniha when it opens. On phones it fills the screen, with a back link
 * and the two actions pinned to the bottom (MCatalogDetail.dc.html).
 */
export default function CatalogDetail({ state: s, row, ctx, plan, busy, onClose, onStar, onPick }: {
  state: StudyState
  row: CatalogueRow
  ctx: PlanContext
  plan: SourcePlan | null
  busy: boolean
  onClose: () => void
  onStar: () => void
  onPick: (semester: string) => void
}) {
  const [loaded, setLoaded] = useState<Loaded>(() => (row.kosId ? { status: 'loading' } : { status: 'error' }))

  useEffect(() => {
    if (!row.kosId) return
    let stale = false
    loadCourse(row.code).then(
      r => { if (!stale) setLoaded({ status: 'ok', source: r.data }) },
      () => { if (!stale) setLoaded({ status: 'error' }) },
    )
    return () => { stale = true }
  }, [row.code, row.kosId])

  const source = loaded.status === 'ok' ? loaded.source : null
  // The study's record when it has one; otherwise one built from Bílá kniha, for the checks and links.
  const course: Course | null = source
    ? toCourse(source, { plan: plan ?? undefined, existing: row.course ?? undefined, syncedAt: new Date().toISOString() })
    : row.course
  const me = forMe(ctx, row)
  const counts = countsToward(ctx, row)
  const open = isOpen(ctx, row)
  const starred = !!row.course?.starred
  const options = semesterOptions(ctx, row)
  const target = me.kind === 'fits' ? me.semesters[0] : undefined
  const checks = course ? checkRequisites(s, course, target) : []
  const summary = requisiteSummary(checks)
  const links = course
    ? courseLinks(course)
    : [{ label: 'KOS', href: kosLink(row.code), title: undefined }, { label: 'Anketa', href: anketaLink(row.code, row.offered), title: 'Vyžaduje přihlášení ČVUT' }]
  const completion = completionText(row.completion)

  const actions = (primary: boolean) => open && <>
    <StarButton starred={starred} name={row.name} busy={busy} onToggle={onStar} withLabel />
    <SemesterMenu options={options} starred={starred} primary={primary} disabled={busy} onPick={onPick} onStar={onStar} />
  </>

  return <Modal variant="panel" label={`Detail předmětu ${row.name}`} onClose={onClose}>
    <header className="panel-head course-head catalog-detail-head">
      <button type="button" className="link-btn back-link" onClick={onClose}><ChevronLeft size={16} aria-hidden="true" />Katalog</button>
      <div className="panel-top">
        {row.role ? <RoleChip role={row.role} /> : <span className="tag">mimo plán</span>}
        <span className="code mono">{row.code}</span>
        {row.outsideFel && <span className="tag">mimo katalog FEL</span>}
        <span className="actions close-x"><button type="button" className="icon-btn" aria-label="Zavřít" onClick={onClose}><X size={16} /></button></span>
      </div>
      <h1 className="panel-title">{row.name}</h1>
      <div className="panel-meta">
        <strong>{fmt(row.credits)} kr.</strong> · <strong>{row.hours === null ? '? h' : `${fmt(row.hours)} h`}</strong> týdně · {SEASON_SHORT[row.season]}
        {row.offered.length
          ? <span className="offered on">vypsáno {row.offered.join(', ')}</span>
          : <span className="offered">nevypsáno</span>}
      </div>
    </header>

    <div className="panel-body course-body catalog-body">
      <dl className="fit-box">
        <div>
          <dt>{me.kind === 'passed' ? 'Splněno' : me.kind === 'placed' ? 'V plánu' : me.kind === 'outside' ? 'Mimo katalog FEL' : 'Hodí se'}</dt>
          <dd>
            {me.kind === 'fits' && me.semesters.map(id => <span key={id} className="blue-text fit-line"><Check size={14} aria-hidden="true" />{shortName(id)} · zbývá {roomIn(ctx, id)} kr.</span>)}
            {me.kind === 'fits' && !me.offeredNow && <span className="warn-text">teď nevypsán</span>}
            {me.kind === 'nowhere' && <span className="warn-text">nikam · {me.reason}</span>}
            {me.kind === 'passed' && <span className="ok-text">{me.detail}</span>}
            {me.kind === 'placed' && <span>{me.semester}</span>}
            {me.kind === 'outside' && <span className={me.detail ? 'warn-text' : ''}>{me.detail || 'údaje podle KOSu'}</span>}
            {(me.kind === 'fits' || me.kind === 'nowhere') && me.repeat && <span className="warn-text">k opakování</span>}
          </dd>
        </div>
        <div>
          <dt>Započítá se</dt>
          <dd><strong>{counts.text}</strong></dd>
        </div>
      </dl>

      {open && <div className="catalog-actions wide-only">{actions(true)}</div>}

      <div className="prop top">
        <span className="label">Podmínky zápisu</span>
        <div className="value">
          {loaded.status === 'loading' && !row.course
            ? <span className="faint">načítám…</span>
            : summary.kind === 'none'
              ? <span className="faint">—</span>
              : <details className="req-details">
                  <summary>
                    <span className={`req-status ${summary.kind}`}>
                      {summary.kind === 'ok' && <Check size={14} aria-hidden="true" />}
                      {summary.kind === 'broken' && <AlertTriangle size={14} aria-hidden="true" />}
                      {summary.kind === 'unknown' && <Info size={14} aria-hidden="true" />}
                      {summary.label}
                    </span>
                    <ChevronDown size={14} className="chev" aria-hidden="true" />
                  </summary>
                  {summary.kind === 'unknown' && <p className="req-line">Podmínky jsou jen v textu, zkontroluj je v Bílé knize.</p>}
                  {checks.map((check, i) => <p key={i} className={`req-line ${check.ok ? '' : 'missing'}`} title={check.requisite.text}>{requisiteText(check)}</p>)}
                </details>}
        </div>
      </div>
      <div className="prop">
        <span className="label">Zakončení a rozsah</span>
        <div className="value">
          {completion || row.range
            ? <span className="num">{completion}{completion && row.range ? ' · ' : ''}{row.range && <span className="range">{row.range}</span>}</span>
            : <span className="faint">—</span>}
          {!row.outsideFel && <Src>KOS</Src>}
        </div>
      </div>
      {row.department && <div className="prop"><span className="label">Katedra</span><div className="value">{row.department}</div></div>}
      {row.language && <div className="prop"><span className="label">Jazyk</span><div className="value">{row.language}</div></div>}

      <TextSection title="Anotace" loaded={loaded} text={source?.annotation} />
      <TextSection title="Osnova" loaded={loaded} text={source?.outline} />

      {links.length > 0 && <nav className="link-row course-links" aria-label="Odkazy předmětu">
        {links.map(l => <a key={l.label} className="btn" href={l.href} target="_blank" rel="noreferrer" title={l.title}>
          {l.label}<ExternalLink size={13} color="#5E6166" aria-hidden="true" />
        </a>)}
      </nav>}
    </div>

    {open && <div className="catalog-actions phone-only">{actions(true)}</div>}
  </Modal>
}

function TextSection({ title, loaded, text }: { title: string; loaded: Loaded; text?: string }) {
  return <details className="text-section">
    <summary><span>{title}</span><ChevronDown size={14} className="chev" aria-hidden="true" /></summary>
    {loaded.status === 'loading' && <p className="muted">Načítám z Bílé knihy…</p>}
    {loaded.status === 'error' && <p className="muted">Bílá kniha ho teď nenabízí.</p>}
    {loaded.status === 'ok' && (text ? <p className="text-body">{text}</p> : <p className="muted">Bílá kniha ho neuvádí.</p>)}
  </details>
}
