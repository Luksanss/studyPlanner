import { useState } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import type { ImportPreview } from '../lib/imports'
import type { StudyState } from '../lib/model'
import { plural } from '../lib/insights'
import { currentHistory, mergeWithResults, type ImportMode } from '../lib/settings'
import Modal from './Modal'
import { KOS_STEPS, PreviewBody, PreviewSource, PrivacyNote, UploadArea, useImportReader } from './ImportSteps'
import '../styles/settings.css'

/**
 * A new KOS transcript (from the header) or a backup restore (from settings). Shows what was
 * read and saves nothing until the user confirms; the app commits the merged result. The user
 * can switch between PDF and backup inside the dialog, so onApply also says what was applied.
 */
export default function ImportDialog({ state, mode: initialMode = 'pdf', onClose, onApply }: {
  state: StudyState
  mode?: ImportMode
  onClose: () => void
  onApply: (next: StudyState, kind: ImportPreview['kind']) => void
}) {
  const [mode, setMode] = useState<ImportMode>(initialMode)
  const reader = useImportReader(mode)
  const { preview } = reader
  const title = mode === 'pdf' ? 'Nahrát nový výpis z KOSu' : 'Obnovit ze zálohy'
  const now = currentHistory(state)

  function apply() {
    if (!preview) return
    try {
      onApply(mergeWithResults(state, preview), preview.kind)
    } catch (e) {
      reader.setError(e instanceof Error ? e.message : 'Import se nepodařilo uložit.')
    }
  }

  function switchMode() {
    reader.reset()
    setMode(mode === 'pdf' ? 'backup' : 'pdf')
  }

  return <Modal label={title} onClose={onClose} wide>
    <div className="dialog-body import-dialog">
      <h2>{preview ? 'Tohle jsem načetl. Sedí to?' : title}</h2>

      {!preview && <>
        <p>{mode === 'pdf' ? KOS_STEPS : 'Vyber JSON zálohu, kterou sis stáhl v Nastavení.'}</p>
        <UploadArea mode={mode} busy={reader.busy} onFile={reader.read} />
        <PrivacyNote mode={mode} />
        {mode === 'pdf'
          ? <div className="note-line"><Info size={14} /><span>Nový výpis nahradí historii studia z minulého výpisu. Plány, poznámky a nastavení zůstanou.</span></div>
          : <ReplaceWarning />}
      </>}

      {preview && <>
        <p><PreviewSource preview={preview} fileName={reader.fileName} /></p>
        <PreviewBody preview={preview} state={state} />
        {preview.kind === 'results' && <span className="hint">
          Teď tu máš {now.credits} kr. a {now.enrollments} {plural(now.enrollments, 'zápis', 'zápisy', 'zápisů')}. Po potvrzení platí nový výpis.
        </span>}
        {preview.kind === 'backup' && <ReplaceWarning />}
        {preview.kind === 'legacy' && <>
          <span className="hint">Předměty a jejich zařazení přidám do aktivní varianty plánu. Výsledky studia zůstanou.</span>
          {preview.notes.map(note => <span className="hint" key={note}>{note}</span>)}
        </>}
      </>}

      {reader.error && <p className="error" role="alert">{reader.error}</p>}
    </div>

    <div className="dialog-actions">
      {preview ? <>
        <button type="button" className="link-btn start" onClick={reader.reset}>Nahrát jiný soubor</button>
        <button type="button" className="btn" onClick={onClose}>Zrušit</button>
        <button type="button" className="btn primary" onClick={apply}>
          {preview.kind === 'backup' ? 'Obnovit zálohu' : preview.kind === 'legacy' ? 'Přidat do plánu' : 'Nahrát výpis'}
        </button>
      </> : <>
        <button type="button" className="link-btn start" onClick={switchMode} disabled={reader.busy}>
          {mode === 'pdf' ? 'Mám zálohu (JSON) – obnovit' : 'Nahrát výpis z KOSu (PDF)'}
        </button>
        <button type="button" className="btn" onClick={onClose}>Zavřít</button>
      </>}
    </div>
  </Modal>
}

function ReplaceWarning() {
  return <div className="alert warn">
    <AlertTriangle size={16} color="#B34A0A" />
    <div>Záloha nahradí všechno v tomto prohlížeči: výsledky, plány, poznámky i nastavení. Odkazy na kalendáře zůstanou.</div>
  </div>
}
