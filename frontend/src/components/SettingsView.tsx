import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, Info } from 'lucide-react'
import type { StudyState } from '../lib/model'
import { FEED_LABELS, feedUrlProblem, type FeedKind, type FeedUrls } from '../lib/feeds'
import {
  applySettingsDraft, maskFeedUrl, sameSettings, SETTINGS_FIELDS, settingsDraft,
  type Settings, type SettingsDraft, type SettingsErrors, type SettingsField,
} from '../lib/settings'
import type { Feeds, FeedState } from './useFeeds'
import Modal from './Modal'
import { usePhone, when } from './ui'
import '../styles/settings.css'

const SAVE_DELAY = 600


export default function SettingsView({ state, feeds, onSaveSettings, onSaveFeeds, onSyncCatalogue, onExportBackup, onRestore, onReset }: {
  state: StudyState
  feeds: Feeds
  onSaveSettings: (settings: StudyState['settings']) => boolean
  onSaveFeeds: (urls: FeedUrls) => void
  onSyncCatalogue: () => Promise<string>
  /** Downloads the backup; in recovery mode the app exports the preserved raw record, not `state`. */
  onExportBackup: () => void
  onRestore: () => void
  onReset: () => void
}) {
  const profile = useAutosave(state.settings, onSaveSettings)
  const [confirmReset, setConfirmReset] = useState(false)
  const phone = usePhone()

  return <main className="page narrow settings-view">
    <h1 className="page-title">Nastavení</h1>
    {/* Phones show only a failure; "Změny ukládám hned" stays for screen readers. */}
    <p className={`page-sub ${profile.failed ? 'bad-text' : phone ? 'sr-only' : ''}`} role="status">
      {profile.failed ? 'Poslední změnu se nepodařilo uložit.' : 'Změny ukládám hned.'}
    </p>

    <section className="settings-section" aria-labelledby="set-profile">
      <h2 id="set-profile">Profil a zátěž</h2>
      <div className="settings-grid">
        <div className="field">
          <label htmlFor="s-name">Jméno</label>
          <input
            id="s-name"
            className={`input ${profile.errors.name ? 'invalid' : ''}`}
            autoComplete="given-name"
            maxLength={60}
            value={profile.draft.name}
            aria-invalid={!!profile.errors.name}
            aria-describedby={profile.errors.name ? 's-name-note' : undefined}
            onChange={e => profile.change('name', e.target.value)}
            onBlur={() => profile.flush('name')}
          />
          {profile.errors.name && <span className="error" id="s-name-note">{profile.errors.name}</span>}
        </div>
        <NumberField id="s-work" label="Práce" unit="h / týden" field="workHours" phone={phone} profile={profile} />
        <NumberField
          id="s-limit"
          label="Týdenní limit"
          unit="h / týden"
          field="weekBudget"
          placeholder="nenastaven"
          hint="Práce + škola. Bez limitu ti zátěž jen sečtu."
          phone={phone}
          profile={profile}
        />
        <NumberField id="s-lesson" label="Výuková hodina" unit="min" field="lessonMinutes" phone={phone} profile={profile} />
      </div>
    </section>

    {!phone && <section className="settings-section" aria-labelledby="set-plan">
      <h2 id="set-plan">Studijní plán</h2>
      <label className="check-card">
        <input
          type="checkbox"
          checked={state.settings.confirmedProgramme}
          onChange={e => profile.saveNow({ confirmedProgramme: e.target.checked })}
        />
        <span className="check-card-text">
          <strong>Na moje studium se vztahuje plán BIO 2018</strong>
          <span>Lékařská elektronika a bioinformatika · Bc. · FEL ČVUT</span>
        </span>
      </label>
    </section>}

    <section className="settings-section" aria-labelledby="set-cal">
      <h2 id="set-cal">Kalendáře</h2>
      {!phone && <p>Volitelné. Bez nich ti v přehledu nebudu ukazovat Dnes a Termíny.</p>}
      {(['timetable', 'deadlines'] as const).map(kind => <FeedField
        key={kind}
        kind={kind}
        saved={feeds.urls[kind] ?? ''}
        state={feeds[kind]}
        phone={phone}
        onSave={url => onSaveFeeds({ ...feeds.urls, [kind]: url })}
      />)}
      {!phone && <div className="note-line">
        <Info size={14} />
        <span>Odkazy obsahují tvůj osobní token. Nechávám je jen v tomto prohlížeči a do zálohy je nedávám.</span>
      </div>}
    </section>

    <CatalogueSection catalogue={state.catalogue} phone={phone} onSync={onSyncCatalogue} />

    <section className="settings-section" aria-labelledby="set-backup">
      <h2 id="set-backup">Záloha</h2>
      {!phone && <p>Odkazy na kalendáře do zálohy nedávám.</p>}
      <div className="button-row">
        <button type="button" className="btn" onClick={onExportBackup}>{phone ? 'Stáhnout zálohu' : 'Stáhnout zálohu (JSON)'}</button>
        <button type="button" className="btn" onClick={onRestore}>Obnovit ze zálohy</button>
      </div>
    </section>

    <section className="settings-section" aria-labelledby="set-reset">
      <h2 id="set-reset">Začít znovu</h2>
      {phone
        ? <button type="button" className="btn danger-outline settings-reset" onClick={() => setConfirmReset(true)}>Smazat všechna data…</button>
        : <div className="settings-row">
            <span>Smažu plán, výsledky i nastavení z tohoto prohlížeče.</span>
            <button type="button" className="btn danger-outline" onClick={() => setConfirmReset(true)}>Smazat všechna data…</button>
          </div>}
    </section>

    {confirmReset && <ResetDialog
      onExportBackup={onExportBackup}
      onCancel={() => setConfirmReset(false)}
      onReset={() => {
        profile.cancel()
        onReset()
      }}
    />}
  </main>
}

