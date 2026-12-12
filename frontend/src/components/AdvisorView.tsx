import { useEffect, useRef, useState, type FormEvent, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, ArrowUp, Check, ChevronDown, ExternalLink, Info, RotateCcw, Square } from 'lucide-react'
import { activePlan, completedCodes, SEMESTERS, semesterLabel, type Course, type StudyState } from '../lib/model'
import { checkRequisites, isWinter } from '../lib/insights'
import {
  ADVISOR_STORAGE_KEY, applyEvent, buildRequest, buildStudentContext, citationUrl, DIFFICULTY_LABEL, MAIN_SOURCES,
  MAX_MESSAGE_CHARS, mergeProfile, parseInline, parseNdjson, parseRich, parseStore, pinnedRules, serializeStore,
  type AdvisorEvent, type AdvisorStore, type ChatMessage, type Difficulty, type Inline, type SuggestionItem, type SuggestionSet,
} from '../lib/advisor'
import { fmt, teachingHours } from './ui'
import '../styles/advisor.css'

const STARTERS = [
  'Najdi mi povinně volitelný předmět na léto',
  'Splňuju 40 kreditů za rok?',
  'Co když předmět nedám ani napodruhé?',
  'Jak náročné bude moje léto?',
]

/** GET api/advisor: which backend answers, and whether Claude Code is logged in. */
interface BackendStatus {
  backend: 'api' | 'claude-code' | null
  loggedIn?: boolean | null
}

function loadStore(): AdvisorStore {
  try {
    return parseStore(localStorage.getItem(ADVISOR_STORAGE_KEY))
  } catch {
    return parseStore(null)
  }
}

const now = () => new Date().toISOString()

