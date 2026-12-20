import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, ArrowUp, Check, ChevronDown, CircleHelp, ExternalLink, FileText, Info, Laptop, Paperclip, RotateCcw, Square, X } from 'lucide-react'
import { activePlan, completedCodes, SEMESTERS, semesterLabel, type Course, type StudyState } from '../lib/model'
import { checkRequisites, isWinter } from '../lib/insights'
import {
  ADVISOR_STORAGE_KEY, applyEvent, attachmentIds, buildRequest, buildStudentContext, citationUrl, DIFFICULTY_LABEL, MAIN_SOURCES,
  MAX_MESSAGE_CHARS, mergeProfile, parseInline, parseNdjson, parseRich, parseStore, pinnedRules, serializeStore,
  type AdvisorEvent, type AdvisorStore, type ChatMessage, type Difficulty, type Inline, type SuggestionItem, type SuggestionSet,
} from '../lib/advisor'
import { apiUrl, LOCAL_API, localApiUrl, localInit, loopbackPermission } from '../lib/api'
import { formatSize, isImage, MAX_ATTACHMENTS, type AttachmentMeta, type AttachmentType } from '../lib/attachments'
import { clearFiles, fileUrl, forgetFilesExcept, keepFiles, loadFiles, prepareFile, type PreparedFile } from '../lib/advisorFiles'
import SetupGuide, { GUIDE_STEP } from './SetupGuide'
import { fmt, teachingHours, usePhone } from './ui'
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
  error?: string
}

/**
 * The dev server on this computer (`npm run dev`, LOCAL_API), which answers through the user's
 * Claude Code. ask: Chrome would show its permission prompt, so wait for a click; blocked: the
 * user refused that permission; down: nothing answers; none: it answers, but without a backend.
 */
type LocalState =
  | { link: 'checking' | 'ask' | 'blocked' | 'down' }
  | { link: 'ok'; status: BackendStatus }
  | { link: 'none'; error?: string }

/** The page is that dev server itself, so switching to it would change nothing. */
const ON_LOCAL_PAGE = typeof location !== 'undefined' && location.origin === new URL(LOCAL_API).origin

/** Errors after which asking the same backend again is pointless. */
const NO_RETRY = ['no_key', 'no_claude', 'refusal', 'lockdown']

const authHeaders = (token: string): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {})