type Autosave = ReturnType<typeof useAutosave>

/**
 * The profile fields as typed text. Valid changes save on blur or after a short pause; invalid
 * ones show an error and wait. Settings that change underneath (undo, a restore) refresh the
 * fields the user is not in the middle of editing.
 */
function useAutosave(settings: Settings, save: (settings: Settings) => boolean) {
  const [draft, setDraft] = useState(() => settingsDraft(settings))
  const [errors, setErrors] = useState<SettingsErrors>({})
  const [failed, setFailed] = useState(false)
  const [seen, setSeen] = useState(settings)
  const latest = useRef({ settings, draft, save })
  const timer = useRef<number | undefined>(undefined)

  if (seen !== settings) {
    const before = settingsDraft(seen)
    const after = settingsDraft(settings)
    setSeen(settings)
    setDraft(current => {
      const next = { ...current }
      for (const field of SETTINGS_FIELDS) if (current[field] === before[field]) next[field] = after[field]
      return next
    })
  }

  useEffect(() => {
    latest.current = { settings, draft, save }
  })

  const commit = useCallback((next: SettingsDraft, extra: Partial<Settings> = {}) => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    const base = latest.current.settings
    const result = applySettingsDraft({ ...base, ...extra }, next)
    setErrors(result.errors)
    if (!sameSettings(result.settings, base)) {
      const saved = latest.current.save(result.settings)
      setFailed(!saved)
      // A second save before the next render must build on this one, not on stale props.
      if (saved) latest.current = { ...latest.current, settings: result.settings }
    }
    return result
  }, [])

  // Leaving the page within the pause still saves what was typed.
  useEffect(() => () => {
    if (timer.current !== undefined) commit(latest.current.draft)
  }, [commit])

  function change(field: SettingsField, value: string) {
    const next = { ...draft, [field]: value }
    setDraft(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => commit(next), SAVE_DELAY)
  }

  /** On blur: save now and show the value as it was stored ("22.5" → "22,5"). */
  function flush(field: SettingsField) {
    const result = commit(draft)
    if (!result.errors[field]) setDraft(current => ({ ...current, [field]: settingsDraft(result.settings)[field] }))
  }

  function saveNow(extra: Partial<Settings>) {
    commit(draft, extra)
  }

  function cancel() {
    window.clearTimeout(timer.current)
    timer.current = undefined
  }

  return { draft, errors, failed, change, flush, saveNow, cancel }
}