export default function AdvisorView({ state, onAddToPlan }: {
  state: StudyState
  onAddToPlan: (code: string, semester: string) => Promise<void>
}): JSX.Element {
  const [store, setStore] = useState(loadStore)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [askAccess, setAskAccess] = useState(false)
  const [backend, setBackend] = useState<BackendStatus | null>(null)
  const storeRef = useRef(store)
  const abortRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  function update(change: (s: AdvisorStore) => AdvisorStore) {
    storeRef.current = change(storeRef.current)
    setStore(storeRef.current)
  }

  // The conversation is saved on its own key, outside StudyState and backups.
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(ADVISOR_STORAGE_KEY, serializeStore(store))
      } catch {
        // Storage full or blocked: the chat still works for this visit.
      }
    }, 250)
    return () => clearTimeout(t)
  }, [store])

  useEffect(() => () => abortRef.current?.abort(), [])

  // Which backend answers (Claude API or the local Claude Code), for the privacy line.
  useEffect(() => {
    const controller = new AbortController()
    const token = storeRef.current.accessToken
    fetch('api/advisor', { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal })
      .then(r => (r.ok ? r.json() as Promise<BackendStatus> : null))
      .then(status => { if (status) setBackend(status) })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  // Follow the conversation: on opening and when a message is added, otherwise only if the reader is
  // already near the bottom. The input is sticky at the page bottom, so scroll the page itself.
  const messageCount = store.messages.length
  const lastSize = JSON.stringify(store.messages.at(-1) ?? '').length
  const seenCount = useRef(0)
  useEffect(() => {
    const added = messageCount > seenCount.current
    seenCount.current = messageCount
    const nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 240
    if (added || nearBottom) window.scrollTo({ top: document.documentElement.scrollHeight })
  }, [messageCount, lastSize, status])

  function patchMessage(id: string, change: (m: ChatMessage) => ChatMessage) {
    update(s => ({ ...s, messages: s.messages.map(m => (m.id === id ? change(m) : m)) }))
  }

  function handle(event: AdvisorEvent, botId: string) {
    if (event.type === 'status') setStatus(event.text)
    else if (event.type === 'memory') update(s => ({ ...s, profile: mergeProfile(s.profile, event) }))
    else if (event.type === 'summary') update(s => ({ ...s, summary: { text: event.text, throughId: event.throughId } }))
    else {
      if (event.type === 'text' || event.type === 'suggestions') setStatus('')
      patchMessage(botId, m => applyEvent(m, event))
    }
  }

  async function ask(botId: string) {
    const snapshot = storeRef.current
    const history = { ...snapshot, messages: snapshot.messages.filter(m => m.id !== botId) }
    const request = buildRequest(history, buildStudentContext(state, snapshot.profile))
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setStatus('')
    try {
      const response = await fetch('api/advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(snapshot.accessToken ? { Authorization: `Bearer ${snapshot.accessToken}` } : {}) },
        body: JSON.stringify(request),
        signal: controller.signal,
      })
      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => null)) as { error?: string; code?: string } | null
        if (response.status === 401) setAskAccess(true)
        const fallback = response.status === 404 ? 'Poradce tady neběží: /api je jen v dev serveru (npm run dev) a na Vercelu.' : `Poradce neodpověděl (${response.status}).`
        patchMessage(botId, m => ({ ...m, status: 'error', error: body?.error || fallback, errorCode: body?.code }))
        return
      }
      const answering = response.headers.get('X-Advisor-Backend')
      if (answering === 'api' || answering === 'claude-code') setBackend(b => (b?.backend === answering ? b : { backend: answering }))
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const parsed = parseNdjson(buffer + decoder.decode(value, { stream: true }))
        buffer = parsed.rest
        for (const event of parsed.events) handle(event, botId)
      }
      for (const event of parseNdjson(`${buffer}${decoder.decode()}\n`).events) handle(event, botId)
      patchMessage(botId, m => (m.status === 'streaming' ? { ...m, status: 'done' } : m))
    } catch {
      patchMessage(botId, m => (controller.signal.aborted
        ? { ...m, status: 'stopped' }
        : { ...m, status: 'error', error: 'Spojení s poradcem se přerušilo. Zkus to znovu.', errorCode: 'network' }))
    } finally {
      abortRef.current = null
      setBusy(false)
      setStatus('')
    }
  }

  function send(text: string) {
    const content = text.trim().slice(0, MAX_MESSAGE_CHARS)
    if (!content || busy) return
    const user: ChatMessage = { id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text: content }], createdAt: now() }
    const bot: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', parts: [], status: 'streaming', createdAt: now() }
    update(s => ({ ...s, messages: [...s.messages, user, bot] }))
    setDraft('')
    void ask(bot.id)
  }

  function retry(failedId: string) {
    if (busy) return
    const bot: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', parts: [], status: 'streaming', createdAt: now() }
    update(s => ({ ...s, messages: [...s.messages.filter(m => m.id !== failedId), bot] }))
    void ask(bot.id)
  }

  function newConversation() {
    if (busy || !store.messages.length) return
    if (!window.confirm('Začít nový rozhovor? Tenhle se smaže. Zapamatované zájmy zůstanou.')) return
    update(s => ({ ...s, messages: [], summary: null }))
    inputRef.current?.focus()
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    send(draft)
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send(draft)
    }
  }

  const lastBot = [...store.messages].reverse().find(m => m.role === 'assistant')
  const profile = store.profile
  const remembered = [
    ...profile.likes.map(x => `baví: ${x}`),
    ...profile.dislikes.map(x => `nebaví: ${x}`),
    ...(profile.selfStudyHours !== null ? [`samostudium ${fmt(profile.selfStudyHours)} h týdně`] : []),
    ...profile.notes,
  ]

  return <main className="advisor">
    <header className="advisor-head">
      <h1 className="page-title">Poradce</h1>
      <button type="button" className="link-btn" onClick={newConversation} disabled={busy || !store.messages.length}><RotateCcw size={14} />Nový rozhovor</button>
      <p className="advisor-sources">
        Zdroje: {MAIN_SOURCES.map((d, i) => <span key={d.prefix}>{i > 0 && ' · '}<a href={d.url} target="_blank" rel="noreferrer">{d.title}</a></span>)}
      </p>
    </header>

    <div className="chat">
      {store.summary && <div className="adv-divider" aria-hidden="true"><span />starší zprávy jsou shrnuté<span /></div>}
      <PinnedRules state={state} summary={store.summary?.text ?? null} />

      {!store.messages.length && <div className="adv-empty">
        <p>Zeptej se na pravidla studia nebo si nech poradit předměty. Vidím tvoje výsledky a plán, odpovídám podle studijního řádu a katalogu v Bílé knize.</p>
        <div className="quick-replies">{STARTERS.map(s => <button type="button" key={s} className="adv-reply" onClick={() => send(s)}>{s}</button>)}</div>
      </div>}

      {store.messages.map(m => m.role === 'user'
        ? <div key={m.id} className="adv-user"><p className="msg-user">{m.parts.map(p => (p.type === 'text' ? p.text : '')).join('')}</p></div>
        : <BotMessage
            key={m.id}
            message={m}
            state={state}
            status={m.status === 'streaming' ? status : ''}
            last={m.id === lastBot?.id}
            busy={busy}
            onReply={send}
            onRetry={() => retry(m.id)}
            onAccess={() => setAskAccess(true)}
            onAddToPlan={onAddToPlan}
          />)}
    </div>

    <div className="chat-input">
      {askAccess && <AccessCode
        initial={store.accessToken}
        onSave={token => { update(s => ({ ...s, accessToken: token })); setAskAccess(false) }}
        onCancel={() => setAskAccess(false)}
      />}
      <form className="chat-box" onSubmit={submit}>
        <textarea
          ref={inputRef}
          rows={1}
          aria-label="Zpráva pro poradce"
          placeholder="Napiš poradci…"
          value={draft}
          maxLength={MAX_MESSAGE_CHARS}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={onKey}
        />
        {busy
          ? <button type="button" className="adv-send" aria-label="Zastavit odpověď" title="Zastavit" onClick={() => abortRef.current?.abort()}><Square size={12} fill="currentColor" /></button>
          : <button type="submit" className="adv-send" aria-label="Odeslat" disabled={!draft.trim()}><ArrowUp size={16} /></button>}
      </form>
      <p className="chat-hint">Poradce se může splést. O zápisu rozhoduje studijní oddělení.</p>
      {backend?.backend === 'claude-code' && backend.loggedIn === false && <p className="chat-hint adv-login">
        Claude Code na tvém počítači není přihlášený. V terminálu spusť <code>claude auth login</code> a pak se zeptej znovu.
      </p>}
      <p className="chat-hint adv-privacy">
        {backend?.backend === 'claude-code'
          ? 'Odpovídá Claude Code na tvém počítači z tvého předplatného Claude. S každou otázkou mu posílám tvoje předměty, známky a plán (bez jména).'
          : backend?.backend === 'api'
            ? 'Odpovídá Claude API (placený klíč). S každou otázkou se do něj posílají tvoje předměty, známky a plán (bez jména).'
            : 'S každou otázkou se do Claude posílají tvoje předměty, známky a plán (bez jména).'}
        {remembered.length > 0 && <> Pamatuju si: {remembered.join(', ')}. <button type="button" className="link-btn" onClick={() => update(s => ({ ...s, profile: { likes: [], dislikes: [], selfStudyHours: null, notes: [] } }))}>Zapomenout</button></>}
      </p>
    </div>
  </main>
}

