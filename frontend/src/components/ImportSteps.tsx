// The parts the first-run onboarding (steps 2 and 3) and the import dialog share: reading a
// file, the upload area, the privacy line and the preview of what was read.

import { useId, useState, type DragEvent } from 'react'
import { Info, Upload } from 'lucide-react'
import { importPlanEffect, type ImportPreview } from '../lib/imports'
import { semesterLabel, type StudyState } from '../lib/model'
import { plural } from '../lib/insights'
import { readImport } from '../lib/readFile'
import { fromDate } from '../lib/results'
import {
  importFileProblem, previewSemesters, previewStats, semesterCreditsText, uncheckedCredits, type ImportMode,
} from '../lib/settings'
import { fmt2 } from './ui'
import '../styles/settings.css'

export const KOS_STEPS = 'V KOSu otevři Studijní výsledky → Tisk studijních výsledků → Česky a stažené PDF nahraj sem.'

/** Reads one file into a preview. Nothing is saved until the caller merges the preview. */
export function useImportReader(mode: ImportMode) {
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function read(file: File) {
    const problem = importFileProblem(file.name, mode)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError('')
    setPreview(null)
    try {
      setPreview(await readImport(file))
      setFileName(file.name)
    } catch (e) {
      // A TypeError comes from the browser lacking something pdf.js needs, not from the file:
      // our own parser throws plain Errors with Czech messages.
      setError(e instanceof TypeError
        ? `Tenhle prohlížeč PDF nepřečte (${e.message}). Aktualizuj ho, nebo zkus Chrome.`
        : e instanceof Error ? e.message : 'Soubor se mi nepodařilo přečíst.')
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setPreview(null)
    setFileName('')
    setError('')
  }

  return { preview, fileName, error, busy, read, reset, setError }
}

export function UploadArea({ mode, busy, onFile }: {
  mode: ImportMode
  busy: boolean
  onFile: (file: File) => void
}) {
  const [over, setOver] = useState(false)
  const id = useId()

  function drop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (file && !busy) onFile(file)
  }

  return <label
    htmlFor={id}
    className={`drop-area upload-area ${over ? 'over' : ''}`}
    aria-busy={busy}
    onDragOver={e => { e.preventDefault(); setOver(true) }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
    onDrop={drop}
  >
    <span className="drop-icon">{busy ? <span className="spinner" /> : <Upload size={18} />}</span>
    <strong>{busy ? 'Čtu soubor…' : mode === 'pdf' ? 'Přetáhni PDF sem' : 'Přetáhni zálohu (JSON) sem'}</strong>
    {!busy && <span>nebo <span className="pick">vyber soubor</span></span>}
    <input
      id={id}
      type="file"
      className="sr-only"
      accept={mode === 'pdf' ? 'application/pdf,.pdf' : 'application/json,.json'}
      disabled={busy}
      onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) onFile(file)
      }}
    />
  </label>
}

export function PrivacyNote({ mode }: { mode: ImportMode }) {
  return <div className="note-line">
    <Info size={14} />
    <span>{mode === 'pdf'
      ? 'PDF zpracuju jen v tvém prohlížeči. Rodné číslo ani jiné osobní údaje z něj neukládám.'
      : 'Zálohu čtu jen v tvém prohlížeči a nikam ji neposílám.'}</span>
  </div>
}

/** "vysledky.pdf · Lékařská elektronika a bioinformatika, Bc." under the preview heading. */
export function PreviewSource({ preview, fileName }: { preview: ImportPreview; fileName: string }) {
  const detail = preview.backup
    ? `záloha ${fromDate(preview.backup.updatedAt)} · ${preview.backup.settings.name}`
    : preview.kind === 'legacy'
      ? 'plán z původního Semester Planneru'
      : 'Lékařská elektronika a bioinformatika, Bc.'
  return <><span className="mono preview-file">{fileName}</span> · {detail}</>
}

/**
 * The numbers and the per-semester table of what was read. `compact` is the import dialog's
 * form (States "Import z KOSu"): one summary line instead of the four numbers, no table head.
 */
export function PreviewBody({ preview, state, compact = false }: { preview: ImportPreview; state?: StudyState; compact?: boolean }) {
  if (preview.kind === 'legacy') {
    const placed = Object.values(preview.placements ?? {}).filter(Boolean).length
    return <div className="import-preview">
      <dl className="preview-stats">
        <div><dt>Předměty</dt><dd>{preview.courses.length}</dd></div>
        <div><dt>Zařazené</dt><dd>{placed}</dd></div>
      </dl>
    </div>
  }

  const stats = previewStats(preview)
  const rows = previewSemesters(preview)
  return <div className={`import-preview ${compact ? 'compact' : ''}`}>
    {compact
      ? <p className="preview-summary">{stats.credits} kr. · {stats.enrollments} {plural(stats.enrollments, 'zápis', 'zápisy', 'zápisů')} · vážený průměr {fmt2(stats.weightedAverage)}</p>
      : <dl className="preview-stats">
      <div><dt>Kredity</dt><dd>{stats.credits}</dd></div>
      <div><dt>Zápisy</dt><dd>{stats.enrollments}</dd></div>
      <div><dt>Vážený průměr</dt><dd>{fmt2(stats.weightedAverage)}</dd></div>
      <div><dt>Průměr</dt><dd>{fmt2(stats.average)}</dd></div>
    </dl>}
    {rows.length ? <div className="table-wrap">
      <table className="t preview-semesters">
        {!compact && <thead>
          <tr>
            <th scope="col">Semestr</th>
            <th scope="col" className="r">Předměty</th>
            <th scope="col" className="r">Kredity</th>
          </tr>
        </thead>}
        <tbody>
          {rows.map(row => <tr key={row.id}>
            <th scope="row">{row.label}</th>
            <td className="r num">{compact ? `${row.courses} ${plural(row.courses, 'předmět', 'předměty', 'předmětů')}` : row.courses}</td>
            <td className="r num">{semesterCreditsText(row)}</td>
          </tr>)}
        </tbody>
      </table>
    </div> : <span className="hint">Nejsou tu žádné studijní výsledky.</span>}
    {uncheckedCredits(preview) && <span className="hint">Výpis nemá souhrn kreditů, takže ho nemám s čím porovnat. Zkontroluj součty sám.</span>}
    {state && <PlanEffectNote state={state} preview={preview} compact={compact} />}
  </div>
}

/** What the import does to the plan: KOS enrollments go in, existing plans are never overwritten. */
function PlanEffectNote({ state, preview, compact }: { state: StudyState; preview: ImportPreview; compact: boolean }) {
  const effect = importPlanEffect(state, preview)
  const bySemester = new Map<string, number>()
  for (const sem of Object.values(effect.placements)) bySemester.set(sem, (bySemester.get(sem) ?? 0) + 1)
  const list = [...bySemester.entries()].sort().map(([sem, n]) => `${semesterLabel(sem)}: ${n}`).join(', ')
  const text = effect.kind === 'none'
    ? list ? `Zápisy z KOSu (${list}) už v plánu máš.` : null
    : effect.kind === 'fill'
      ? `Zápisy z KOSu (${list}) doplním do plánu.`
      : `Zápisy z KOSu (${list}) dám do nové varianty plánu „${effect.name}“ a přepnu na ni. Tvoje dosavadní plány zůstanou beze změny.`
  if (!text) return null
  return compact ? <p className="plan-effect"><Info size={16} aria-hidden="true" /><span>{text}</span></p> : <span className="hint">{text}</span>
}