/** GET api/advisor on the dev server on this computer. Null when aborted. */
async function localStatus(token: string, signal?: AbortSignal): Promise<LocalState | null> {
  try {
    const response = await fetch(localApiUrl('api/advisor'), localInit({ headers: authHeaders(token), signal }))
    const body = (await response.json().catch(() => null)) as BackendStatus | null
    if (!response.ok || !body) return body?.error ? { link: 'none', error: body.error } : { link: 'down' }
    return body.backend ? { link: 'ok', status: body } : { link: 'none', error: body.error }
  } catch {
    if (signal?.aborted) return null
    return { link: (await loopbackPermission()) === 'denied' ? 'blocked' : 'down' }
  }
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
  /** The open step of the guide to running the advisor on this computer, or null. */
  const [guide, setGuide] = useState<number | null>(null)
  const phone = usePhone()
  /** This deployment's advisor, and the dev server on this computer once the user turns to it. */
  const [backend, setBackend] = useState<BackendStatus | null>(null)
  const [local, setLocal] = useState<LocalState | null>(null)
  const storeRef = useRef(store)
  const abortRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  /** Files attached to the message being written, not sent yet. */
  const [pending, setPending] = useState<PreparedFile[]>([])
  const pendingRef = useRef(pending)
  const [preparing, setPreparing] = useState(false)
  const [fileNote, setFileNote] = useState('')
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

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

  // Files of messages that are gone (older than the stored window, or a conversation another tab cleared).
  useEffect(() => { void forgetFilesExcept(attachmentIds(storeRef.current)) }, [])

  // Which backend answers: this deployment's, or the dev server on this computer if the user chose it.
  useEffect(() => {
    const controller = new AbortController()
    if (storeRef.current.local) void checkLocal(false, controller.signal)
    else loadBackend(controller.signal)
    return () => controller.abort()
  }, [])

  function loadBackend(signal?: AbortSignal) {
    fetch(apiUrl('api/advisor'), { headers: authHeaders(storeRef.current.accessToken), signal })
      .then(r => (r.ok ? r.json() as Promise<BackendStatus> : null))
      .then(status => { if (status) setBackend(status) })
      .catch(() => {})
  }

  /**
   * Looks for the dev server on this computer and turns the advisor to it if it answers. Chrome
   * asks the user before a public site may reach this computer, and that prompt has to follow a
   * click, so without one it only checks when the permission is already settled.
   */
  async function checkLocal(fromClick: boolean, signal?: AbortSignal) {
    if (!fromClick && (await loopbackPermission()) === 'prompt') return setLocal({ link: 'ask' })
    setLocal({ link: 'checking' })
    const next = await localStatus(storeRef.current.accessToken, signal)
    if (!next) return
    setLocal(next)
    if (next.link === 'ok' && !storeRef.current.local) update(s => ({ ...s, local: true }))
  }

  function openGuide(step: number = GUIDE_STEP.intro) {
    setGuide(step)
    if (!storeRef.current.guideSeen) update(s => ({ ...s, guideSeen: true }))
  }

  function leaveLocal() {
    update(s => ({ ...s, local: false }))
    setLocal(null)
    if (!backend) loadBackend()
  }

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
    const controller = new AbortController()
    abortRef.current = controller
    const viaLocal = snapshot.local
    let reached = false
    setBusy(true)
    setStatus('')
    try {
      const request = buildRequest(history, buildStudentContext(state, snapshot.profile), await loadFiles(attachmentIds(history)))
      const init: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(snapshot.accessToken) },
        body: JSON.stringify(request),
        signal: controller.signal,
      }
      const response = viaLocal ? await fetch(localApiUrl('api/advisor'), localInit(init)) : await fetch(apiUrl('api/advisor'), init)
      reached = true
      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => null)) as { error?: string; code?: string } | null
        if (response.status === 401) setAskAccess(true)
        // This deployment has no backend after all: offer the one on this computer.
        if (!viaLocal && (body?.code === 'no_key' || body?.code === 'no_claude')) setBackend({ backend: null, error: body.error })
        const fallback = response.status === 404 ? 'Poradce tady neběží: /api je jen v dev serveru (npm run dev) a na Vercelu.' : `Poradce neodpověděl (${response.status}).`
        patchMessage(botId, m => ({ ...m, status: 'error', error: body?.error || fallback, errorCode: body?.code }))
        return
      }
      const answering = response.headers.get('X-Advisor-Backend')
      if (!viaLocal && (answering === 'api' || answering === 'claude-code')) setBackend(b => (b?.backend === answering ? b : { backend: answering }))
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
      if (controller.signal.aborted) patchMessage(botId, m => ({ ...m, status: 'stopped' }))
      else if (viaLocal && !reached) {
        // The dev server on this computer is gone (or the browser blocks it); the line under the input says which.
        patchMessage(botId, m => ({ ...m, status: 'error', error: 'Poradce na tomhle počítači neodpověděl.', errorCode: 'local_down' }))
        setLocal({ link: (await loopbackPermission()) === 'denied' ? 'blocked' : 'down' })
      } else patchMessage(botId, m => ({ ...m, status: 'error', error: 'Spojení s poradcem se přerušilo. Zkus to znovu.', errorCode: 'network' }))
    } finally {
      abortRef.current = null
      setBusy(false)
      setStatus('')
    }
  }

  function send(text: string) {
    const content = text.trim().slice(0, MAX_MESSAGE_CHARS)
    const files = pendingRef.current
    if ((!content && !files.length) || busy || preparing) return
    const user: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      parts: content ? [{ type: 'text', text: content }] : [],
      ...(files.length ? { attachments: files.map(f => f.meta) } : {}),
      createdAt: now(),
    }
    const bot: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', parts: [], status: 'streaming', createdAt: now() }
    // In memory at once, so the request below finds them; IndexedDB follows.
    void keepFiles(files.map(f => ({ id: f.meta.id, mediaType: f.meta.mediaType, data: f.data })))
    setPendingFiles([])
    setFileNote('')
    update(s => ({ ...s, messages: [...s.messages, user, bot] }))
    setDraft('')
    void ask(bot.id)
  }

  function setPendingFiles(files: PreparedFile[]) {
    pendingRef.current = files
    setPending(files)
  }

  /** Prepares chosen, pasted or dropped files; what cannot be attached is said under the input. */
  async function addFiles(list: Iterable<File>) {
    const files = [...list]
    if (!files.length) return
    const room = MAX_ATTACHMENTS - pendingRef.current.length
    const problems: string[] = []
    if (files.length > room) problems.push(`K jedné zprávě jdou nejvýš ${MAX_ATTACHMENTS} přílohy${room > 0 ? ', zbytek jsem vynechal' : ''}.`)
    setPreparing(true)
    try {
      for (const file of files.slice(0, Math.max(0, room))) {
        const result = await prepareFile(file)
        if ('error' in result) problems.push(result.error)
        else setPendingFiles([...pendingRef.current, result].slice(0, MAX_ATTACHMENTS))
      }
    } finally {
      setPreparing(false)
      setFileNote(problems.join(' '))
      inputRef.current?.focus()
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...e.clipboardData.files]
    if (!files.length) return
    e.preventDefault()
    void addFiles(files)
  }

  const carriesFiles = (e: DragEvent) => [...e.dataTransfer.types].includes('Files')

  function onDragOver(e: DragEvent<HTMLElement>) {
    if (!carriesFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!dragging) setDragging(true)
  }

  function onDrop(e: DragEvent<HTMLElement>) {
    if (!carriesFiles(e)) return
    e.preventDefault()
    setDragging(false)
    void addFiles(e.dataTransfer.files)
  }

  function retry(failedId: string) {
    if (busy) return
    const bot: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', parts: [], status: 'streaming', createdAt: now() }
    update(s => ({ ...s, messages: [...s.messages.filter(m => m.id !== failedId), bot] }))
    void ask(bot.id)
  }

  function newConversation() {
    if (busy || !store.messages.length) return
    if (!window.confirm('Začít nový rozhovor? Tenhle se smaže i s přílohami. Zapamatované zájmy zůstanou.')) return
    update(s => ({ ...s, messages: [], summary: null }))
    void clearFiles()
    setFileNote('')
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
  // The backend that answers now; once the one on this computer works, an earlier "needs a key" can be retried.
  const current = store.local ? (local?.link === 'ok' ? local.status : null) : backend
  const noRetry = store.local && local?.link === 'ok' ? NO_RETRY.filter(code => code !== 'no_key') : NO_RETRY
  // This deployment cannot answer and the user has not turned to this computer: the offer shows.
  const offerLocal = !store.local && backend?.backend === null && !ON_LOCAL_PAGE
  // Until some backend is known to answer (and Claude Code is not known to be logged out), the empty
  // chat is the design's first visit: one line, no starters that could only fail, and no rules yet.
  const ready = !!current?.backend && current.loggedIn !== false
  const profile = store.profile
  const remembered = [
    ...profile.likes.map(x => `baví: ${x}`),
    ...profile.dislikes.map(x => `nebaví: ${x}`),
    ...(profile.selfStudyHours !== null ? [`samostudium ${fmt(profile.selfStudyHours)} h týdně`] : []),
    ...profile.notes,
  ]

  return <main
    className={`advisor ${dragging ? 'adv-dragging' : ''}`}
    onDragOver={onDragOver}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
    onDrop={onDrop}
  >
    <header className="advisor-head">
      <h1 className="page-title">Poradce</h1>
      <button type="button" className={`link-btn ${store.messages.length ? '' : 'adv-new-empty'}`} onClick={newConversation} disabled={busy || !store.messages.length}><RotateCcw size={14} />Nový rozhovor</button>
    </header>

    <div className="chat">
      {store.summary && <div className="adv-divider" aria-hidden="true"><span />starší zprávy jsou shrnuté<span /></div>}
      {(ready || store.messages.length > 0) && <PinnedRules state={state} summary={store.summary?.text ?? null} />}

      {!store.messages.length && <div className="adv-bot adv-empty">
        <Avatar />
        <div className="adv-bot-body">
          <p>Poradím s výběrem předmětů, pravidly zápisu i tvým plánem.</p>
          {ready && <div className="quick-replies">{STARTERS.map(s => <button type="button" key={s} className="adv-reply" onClick={() => send(s)}>{s}</button>)}</div>}
        </div>
      </div>}

      {store.messages.map(m => m.role === 'user'
        ? <UserMessage key={m.id} message={m} />
        : <BotMessage
            key={m.id}
            message={m}
            state={state}
            status={m.status === 'streaming' ? status : ''}
            last={m.id === lastBot?.id}
            busy={busy}
            noRetry={noRetry}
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
        {pending.length > 0 && <ul className="adv-files adv-pending" aria-label="Přílohy ke zprávě">
          {pending.map(f => <li key={f.meta.id}>
            <FileChip meta={f.meta} data={f.data} onRemove={() => setPendingFiles(pendingRef.current.filter(x => x.meta.id !== f.meta.id))} />
          </li>)}
        </ul>}
        <button
          type="button"
          className="adv-attach"
          aria-label="Přiložit obrázek nebo PDF"
          title="Přiložit obrázek nebo PDF"
          disabled={pending.length >= MAX_ATTACHMENTS || preparing}
          onClick={() => fileRef.current?.click()}
        ><Paperclip size={17} /></button>
        <input
          ref={fileRef}
          type="file"
          hidden
          multiple
          accept="image/*,application/pdf,.pdf"
          onChange={e => { void addFiles(e.target.files ?? []); e.target.value = '' }}
        />
        <textarea
          ref={inputRef}
          rows={1}
          aria-label="Zpráva pro poradce"
          placeholder={dragging ? 'Pusť soubory sem…' : 'Napiš poradci…'}
          value={draft}
          maxLength={MAX_MESSAGE_CHARS}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
        />
        {busy
          ? <button type="button" className="adv-send" aria-label="Zastavit odpověď" title="Zastavit" onClick={() => abortRef.current?.abort()}><Square size={12} fill="currentColor" /></button>
          : <button type="submit" className="adv-send" aria-label="Odeslat" disabled={(!draft.trim() && !pending.length) || preparing}><ArrowUp size={16} /></button>}
      </form>
      {(preparing || fileNote) && <p className="chat-hint adv-file-note" role="status">
        {preparing ? 'Připravuju přílohu…' : <span className="warn-text">{fileNote}</span>}
      </p>}
      {store.local
        ? <LocalLine state={local} onConnect={() => void checkLocal(true)} onLeave={leaveLocal} onGuide={openGuide} />
        : offerLocal && (phone
          // A phone cannot run the dev server; it can only read how to set it up on a computer.
          ? <p className="adv-guide-row"><button type="button" className="adv-guide-link" onClick={() => openGuide()}><CircleHelp size={13} />Jak spustit poradce na počítači</button></p>
          : <LocalOffer state={local} isNew={!store.guideSeen} onConnect={() => void checkLocal(true)} onGuide={openGuide} />)}
      {current?.backend === 'claude-code' && current.loggedIn === false && <div className="alert adv-notice" role="status">
        <AlertTriangle size={15} />
        <span>Claude Code na tvém počítači není přihlášený. V terminálu spusť <code>claude auth login</code> a pak se zeptej znovu. <button type="button" className="link-btn" onClick={() => openGuide(GUIDE_STEP.login)}>Návod</button></span>
      </div>}
      {remembered.length > 0 && <p className="chat-hint adv-privacy">
        Pamatuju si: {remembered.join(', ')}. <button type="button" className="link-btn" onClick={() => update(s => ({ ...s, profile: { likes: [], dislikes: [], selfStudyHours: null, notes: [] } }))}>Zapomenout</button>
      </p>}
    </div>

    {guide !== null && <SetupGuide
      start={guide}
      onClose={() => setGuide(null)}
      onConnect={phone || ON_LOCAL_PAGE ? undefined : () => void checkLocal(true)}
    />}
  </main>
}

// ---- Attachments ----------------------------------------------------------------------------

/** A blob: URL for a file's bytes while the component shows it. */
function useObjectUrl(mediaType: AttachmentType, data: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!data) return setUrl(null)
    let made: string | null = null
    try {
      made = fileUrl(mediaType, data)
    } catch {
      made = null
    }
    setUrl(made)
    return () => { if (made) URL.revokeObjectURL(made) }
  }, [mediaType, data])
  return url
}