// ---- Pinned rules ---------------------------------------------------------------------------

function PinnedRules({ state, summary }: { state: StudyState; summary: string | null }) {
  const rules = pinnedRules(state)
  return <details className="adv-pinned">
    <summary>
      <span className="adv-pinned-text"><strong>Pravidla zápisu:</strong> {rules.headline}</span>
      <span className="adv-more">Celé<ChevronDown size={14} /></span>
    </summary>
    <div className="adv-pinned-body">
      <ul>
        {rules.checks.map((c, i) => <li key={i} className={`tone-${c.tone}`}>
          {c.tone === 'warn' ? <AlertTriangle size={14} /> : c.tone === 'ok' ? <Check size={14} /> : <Info size={14} />}
          <span>{c.text} {c.cites.map(cite => <Cite key={cite} text={cite} />)}</span>
        </li>)}
      </ul>
      {summary && <>
        <p className="adv-pinned-label">Starší část rozhovoru</p>
        <p className="adv-pinned-summary">{summary}</p>
      </>}
    </div>
  </details>
}

function Cite({ text }: { text: string }) {
  const url = citationUrl(text)
  return url
    ? <a className="cite" href={url} target="_blank" rel="noreferrer" title="Otevřít předpis">{text}</a>
    : <span className="cite">{text}</span>
}

// ---- Messages -------------------------------------------------------------------------------

function InlineText({ items }: { items: Inline[] }) {
  return <>{items.map((x, i) => x.type === 'bold' ? <strong key={i}>{x.text}</strong> : x.type === 'cite' ? <Cite key={i} text={x.text} /> : <span key={i}>{x.text}</span>)}</>
}

function RichText({ text }: { text: string }) {
  return <>{parseRich(text).map((block, i) => {
    if (block.type === 'p') return <p key={i}>{block.lines.map((line, j) => <span key={j}>{j > 0 && <br />}<InlineText items={line} /></span>)}</p>
    const items = block.items.map((item, j) => <li key={j}><InlineText items={item} /></li>)
    return block.type === 'ul' ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>
  })}</>
}

