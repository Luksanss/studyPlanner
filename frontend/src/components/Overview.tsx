import { useState } from 'react'
import { AlertTriangle, ArrowRight, Check, ChevronDown, ChevronRight, ChevronUp, Info } from 'lucide-react'
import { completedCodes, earnedCredits, groupProgress, plannedCourses, PLAN_URL, type StudyState } from '../lib/model'
import { CURRENT_SEMESTER, issues, plural, progress, semesterLoad, timeline, zPrep, type Issue, type IssueAction, type TimelineSemester } from '../lib/insights'
import { timetableSummary, upcomingDeadlines } from '../lib/feeds'
import type { Feeds, FeedState } from './useFeeds'
import { Bar, clock, fmt, fmt2, RoleChip, shortDay, Src, Swatch, teachingHours, usePhone } from './ui'
import '../styles/overview.css'


export default function Overview({ state: s, feeds, onAction, onCourse, onOpenPlan, onSettings }: {
  state: StudyState
  feeds: Feeds
  onAction: (action: IssueAction) => void
  onCourse: (code: string) => void
  onOpenPlan: () => void
  onSettings: () => void
}) {
  const phone = usePhone()
  const earned = earnedCredits(s)
  const p = progress(s)
  const list = issues(s)
  const risks = list.filter(i => i.kind === 'risk')
  const data = list.filter(i => i.kind === 'data')
  const current = plannedCourses(s, CURRENT_SEMESTER)
  const semesters = timeline(s)
  const currentName = semesters.find(t => t.kind === 'current')?.name ?? ''

  return <main className="page overview">
    <section className="section overview-summary">
      <div className="summary-top">
        <div>
          <span className="summary-programme">Lékařská elektronika a bioinformatika · Bc.{phone ? '' : ' · cíl léto 2028'}</span>
          <h1 className="summary-credits">{earned}<span>/ {s.settings.targetCredits} kreditů</span></h1>
        </div>
        {!phone && <dl className="stats">
          <div><dt>Vážený průměr</dt><dd>{fmt2(s.official.weightedAverage)}</dd></div>
          <div><dt>Průměr</dt><dd>{fmt2(s.official.average)}</dd></div>
          <div><dt>Splněné předměty</dt><dd>{completedCodes(s).size}</dd></div>
          <div><dt>Zbývá</dt><dd>{Math.max(0, s.settings.targetCredits - earned)} kr.</dd></div>
        </dl>}
      </div>
      <Bar unit="kr." segments={[
        { value: p.earned, className: 'seg-done' },
        { value: p.inProgress, className: 'seg-now' },
        { value: p.planned, className: 'seg-plan' },
        { value: p.missing, className: 'seg-missing' },
      ]} />
      {phone
        // Phone: bare numbers next to the swatches; the labels stay for screen readers.
        ? <div className="legend bare">
          <span><Swatch className="seg-done" /><span className="sr-only">Splněno </span>{p.earned}</span>
          <span><Swatch className="seg-now" /><span className="sr-only">Probíhá </span>{p.inProgress}</span>
          <span><Swatch className="seg-plan" /><span className="sr-only">V plánu </span>{p.planned}</span>
          {p.missing > 0 && <span className="warn-text"><Swatch className="seg-missing" />chybí {p.missing}</span>}
          {s.official.weightedAverage !== null && <span className="legend-average" title="Vážený průměr">průměr {fmt2(s.official.weightedAverage)}</span>}
        </div>
        : <div className="legend">
          <span><Swatch className="seg-done" />Splněno <strong>{p.earned}</strong></span>
          <span><Swatch className="seg-now" />Probíhá <strong>{p.inProgress}</strong></span>
          <span><Swatch className="seg-plan" />V plánu <strong>{p.planned}</strong></span>
          {p.missing > 0 && <span><Swatch className="seg-missing" />Chybí <strong className="warn-text">{p.missing}</strong></span>}
        </div>}
    </section>

    <section className="section">
      <h2 className="h2">Co řešit{!phone && <span className="count">{list.length}</span>}</h2>
      {!list.length
        ? <div className="issues"><div className="empty-ok"><Check size={16} />Plán pokrývá všechny podmínky a nic nechybí.</div></div>
        : phone
          ? <IssueRows risks={risks} data={data} onAction={onAction} />
          : <div className="issues">
            {!!risks.length && <IssueGroup title="Ohrožuje dokončení" kind="risk" items={risks} onAction={onAction} />}
            {!!data.length && <IssueGroup title="Chybějící údaje" kind="data" items={data} onAction={onAction} />}
          </div>}
    </section>

    <section className="section">
      {phone
        ? <h2 className="h2">Tento semestr<span className="now-name">{currentName}</span></h2>
        : <div className="section-head">
          <h2 className="h2">Tento semestr</h2>
          <span className="live-dot">{currentName} probíhá</span>
        </div>}
      <div className="grid-3">
        <CurrentCourses state={s} courses={current} phone={phone} onCourse={onCourse} onSettings={onSettings} />
        {feeds.urls.timetable || feeds.urls.deadlines ? <>
          {feeds.urls.timetable && <TodayCard state={feeds.timetable} onFix={onSettings} onCourse={onCourse} known={new Set(s.courses.map(c => c.code))} />}
          {feeds.urls.deadlines && <DeadlinesCard state={feeds.deadlines} onFix={onSettings} onCourse={onCourse} known={new Set(s.courses.map(c => c.code))} names={new Map(s.courses.map(c => [c.code, c.name]))} />}
        </> : <div className="connect now-connect">
          <Info size={16} />
          <div>Připoj rozvrh z HUB a termíny z Moodlu.</div>
          <button type="button" className="link-btn" onClick={onSettings}>Připojit</button>
        </div>}
      </div>
    </section>

    <section className="section">
      {phone
        ? <h2 className="h2">Semestry</h2>
        : <div className="section-head">
          <h2 className="h2">Semestry</h2>
          <button type="button" className="link-btn" onClick={onOpenPlan}>Otevřít plán <ArrowRight size={14} /></button>
        </div>}
      {phone
        ? <div className="sem-strip">
          {semesters.map(t => <button type="button" key={t.id} className={`sem-mini ${t.kind === 'current' ? 'current' : ''}`} onClick={onOpenPlan}>
            <span className="sem-name">{t.name.replace(/ 20(\d\d\/)/, ' $1')}</span>
            <span className="sem-credits">{t.kind === 'past'
              ? <><strong>{t.earned}</strong><span> / {t.enrolled}</span></>
              : t.kind === 'current' && t.enrolled
                ? <><strong>{t.enrolled}</strong><span> zapsáno</span></>
                : <><strong>{t.planned}</strong><span> v plánu</span></>}</span>
            <span className={`sem-note ${noteTone(t)}`}>{semesterNote(t, true) || ' '}</span>
          </button>)}
        </div>
        : <div className="timeline">
          {semesters.map(t => {
            const total = t.kind === 'past' ? t.enrolled : t.planned
            return <button type="button" key={t.id} className={`sem-card ${t.kind === 'current' ? 'current' : ''}`} onClick={onOpenPlan}>
              <span className="sem-no">{t.number}. sem.</span>
              <span className="sem-name">{t.name}</span>
              <span className="sem-credits">{t.kind === 'past' ? t.earned : t.kind === 'current' && t.enrolled ? t.enrolled : t.planned}<span>{t.kind === 'past' ? `/ ${t.enrolled} kr.` : t.kind === 'current' && t.enrolled ? 'kr. zapsáno' : 'kr. v plánu'}</span></span>
              <Bar variant="hair" unit="kr." segments={t.kind === 'past'
                ? [{ value: t.earned, className: 'seg-done' }, { value: t.enrolled - t.earned, className: t.toRepeat ? 'seg-missing' : 'seg-empty', label: t.toRepeat ? `Nesplněno: ${t.enrolled - t.earned} kr.` : undefined }]
                : [{ value: total, className: t.kind === 'current' ? 'seg-now' : 'seg-plan', label: t.kind === 'current' && t.enrolled ? `Zapsáno: ${total} kr.` : undefined }]} max={Math.max(total, 30)} />
              <span className={`sem-note ${noteTone(t)}`}>{semesterNote(t)}</span>
            </button>
          })}
        </div>}
    </section>

    <Requirements state={s} phone={phone} />
  </main>
}