/** A sent file's bytes from this browser: undefined while loading, null when they are gone. */
function useStoredFile(id: string): string | null | undefined {
  const [data, setData] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    void loadFiles([id]).then(found => { if (live) setData(found.get(id) ?? null) })
    return () => { live = false }
  }, [id])
  return data
}

/**
 * One file: a thumbnail or a PDF icon, the name and the size. In the input it can be removed; in a
 * sent message it opens in a new tab, as long as this browser still has it.
 */
function FileChip({ meta, data, onRemove, large }: { meta: AttachmentMeta; data: string | null | undefined; onRemove?: () => void; large?: boolean }) {
  const url = useObjectUrl(meta.mediaType, data)
  const image = isImage(meta.mediaType)
  const gone = data === null
  if (large && image && url) return <a className="adv-file-image" href={url} target="_blank" rel="noreferrer" title={`Otevřít ${meta.name}`}>
    <img src={url} alt={meta.name} />
  </a>
  const body = <>
    {image && url ? <img src={url} alt="" /> : <span className="adv-file-icon" aria-hidden="true"><FileText size={16} /></span>}
    <span className="adv-file-text">
      <span className="adv-file-name">{meta.name}</span>
      <span className="adv-file-size">{gone ? 'už není v tomhle prohlížeči' : `${image ? 'obrázek' : 'PDF'} · ${formatSize(meta.size)}`}</span>
    </span>
  </>
  return <span className={`adv-file ${gone ? 'gone' : ''}`}>
    {url && !onRemove ? <a href={url} target="_blank" rel="noreferrer" title={`Otevřít ${meta.name}`}>{body}</a> : <span className="adv-file-body">{body}</span>}
    {onRemove && <button type="button" className="adv-file-remove" aria-label={`Odebrat ${meta.name}`} title="Odebrat" onClick={onRemove}><X size={13} /></button>}
  </span>
}