function NumberField({ id, label, unit, field, placeholder, hint, phone, profile }: {
  id: string
  label: string
  unit: string
  field: SettingsField
  placeholder?: string
  hint?: string
  /** Phones put the unit in the label ("Práce (h / týden)") and leave the field to the number. */
  phone: boolean
  profile: Autosave
}) {
  const error = profile.errors[field]
  const note = error ?? hint
  return <div className="field">
    <label htmlFor={id}>{phone ? `${label} (${unit})` : label}</label>
    <div className={`unit-input ${error ? 'invalid' : ''}`}>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={profile.draft[field]}
        aria-invalid={!!error}
        aria-describedby={note ? `${id}-note` : undefined}
        onChange={e => profile.change(field, e.target.value)}
        onBlur={() => profile.flush(field)}
      />
      {!phone && <span>{unit}</span>}
    </div>
    {note && <span className={error ? 'error' : 'hint'} id={`${id}-note`}>{note}</span>}
  </div>
}

const FEED_HELP: Record<FeedKind, string> = {
  timetable: 'V HUB FEL otevři svůj rozvrh, najdi export do kalendáře (iCal) a zkopíruj odkaz sem.',
  deadlines: 'V Moodlu otevři Kalendář → Exportovat kalendář → Získat URL kalendáře a zkopíruj ji sem.',
}

const FEED_PLACEHOLDER: Record<FeedKind, string> = {
  timetable: 'https://hub.fel.cvut.cz/…',
  deadlines: 'https://moodle.fel.cvut.cz/calendar/export_execute.php?…',
}

/**
 * One calendar link. A saved link shows masked until the field is focused, because it carries
 * a personal token. "Připojit" saves a new link, "Odpojit" removes the saved one.
 */
function FeedField({ kind, saved, state, phone, onSave }: {
  kind: FeedKind
  saved: string
  state?: FeedState
  /** Phones: the status goes under the field as one short line, and the help only until it is connected. */
  phone: boolean
  onSave: (url: string | undefined) => void
}) {
  const [draft, setDraft] = useState(saved)
  const [seen, setSeen] = useState(saved)
  const [focused, setFocused] = useState(false)
  const [problem, setProblem] = useState('')
  const id = `s-feed-${kind}`

  if (seen !== saved) {
    setSeen(saved)
    setDraft(current => (current.trim() === seen ? saved : current))
    setProblem('')
  }

  const dirty = draft.trim() !== saved
  const connected = !!saved && !dirty
  const feedError = connected ? feedUrlProblem(kind, saved) || (state?.status === 'error' ? state.error : '') : ''
  const error = problem || feedError

  function connect() {
    const url = draft.trim()
    if (!url || !dirty) return
    const found = feedUrlProblem(kind, url)
    setProblem(found)
    if (!found) onSave(url)
  }

  function disconnect() {
    setDraft('')
    setProblem('')
    onSave(undefined)
  }

  return <div className="feed-field">
    <div className="top">
      <label htmlFor={id} className="field-label">{FEED_LABELS[kind]}</label>
      {connected && !phone && <FeedStatus state={state} />}
    </div>
    <form className="row" noValidate onSubmit={e => { e.preventDefault(); connect() }}>
      <input
        id={id}
        className={`input mono ${error ? 'invalid' : ''}`}
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder={FEED_PLACEHOLDER[kind]}
        value={connected && !focused ? maskFeedUrl(saved) : draft}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={e => { setDraft(e.target.value); setProblem('') }}
      />
      {saved && (!dirty || !draft.trim())
        ? <button type="button" className="btn" onClick={disconnect}>Odpojit</button>
        : <button type="submit" className="btn" disabled={!draft.trim()}>Připojit</button>}
    </form>
    {connected && phone && <FeedStatus state={state} short />}
    {!(connected && phone) && <details>
      <summary>Kde odkaz najdu<ChevronDown size={13} /></summary>
      <p>{FEED_HELP[kind]}</p>
    </details>}
    {error && <p className="error" role="alert" id={`${id}-error`}>{error}</p>}
  </div>
}