const noteTone = (t: TimelineSemester) => (t.toRepeat ? 'warn-text' : t.kind === 'current' ? 'blue-text' : '')

/** The line under a semester's credits; `short` is the phone strip, where "v plánu" is already in the credits line. */
function semesterNote(t: TimelineSemester, short = false) {
  if (t.kind === 'current') return 'probíhá'
  if (t.kind === 'future') return t.id === 'B272' ? 'bakalářka a státnice' : short ? '' : 'v plánu'
  if (t.toRepeat) return `${t.toRepeat} k opakování`
  if (t.passedLater) return `${t.passedLater} ${plural(t.passedLater, 'splněn', 'splněny', 'splněno')} později`
  // Counted in courses, so a 0-credit course (English) without a result is not "vše splněno".
  if (t.noResultCount) return short ? `${t.noResultCount} bez výsledku` : `${t.noResultCount} ${plural(t.noResultCount, 'předmět', 'předměty', 'předmětů')} bez výsledku`
  return 'vše splněno'
}

/** Issues shown per group before "Zobrazit další"; the list is ordered by what matters most. */
const ISSUES_SHOWN = 5

function IssueGroup({ title, kind, items, onAction }: { title: string; kind: Issue['kind']; items: Issue[]; onAction: (a: IssueAction) => void }) {
  const [all, setAll] = useState(false)
  const hidden = all ? 0 : Math.max(0, items.length - ISSUES_SHOWN)
  return <>
    <div className={`issue-group ${kind}`}>{title}<span className="mono muted" style={{ fontWeight: 500 }}>{items.length}</span></div>
    {(hidden ? items.slice(0, ISSUES_SHOWN) : items).map((issue, i) => <div className="issue" key={i}>
      {kind === 'risk' ? <AlertTriangle size={16} color="#B34A0A" /> : <Info size={16} color="#5E6166" />}
      <span className="issue-text"><strong>{issue.title}</strong><span>{issue.detail}</span></span>
      <button type="button" className="btn" onClick={() => onAction(issue.action)}>{issue.action.label}</button>
    </div>)}
    {items.length > ISSUES_SHOWN && <button type="button" className="issue-more link-btn" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? 'Zobrazit méně' : `Zobrazit další (${hidden})`}
    </button>}
  </>
}