function SentFile({ meta }: { meta: AttachmentMeta }) {
  return <FileChip meta={meta} data={useStoredFile(meta.id)} large />
}

function UserMessage({ message: m }: { message: ChatMessage }) {
  const text = m.parts.map(p => (p.type === 'text' ? p.text : '')).join('')
  return <div className="adv-user">
    {!!m.attachments?.length && <ul className="adv-files adv-sent" aria-label="Přílohy">
      {m.attachments.map(a => <li key={a.id}><SentFile meta={a} /></li>)}
    </ul>}
    {text && <p className="msg-user">{text}</p>}
  </div>
}

// ---- Pinned rules ---------------------------------------------------------------------------

function PinnedRules({ state, summary }: { state: StudyState; summary: string | null }) {
  const rules = pinnedRules(state)
  return <details className="adv-pinned">
    <summary>
      <span className="adv-pinned-text"><strong>Pravidla zápisu:</strong> {rules.headline}</span>
      <span className="adv-more"><span className="adv-more-label">Celé</span><ChevronDown size={14} /></span>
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
      <p className="adv-pinned-sources">
        Zdroje: {MAIN_SOURCES.map(d => <a key={d.prefix} href={d.url} target="_blank" rel="noreferrer">{d.title}<ExternalLink size={11} /></a>)}
      </p>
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

function BotMessage({ message: m, state, status, last, busy, noRetry, onReply, onRetry, onAccess, onAddToPlan }: {
  message: ChatMessage
  state: StudyState
  status: string
  last: boolean
  busy: boolean
  noRetry: string[]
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
      {(m.status === 'stopped' || m.status === 'interrupted') && <p className="adv-note">
        {m.status === 'stopped' ? 'Odpověď zastavena.' : 'Odpověď se přerušila: stránka se mezitím znovu načetla nebo se restartoval server.'}
        {last && <> <button type="button" className="link-btn" disabled={busy} onClick={onRetry}>Zeptat se znovu</button></>}
      </p>}
      {m.status === 'error' && <div className="alert bad adv-error" role="alert">
        <AlertTriangle size={16} />
        <div>{m.error || 'Poradce narazil na chybu.'}</div>
        {m.errorCode === 'unauthorized'
          ? <button type="button" className="btn" onClick={onAccess}>Zadat kód</button>
          : last && !noRetry.includes(m.errorCode ?? '') && <button type="button" className="btn" disabled={busy} onClick={onRetry}>Zkusit znovu</button>}
      </div>}
      {last && !busy && m.status === 'done' && !!m.replies?.length && <div className="quick-replies">
        {m.replies.map(r => <button type="button" key={r} className="adv-reply" onClick={() => onReply(r)}>{r}</button>)}
      </div>}
    </div>
  </article>
}

// ---- Suggestion cards -----------------------------------------------------------------------

const SEASON_WORD = { winter: 'zima', summer: 'léto', both: 'zima i léto', unknown: 'období neznámé' } as const

/** "do léta", or "do léta 2027/28" when it is not the nearest summer. */
function addTarget(target: string) {
  const sem = SEMESTERS.find(t => t.id === target)
  const word = isWinter(target) ? 'zimy' : 'léta'
  const nearest = SEMESTERS.slice(1).find(t => isWinter(t.id) === isWinter(target))?.id === target
  return nearest || !sem ? `do ${word}` : `do ${word} ${sem.short.split(' ')[1]}`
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
  // Phones show only the verb ("Přidat", as drawn); the target stays in the accessible name.
  else action = <button type="button" className={`btn ${primary ? 'primary' : ''}`} disabled={adding} title={`Do plánu: ${semesterLabel(semester)}`} onClick={add}>
    <span>{placedAt ? 'Přesunout' : 'Přidat'}<span className="adv-add-target"> {placedAt ? `do ${isWinter(semester) ? 'zimy' : 'léta'}` : addTarget(semester)}</span></span>
  </button>

  return <li className="adv-suggestion">
    <details>
      <summary>
        <span className="adv-s-name">{item.name}</span>
        <span className="adv-s-meta">{meta}{req && <span className={`adv-s-req ${req.ok ? 'ok' : ''}`}> · <span className={req.ok ? '' : 'warn-text'}>{req.text}</span></span>}</span>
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

// ---- Claude Code on this computer -----------------------------------------------------------

/** Why the dev server on this computer does not answer, in one short sentence. */
function localProblem(state: LocalState | null): string | null {
  if (!state) return null
  if (state.link === 'down') return 'Na tomhle počítači neběží npm run dev.'
  if (state.link === 'blocked') return 'Prohlížeč tomuhle webu zakázal přístup k tvému počítači. Povol ho v nastavení webu u adresního řádku.'
  if (state.link === 'none') return state.error || 'Poradce na tomhle počítači nemá Clauda.'
  return null
}

/** Which step of the guide answers this problem: the login, or starting the dev server. */
function guideStepFor(state: LocalState | null): number {
  if (state?.link === 'none') return GUIDE_STEP.login
  if (state?.link === 'blocked') return GUIDE_STEP.connect
  return GUIDE_STEP.start
}

/**
 * Offered when this deployment's advisor has no backend (no API key on Vercel), with the guide
 * ("Jak to spustit", with a dot until it was first opened). A refused browser permission replaces
 * the row with a box: the button cannot help until the user allows it and reloads.
 */
function LocalOffer({ state, isNew, onConnect, onGuide }: { state: LocalState | null; isNew: boolean; onConnect: () => void; onGuide: (step?: number) => void }) {
  if (state?.link === 'blocked') return <div className="alert adv-notice" role="status">
    <AlertTriangle size={15} />
    <span>{localProblem(state)} <button type="button" className="link-btn" onClick={() => onGuide(GUIDE_STEP.connect)}>Návod</button></span>
  </div>
  const problem = localProblem(state)
  return <div className="adv-local">
    <button type="button" className="btn" disabled={state?.link === 'checking'} onClick={onConnect}><Laptop size={15} />Použít Claude Code na tomto počítači</button>
    <span role="status">{state?.link === 'checking' ? 'Hledám…' : problem ? <span className="warn-text">{problem}</span> : 'Musí na něm běžet npm run dev.'}</span>
    <button type="button" className="adv-guide-link" onClick={() => onGuide(problem ? guideStepFor(state) : GUIDE_STEP.intro)}>
      <CircleHelp size={13} />Jak to spustit{isNew && <><span className="adv-new-dot" aria-hidden="true" /><span className="sr-only">(nové)</span></>}
    </button>
  </div>
}

/** Which backend answers once the user chose this computer, quietly; louder when it does not. */
function LocalLine({ state, onConnect, onLeave, onGuide }: { state: LocalState | null; onConnect: () => void; onLeave: () => void; onGuide: (step?: number) => void }) {
  const problem = localProblem(state)
  const leave = <button type="button" className="link-btn" onClick={onLeave}>Přepnout zpět</button>
  if (!state || state.link === 'checking') return <p className="chat-hint adv-via"><Laptop size={13} />Hledám Claude Code na tomhle počítači… · {leave}</p>
  if (state.link === 'ok') return <p className="chat-hint adv-via">
    <Laptop size={13} />Odpovídá {state.status.backend === 'api' ? 'Claude API přes tenhle počítač' : 'Claude Code na tomhle počítači'} · {leave}
  </p>
  return <p className="chat-hint adv-via" role="status">
    {state.link === 'ask' ? <><Laptop size={13} />Poradce jede přes Claude Code na tomhle počítači.</> : <span className="warn-text">{problem}</span>}{' '}
    <button type="button" className="link-btn" onClick={onConnect}>{state.link === 'ask' ? 'Připojit' : 'Zkusit znovu'}</button>
    {state.link !== 'ask' && <>{' · '}<button type="button" className="link-btn" onClick={() => onGuide(guideStepFor(state))}>Návod</button></>}
    {' · '}{leave}
  </p>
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