/** short: the phone line under the field, "připojeno · dnes 7:02"; an error there is the alert below it. */
function FeedStatus({ state, short = false }: { state?: FeedState; short?: boolean }) {
  if (!state) return null
  if (state.status === 'loading') return <span className="feed-state muted">načítám…</span>
  if (state.status === 'error') return short ? null : <span className="feed-state bad-text"><AlertTriangle size={13} />odkaz nefunguje</span>
  if (short) return <span className="feed-state muted">připojeno · {when(state.fetchedAt)}</span>
  return <span className="feed-state ok-text"><Check size={13} />připojeno · načteno {when(state.fetchedAt)}</span>
}

function CatalogueSection({ catalogue, phone, onSync }: {
  catalogue: StudyState['catalogue']
  phone: boolean
  onSync: () => Promise<string>
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  async function sync() {
    setBusy(true)
    setMessage('')
    setFailure('')
    try {
      setMessage(await onSync())
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Aktualizace se nepodařila.')
    } finally {
      setBusy(false)
    }
  }

  const status = busy
    ? 'Aktualizuju katalog…'
    : catalogue ? `Aktualizuju jednou denně, naposledy ${when(catalogue.syncedAt)}` : 'Zatím neproběhla aktualizace'
  const shortStatus = busy ? 'Aktualizuju katalog…' : `Bílá kniha · ${catalogue ? when(catalogue.syncedAt) : 'zatím neaktualizováno'}`
  const action = busy
    ? <span className="spinner" aria-hidden="true" />
    : <button type="button" className="btn" onClick={sync}>Aktualizovat teď</button>

  return <section className="settings-section" aria-labelledby="set-cat">
    <h2 id="set-cat">Katalog předmětů</h2>
    {phone
      ? <div className="settings-source" aria-busy={busy}>
          <span role="status">{shortStatus}</span>
          {action}
        </div>
      : <div className="source-box" aria-busy={busy}>
          <div>
            <strong>Bílá kniha ČVUT</strong>
            <span role="status">{status}</span>
          </div>
          {action}
        </div>}
    {failure && <div className="alert offline" role="alert">
      <Info size={16} color="#5E6166" />
      <div>
        <strong>Katalog se mi nepodařilo aktualizovat.</strong>{' '}
        <span className="muted">
          {failure} {catalogue
            ? `Používám data uložená ${new Date(catalogue.syncedAt).toLocaleDateString('cs-CZ')}.`
            : 'Používám katalog, který je součástí aplikace.'}
        </span>
      </div>
      <button type="button" className="link-btn" onClick={sync}>Zkusit znovu</button>
    </div>}
    {message && <span className="hint">{message}</span>}
  </section>
}

function ResetDialog({ onExportBackup, onCancel, onReset }: {
  onExportBackup: () => void
  onCancel: () => void
  onReset: () => void
}) {
  const [error, setError] = useState('')
  const cancelRef = useRef<HTMLButtonElement>(null)

  // Runs after Modal has opened the dialog, so the safe choice gets the focus.
  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  function confirm() {
    setError('')
    try {
      onReset()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Data se nepodařilo smazat. Nic se nezměnilo.')
    }
  }

  return <Modal label="Smazat všechna data?" onClose={onCancel}>
    <div className="dialog-body">
      <h2>Smazat všechna data?</h2>
      <p>Smažu z tohoto prohlížeče plán, výsledky i nastavení. Vrátit to půjde jen ze zálohy.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <div className="dialog-actions">
      <button type="button" className="btn start" onClick={onExportBackup}>Stáhnout zálohu</button>
      <button type="button" className="btn" ref={cancelRef} onClick={onCancel}>Zrušit</button>
      <button type="button" className="btn danger" onClick={confirm}>Smazat všechno</button>
    </div>
  </Modal>
}