/**
 * The phone's shorter wording (MMain.dc.html), read from the texts `issues()` builds. Anything
 * not recognised keeps its full title and detail.
 */
function shortIssue(issue: Issue): { title: string; detail: string } {
  const { title, detail, action } = issue
  // A group: "Odborné povinně volitelné: chybí 1 předmět" / "10 z 14 kr. · 2 ze 3 předmětů".
  if (action.to === 'catalogue' || action.to === 'pool') {
    return { title: title.replace('povinně volitelné', 'PV'), detail: detail.split(' · ')[0] }
  }
  const self = title.match(/^(Odhad samostudia chybí) (u .+)$/)
  if (self) return { title: self[1], detail: self[2] }
  const hours = title.match(/^(.+): KOS neuvádí rozsah výuky$/)
  if (hours) return { title: `${hours[1]}: bez rozsahu`, detail: 'doplň ručně' }
  return { title, detail }
}

/**
 * Phone: one flat list where the whole row runs the issue's action. The same issues are visible
 * as on the desktop (the first few of each group), with one "Zobrazit další" for the rest.
 */
function IssueRows({ risks, data, onAction }: { risks: Issue[]; data: Issue[]; onAction: (a: IssueAction) => void }) {
  const [all, setAll] = useState(false)
  const items = [...risks, ...data]
  const collapsed = [...risks.slice(0, ISSUES_SHOWN), ...data.slice(0, ISSUES_SHOWN)]
  const more = items.length - collapsed.length
  return <ul className="issues issue-rows">
    {(all ? items : collapsed).map((issue, i) => {
      const text = shortIssue(issue)
      return <li key={i}>
        <button type="button" className="issue-row" onClick={() => onAction(issue.action)}>
          {issue.kind === 'risk' ? <AlertTriangle size={16} color="#B34A0A" /> : <Info size={16} color="#5E6166" />}
          <span className="issue-row-text"><strong>{text.title}</strong><span>{text.detail}</span></span>
          <span className="sr-only">{issue.action.label}</span>
          <ChevronRight size={14} className="issue-row-chevron" aria-hidden="true" />
        </button>
      </li>
    })}
    {more > 0 && <li>
      <button type="button" className="issue-more link-btn" aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? 'Zobrazit méně' : `Zobrazit další (${more})`}
      </button>
    </li>}
  </ul>
}