function Avatar() {
  return <span className="adv-avatar" aria-hidden="true">
    <svg width="14" height="10" viewBox="0 0 14 10"><rect x="0" y="0" width="2" height="10" fill="#FFFFFF" /><rect x="4" y="0" width="2" height="10" fill="#FFFFFF" /><rect x="8" y="0" width="2" height="10" fill="#8EA2E6" /><rect x="12.5" y="0.5" width="1" height="9" fill="none" stroke="#FFFFFF" strokeWidth="1" /></svg>
  </span>
}

function BotMessage({ message: m, state, status, last, busy, onReply, onRetry, onAccess, onAddToPlan }: {
  message: ChatMessage
  state: StudyState
  status: string
  last: boolean
  busy: boolean
  onReply: (text: string) => void
  onRetry: () => void
  onAccess: () => void
  onAddToPlan: (code: string, semester: string) => Promise<void>
}) {
  const streaming = m.status === 'streaming'
  return <article className="adv-bot" aria-label="Odpověď poradce" aria-busy={streaming}>
    <Avatar />
    <div className="adv-bot-body msg-bot">
      {m.parts.map((part, i) => part.type === 'text'
        ? <RichText key={i} text={part.text} />
        : <Suggestions key={i} set={part.set} state={state} onAddToPlan={onAddToPlan} />)}
      {streaming && <div className="adv-status" role="status"><span className="typing"><span /><span /><span /></span>{status || (m.parts.length ? '' : 'Přemýšlím…')}</div>}
      {m.status === 'stopped' && <p className="adv-note">Odpověď zastavena.</p>}
      {m.status === 'error' && <div className="alert bad adv-error" role="alert">
        <AlertTriangle size={16} />
        <div>{m.error || 'Poradce narazil na chybu.'}</div>
        {m.errorCode === 'unauthorized'
          ? <button type="button" className="btn" onClick={onAccess}>Zadat kód</button>
          : last && !['no_key', 'no_claude', 'refusal', 'lockdown'].includes(m.errorCode ?? '') && <button type="button" className="btn" disabled={busy} onClick={onRetry}>Zkusit znovu</button>}
      </div>}
      {last && !busy && m.status === 'done' && !!m.replies?.length && <div className="quick-replies">
        {m.replies.map(r => <button type="button" key={r} className="adv-reply" onClick={() => onReply(r)}>{r}</button>)}
      </div>}
    </div>
  </article>
}

// ---- Suggestion cards -----------------------------------------------------------------------

const SEASON_WORD = { winter: 'zima', summer: 'léto', both: 'zima i léto', unknown: 'období neznámé' } as const

function addLabel(target: string) {
  const sem = SEMESTERS.find(t => t.id === target)
  const word = isWinter(target) ? 'zimy' : 'léta'
  const nearest = SEMESTERS.slice(1).find(t => isWinter(t.id) === isWinter(target))?.id === target
  return nearest || !sem ? `Přidat do ${word}` : `Přidat do ${word} ${sem.short.split(' ')[1]}`
}

function Suggestions({ set, state, onAddToPlan }: { set: SuggestionSet; state: StudyState; onAddToPlan: (code: string, semester: string) => Promise<void> }) {
  const primary = set.items.findIndex(item => canAdd(state, item, set.semester))
  return <>
    {set.intro && <p><InlineText items={parseInline(set.intro)} /></p>}
    <ul className="adv-suggestions" aria-label={`Návrhy předmětů pro ${semesterLabel(set.semester)}`}>
      {set.items.map((item, i) => <SuggestionRow key={item.code} item={item} semester={set.semester} state={state} primary={i === primary} onAddToPlan={onAddToPlan} />)}
    </ul>
  </>
}

function seasonFits(item: SuggestionItem, semester: string) {
  return item.season === 'both' || item.season === 'unknown' || (item.season === 'winter') === isWinter(semester)
}

function canAdd(state: StudyState, item: SuggestionItem, semester: string) {
  return item.found && seasonFits(item, semester) && !completedCodes(state).has(item.code) && activePlan(state).placements[item.code] !== semester
}

/** Enrolment conditions checked against the real history, not the model's word. */
function requisiteNote(state: StudyState, item: SuggestionItem, semester: string): { ok: boolean; text: string } {
  const known = state.courses.find(c => c.code === item.code)
  const course: Course = known
    ? { ...known, requisites: item.requisites.length ? item.requisites : known.requisites }
    : { code: item.code, name: item.name, credits: item.credits ?? 0, role: 'V', season: item.season, group: 'other', lectures: 0, practices: 0, labs: 0, selfStudy: null, kosLink: '', surveyLink: '', requisites: item.requisites }
  const broken = checkRequisites(state, course, semester).filter(c => !c.ok)
  if (!broken.length) return { ok: true, text: 'podmínky splněny' }
  const first = broken[0]
  return { ok: false, text: `chybí ${first.name ?? first.code ?? 'podmínka zápisu'}` }
}

