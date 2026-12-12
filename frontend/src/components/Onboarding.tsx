import { useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import type { StudyState } from '../lib/model'
import { checkName, onboardingResult, type ImportMode } from '../lib/settings'
import { KOS_STEPS, PreviewBody, PreviewSource, PrivacyNote, UploadArea, useImportReader } from './ImportSteps'
import { Logo } from './ui'
import '../styles/settings.css'

/** The name a fresh study starts with (initialState); not something the user typed. */
const DEFAULT_NAME = 'Moje studium'

/**
 * First run: a name, then a KOS transcript (or a backup with results), then a check of what
 * was read. There is no skip; a study with enrollments never comes here.
 */
export default function Onboarding({ state, error, onName, onComplete }: {
  state: StudyState
  error: string
  onName: (name: string) => boolean
  onComplete: (imported: StudyState) => void
}) {
  const [step, setStep] = useState<'name' | 'upload'>('name')
  const [name, setName] = useState(state.settings.name === DEFAULT_NAME ? '' : state.settings.name)
  const [nameError, setNameError] = useState('')
  const [mode, setMode] = useState<ImportMode>('pdf')
  const reader = useImportReader(mode)
  const { preview } = reader

  function submitName(e: FormEvent) {
    e.preventDefault()
    const checked = checkName(name)
    if (checked.error !== undefined) {
      setNameError(checked.error)
      return
    }
    setNameError('')
    if (onName(checked.value)) setStep('upload')
  }

  function switchMode() {
    reader.reset()
    setMode(mode === 'pdf' ? 'backup' : 'pdf')
  }

  function confirm() {
    if (!preview) return
    try {
      onComplete(onboardingResult(state, preview, name))
    } catch (e) {
      reader.setError(e instanceof Error ? e.message : 'Import se nepodařilo uložit.')
    }
  }

  return <div className="onboarding ob">
    <header className="onboarding-top">
      <Logo />
      <span className="brand-word">semester</span>
    </header>

    <main className={`onboarding-main ${preview ? 'wide' : ''}`}>
      <Steps step={step === 'name' ? 1 : 2} />

      {step === 'name' && <>
        <div className="ob-title">
          <h1>Jak ti mám říkat?</h1>
          <p>Pak nahraješ výpis z KOSu a můžeš plánovat další semestry.</p>
        </div>
        {error && <div className="alert bad" role="alert">{error}</div>}
        <form className="ob-form" onSubmit={submitName} noValidate>
          <div className="field">
            <label htmlFor="ob-name">Jméno</label>
            <input
              id="ob-name"
              className={`input ${nameError ? 'invalid' : ''}`}
              autoComplete="given-name"
              autoFocus
              maxLength={60}
              value={name}
              aria-invalid={!!nameError}
              aria-describedby={nameError ? 'ob-name-error' : undefined}
              onChange={e => { setName(e.target.value); setNameError('') }}
            />
            {nameError && <span className="error" id="ob-name-error">{nameError}</span>}
          </div>
          <button type="submit" className="btn primary ob-cta">Pokračovat <ArrowRight size={16} /></button>
        </form>
      </>}

      {step === 'upload' && !preview && <>
        <div className="ob-title">
          <h1>{mode === 'pdf' ? 'Nahraj výpis z KOSu' : 'Obnov zálohu'}</h1>
          <p>{mode === 'pdf' ? KOS_STEPS : 'Vyber JSON zálohu, kterou sis stáhl v Nastavení. Musí obsahovat studijní výsledky.'}</p>
        </div>
        {error && <div className="alert bad" role="alert">{error}</div>}
        <UploadArea mode={mode} busy={reader.busy} onFile={reader.read} />
        {reader.error && <div className="error" role="alert">{reader.error}</div>}
        <PrivacyNote mode={mode} />
        <div className="onboarding-foot">
          <button type="button" className="ob-back" onClick={() => setStep('name')}>Zpět</button>
          <button type="button" className="link-btn" onClick={switchMode} disabled={reader.busy}>
            {mode === 'pdf' ? 'Mám zálohu (JSON) – obnovit' : 'Nahrát výpis z KOSu (PDF)'}
          </button>
        </div>
      </>}

      {step === 'upload' && preview && <>
        <div className="ob-title">
          <h1>Tohle jsem načetl. Sedí to?</h1>
          <p><PreviewSource preview={preview} fileName={reader.fileName} /></p>
        </div>
        {error && <div className="alert bad" role="alert">{error}</div>}
        <PreviewBody preview={preview} state={state} />
        {reader.error && <div className="error" role="alert">{reader.error}</div>}
        <div className="ob-actions">
          <button type="button" className="link-btn" onClick={reader.reset}>Nahrát jiný soubor</button>
          <button type="button" className="btn primary ob-cta" onClick={confirm}>Potvrdit a pokračovat <ArrowRight size={16} /></button>
        </div>
      </>}
    </main>
  </div>
}

function Steps({ step }: { step: 1 | 2 }) {
  return <div className="steps">
    <span className="ob-dashes" aria-hidden="true">
      <span className="dash on" />
      <span className={`dash ${step === 2 ? 'on' : ''}`} />
    </span>
    <span>Krok {step} ze 2</span>
  </div>
}