function CurrentCourses({ state: s, courses, phone, onCourse, onSettings }: {
  state: StudyState
  courses: StudyState['courses']
  phone: boolean
  onCourse: (code: string) => void
  onSettings: () => void
}) {
  const load = semesterLoad(s, CURRENT_SEMESTER)
  const scale = Math.max(load.limit ?? 0, load.known)
  // "42 h z 60 h" with a limit, "32 h týdně" without one.
  const hours = <>
    <strong className={`num ${load.over > 0 ? 'warn-text' : ''}`}>{fmt(load.known)} h</strong>
    <span className="muted">{load.limit !== null ? ` ${zPrep(load.limit)} ${fmt(load.limit)} h` : ' týdně'}</span>
  </>
  return <section className="card now-courses" aria-label="Předměty">
    <div className="card-head"><h3>Předměty</h3>{phone && <span className="card-head-load">{hours}</span>}</div>
    <ul className="list">
      {courses.map(c => <li key={c.code}>
        <button type="button" className="now-course" onClick={() => onCourse(c.code)}>
          <RoleChip role={c.role} />
          <span className="name">{c.name}</span>
          <span className="meta"><strong>{c.credits}</strong> <span>kr. · {c.hoursKnown === false ? '? h' : `${fmt(teachingHours(c, s.settings.lessonMinutes))} h`}</span></span>
        </button>
      </li>)}
      {!courses.length && <li className="feed-empty">V plánu na tento semestr nic není.</li>}
    </ul>
    {!phone && <div className="card-foot">
      <div className="card-foot-row">
        <span>{hours}{load.unknownSelfStudy ? <span className="muted"> + samostudium</span> : ''}</span>
        {load.limit === null
          ? <button type="button" className="link-btn" onClick={onSettings}>Nastavit limit</button>
          : load.over > 0 ? <span className="warn-text">o {fmt(load.over)} h přes limit</span> : <span className="ok-text">volno {fmt(load.limit - load.known)} h</span>}
      </div>
      <Bar variant="thin" unit="h" max={scale} segments={[
        { value: load.teaching, className: 'seg-teach' },
        { value: load.work, className: 'seg-work' },
        { value: load.selfStudy, className: 'seg-self' },
      ]} />
      <div className="legend small">
        <span><Swatch className="seg-teach" />výuka {fmt(load.teaching)} h</span>
        <span><Swatch className="seg-work" />práce {load.work} h</span>
        {load.selfStudy > 0 && <span><Swatch className="seg-self" />samostudium {fmt(load.selfStudy)} h</span>}
      </div>
    </div>}
  </section>
}

function FeedProblem({ state, source, onFix }: { state?: FeedState; source: string; onFix: () => void }) {
  if (!state || state.status === 'loading') return <p className="feed-empty">Načítám…</p>
  if (state.status === 'error') return <div className="feed-error">
    <AlertTriangle size={16} color="#B3261E" />
    <div>Kalendář z {source} se mi nepodařilo načíst. {state.error}</div>
    <button type="button" className="link-btn" onClick={onFix}>Opravit</button>
  </div>
  return null
}

function TodayCard({ state, onFix, onCourse, known }: { state?: FeedState; onFix: () => void; onCourse: (code: string) => void; known: Set<string> }) {
  const summary = state?.status === 'ok' ? timetableSummary(state.events) : null
  return <section className="card" aria-label="Dnes">
    <div className="card-head"><h3>Dnes</h3><Src>HUB</Src></div>
    <FeedProblem state={state} source="HUBu" onFix={onFix} />
    {summary && !summary.todays.length && <p className="feed-empty">Dnes žádná výuka.{summary.next && ` Další: ${shortDay(summary.next.start)} ${clock(summary.next.start)}, ${summary.next.summary}.`}</p>}
    {summary && <ul className="list">
      {summary.todays.map(e => <li key={e.uid} className="feed-row">
        <span className="feed-when">{clock(e.start)}</span>
        <span className="feed-title">
          {e.courseCode && known.has(e.courseCode) ? <button type="button" onClick={() => onCourse(e.courseCode!)}>{e.summary}</button> : e.summary}
          {e.location && <small>{e.location}</small>}
        </span>
      </li>)}
    </ul>}
  </section>
}

function DeadlinesCard({ state, onFix, onCourse, known, names }: { state?: FeedState; onFix: () => void; onCourse: (code: string) => void; known: Set<string>; names: Map<string, string> }) {
  const upcoming = state?.status === 'ok' ? upcomingDeadlines(state.events).slice(0, 6) : null
  return <section className="card" aria-label="Termíny na 14 dní">
    <div className="card-head"><h3>Termíny na 14 dní</h3><Src>Moodle</Src></div>
    <FeedProblem state={state} source="Moodlu" onFix={onFix} />
    {upcoming && !upcoming.length && <p className="feed-empty">Žádné termíny v nejbližších dvou týdnech.</p>}
    {upcoming && <ul className="list">
      {upcoming.map(e => <li key={e.uid} className="feed-row wide">
        <span className="feed-when">{shortDay(e.start)}</span>
        <span className="feed-title">
          {e.summary}
          {e.courseCode && <small>{known.has(e.courseCode) ? <button type="button" className="link-btn" style={{ fontSize: 12, fontWeight: 400 }} onClick={() => onCourse(e.courseCode!)}>{names.get(e.courseCode)}</button> : e.courseCode}</small>}
        </span>
      </li>)}
    </ul>}
  </section>
}