function Dots({ level }: { level: Difficulty }) {
  const filled = level === 'easier' ? 1 : level === 'medium' ? 2 : 3
  return <span className="adv-dots" aria-hidden="true">{[0, 1, 2].map(i => <span key={i} className={i < filled ? 'on' : ''} />)}</span>
}

function SuggestionRow({ item, semester, state, primary, onAddToPlan }: {
  item: SuggestionItem
  semester: string
  state: StudyState
  primary: boolean
  onAddToPlan: (code: string, semester: string) => Promise<void>
}) {
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const fits = seasonFits(item, semester)
  const done = completedCodes(state).has(item.code)
  const placedAt = activePlan(state).placements[item.code] ?? null
  const hours = item.extent?.known ? `${fmt(teachingHours(item.extent, state.settings.lessonMinutes))} h` : '? h'
  const req = item.found && fits && !done ? requisiteNote(state, item, semester) : null
  const meta = [
    item.credits !== null ? `${item.credits} kr.` : null,
    item.found ? hours : null,
    fits ? SEASON_WORD[item.season] : `jen ${item.season === 'winter' ? 'zima' : 'léto'}`,
  ].filter(Boolean).join(' · ')

  async function add() {
    setAdding(true)
    setError('')
    try {
      await onAddToPlan(item.code, semester)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Předmět se nepodařilo přidat.')
    } finally {
      setAdding(false)
    }
  }

  let action: ReactNode
  if (done) action = <span className="adv-action-note"><Check size={14} />splněno</span>
  else if (placedAt === semester) action = <span className="adv-action-note ok"><Check size={14} />v plánu</span>
  else if (!item.found) action = <span className="adv-action-note">není v katalogu</span>
  else if (!fits) action = <span className="adv-action-note">jen v {item.season === 'winter' ? 'zimě' : 'létě'}</span>
  else action = <button type="button" className={`btn ${primary ? 'primary' : ''}`} disabled={adding} title={`Do plánu: ${semesterLabel(semester)}`} onClick={add}>
    {placedAt ? `Přesunout do ${isWinter(semester) ? 'zimy' : 'léta'}` : addLabel(semester)}
  </button>

  return <li className="adv-suggestion">
    <details>
      <summary>
        <span className="adv-s-name">{item.name}</span>
        <span className="adv-s-meta">{meta}{req && <> · <span className={req.ok ? '' : 'warn-text'}>{req.text}</span></>}</span>
        <span className={`adv-s-difficulty d-${item.difficulty}`} title="Odhad náročnosti"><Dots level={item.difficulty} />odhad: {DIFFICULTY_LABEL[item.difficulty]}</span>
        <ChevronDown size={14} className="adv-s-chevron" />
      </summary>
      <div className="adv-s-detail">
        {item.reason && <p>{item.reason}</p>}
        {item.difficultyBasis && <p className="adv-s-basis">Odhad náročnosti: {item.difficultyBasis}</p>}
        <p className="adv-s-links">
          <span className="code">{item.code}</span>
          {item.bkUrl && <a href={item.bkUrl} target="_blank" rel="noreferrer">Bílá kniha<ExternalLink size={11} /></a>}
          {item.offered[0] && <span>naposledy vypsán {semesterLabel(item.offered[0]).toLowerCase()}</span>}
        </p>
        {error && <p className="bad-text">{error}</p>}
      </div>
    </details>
    {action}
  </li>
}

// ---- Access code ----------------------------------------------------------------------------

function AccessCode({ initial, onSave, onCancel }: { initial: string; onSave: (token: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial)
  return <form className="adv-access" onSubmit={e => { e.preventDefault(); onSave(value.trim()) }}>
    <label htmlFor="adv-access-code">Tohle nasazení poradce chce přístupový kód (ADVISOR_ACCESS_TOKEN). Uloží se jen v tomhle prohlížeči.</label>
    <div className="adv-access-row">
      <input id="adv-access-code" className="input" type="password" autoComplete="off" value={value} onChange={e => setValue(e.target.value)} />
      <button type="submit" className="btn primary" disabled={!value.trim()}>Uložit</button>
      <button type="button" className="btn" onClick={onCancel}>Zrušit</button>
    </div>
  </form>
}