function Requirements({ state: s, phone }: { state: StudyState; phone: boolean }) {
  const [open, setOpen] = useState(false)
  const groups = groupProgress(s)
  const met = (g: typeof groups[number]) => g.earned + g.planned >= g.credits && g.passedCount + g.plannedCount >= g.count
  const missing = groups.filter(g => !met(g)).length
  const p = progress(s)
  const chevron = open ? <ChevronUp size={14} /> : <ChevronDown size={14} />
  return <section className="card requirements">
    <h2 className="sr-only">Podmínky plánu BIO 2018</h2>
    <button type="button" className="requirements-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      {phone ? <>
        <span className="h2">Podmínky BIO 2018</span>
        <span className="summary">{missing ? <span className="warn-text">{missing} chybí</span> : 'v pořádku'}</span>
        <span className="requirements-chevron">{chevron}</span>
      </> : <>
        <span className="h2">Podmínky plánu BIO 2018</span>
        <span className="summary">{groups.length - missing} {plural(groups.length - missing, 'skupina', 'skupiny', 'skupin')} v pořádku{missing ? <> · <span className="warn-text">{missing} chybí</span></> : ''}</span>
        <span className="link-btn">{open ? 'Skrýt' : 'Zobrazit'} {chevron}</span>
      </>}
    </button>
    {open && <div style={{ borderTop: '1px solid var(--divider)' }}>
      <div style={{ overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Skupina</th><th>Průběh</th><th className="r">Splněno</th><th className="r">V plánu</th><th className="r">Potřeba</th><th>Stav</th></tr></thead>
          <tbody>
            {groups.map(g => {
              const ok = g.earned >= g.credits && g.passedCount >= g.count
              // Both shortfalls when both are short: "chybí 4 kr., 1 př."
              const short = [g.credits - g.earned - g.planned > 0 ? `${g.credits - g.earned - g.planned} kr.` : '', g.count - g.passedCount - g.plannedCount > 0 ? `${g.count - g.passedCount - g.plannedCount} př.` : ''].filter(Boolean).join(', ')
              const status = ok ? 'splněno' : met(g) ? 'pokryto plánem' : `chybí ${short}`
              // Credits for credit groups, plus a course count where the count is the real constraint.
              const showCount = !g.credits || (g.count > 1 && g.id !== 'core')
              const unit = (cr: number, n: number) => [g.credits ? `${cr} kr.` : '', showCount ? `${n} př.` : ''].filter(Boolean).join(' · ')
              return <tr key={g.id}>
                <td className="name">{g.name}</td>
                <td className="track-cell"><Bar variant="hair" unit={g.credits ? 'kr.' : 'př.'} max={g.credits ? Math.max(g.credits, g.earned + g.planned) : Math.max(g.count, g.passedCount + g.plannedCount, 1)} segments={[{ value: g.credits ? g.earned : g.passedCount, className: 'seg-done' }, { value: g.credits ? g.planned : g.plannedCount, className: 'seg-plan' }]} /></td>
                <td className="r num">{unit(g.earned, g.passedCount)}</td>
                <td className="r num">{g.planned || g.plannedCount ? `+${unit(g.planned, g.plannedCount)}` : '—'}</td>
                <td className="r num">{unit(g.credits, g.count)}</td>
                <td className={ok ? 'ok-text' : met(g) ? 'blue-text' : 'warn-text'}>{status}</td>
              </tr>
            })}
            <tr>
              <td className="name">Celkem</td><td />
              <td className="r num">{p.earned} kr.</td>
              <td className="r num">+{p.inProgress + p.planned} kr.</td>
              <td className="r num">{p.target} kr.</td>
              <td className={p.missing ? 'warn-text' : 'ok-text'}>{p.missing ? `chybí ${p.missing} kr.` : 'pokryto plánem'}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint" style={{ padding: '12px 16px', margin: 0 }}>Kontrola počítá minima skupin. Započitatelnost a maxima volitelných kreditů ověř podle <a href={PLAN_URL} target="_blank" rel="noreferrer">pravidel plánu</a>.</p>
    </div>}
  </section>
}
