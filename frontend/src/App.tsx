import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, Undo2, X } from 'lucide-react'
import { activePlan, completedCodes, earnedCredits, moveWarnings, plannedCredits, repeatingCodes, validateState, type Course, type Group, type StudyState } from './lib/model'
import { exportRaw, exportStudy, loadStudy, saveStudy, STORAGE_KEY } from './lib/storage'
import { initialState } from './lib/catalogue'
import { catalogueIsStale, describeChanges, fetchCatalogueUpdate, lookupCourse, syncCatalogue } from './lib/sources'
import { clearFeedUrls, FEEDS_KEY, saveFeedUrls, type FeedUrls } from './lib/feeds'
import { clearFiles as clearAdvisorFiles } from './lib/advisorFiles'
import type { IssueAction } from './lib/insights'
import { mustPlan, placeCourse } from './lib/plan'
import { DEFAULT_FILTERS, type CatalogueFilters, type CatalogueRole, type CatalogueSort } from './lib/catalog'
import Header, { type View } from './components/Header'
import Overview from './components/Overview'
import Onboarding from './components/Onboarding'
import ImportDialog from './components/ImportDialog'
import Modal from './components/Modal'
import { useFeeds } from './components/useFeeds'
import PlanView from './components/PlanView'
import ResultsView from './components/ResultsView'
import SettingsView from './components/SettingsView'

const ADVISOR_KEY = 'semester-v2-advisor'

// The heavier pieces load on demand: the course panel, the advisor (chat + rules) and the Katalog.
const CoursePanel = lazy(() => import('./components/CoursePanel'))
const AdvisorView = lazy(() => import('./components/AdvisorView'))
const CatalogView = lazy(() => import('./components/CatalogView'))

type Panel = { kind: 'course'; code: string } | { kind: 'add' } | null
type Dialog = { kind: 'import'; mode: 'pdf' | 'backup' } | { kind: 'variant' } | { kind: 'move'; code: string; target: string | null; warnings: string[] } | null

export default function App() {
  const [loaded] = useState(loadStudy)
  const [state, setState] = useState(loaded.state)
  const [view, setView] = useState<View>('overview')
  const [panel, setPanel] = useState<Panel>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  // Set by "Naplánovat" in Co řešit: the plan opens scrolled to the pool. Cleared on ordinary navigation.
  const [focusPool, setFocusPool] = useState(false)
  // The Katalog keeps its filters while the user moves between screens.
  const [catalogueFilters, setCatalogueFilters] = useState<CatalogueFilters>(DEFAULT_FILTERS)
  const [catalogueSort, setCatalogueSort] = useState<CatalogueSort>('relevance')
  const [error, setError] = useState(loaded.error)
  const [toast, setToast] = useState('')
  const [undo, setUndo] = useState<StudyState | null>(null)
  const [variantName, setVariantName] = useState('')
  const [feedVersion, setFeedVersion] = useState(0)
  const [advisorOpened, setAdvisorOpened] = useState(false)
  if (view === 'advisor' && !advisorOpened) setAdvisorOpened(true)
  const feeds = useFeeds(feedVersion)
  const diskSnapshot = useRef(loaded.raw)
  const recoveryRequired = useRef(Boolean(loaded.error))
  const stateRef = useRef(state)
  stateRef.current = state

  /**
   * Takes over what another tab saved, so two open tabs never fight over the same record. The undo
   * step goes away with it: it would roll back the other tab's change too.
   */
  function adoptFromDisk(): boolean {
    if (localStorage.getItem(STORAGE_KEY) === diskSnapshot.current) return true
    const fromDisk = loadStudy()
    if (fromDisk.error) {
      setError('Data se změnila v jiné kartě a nejdou načíst. Obnov stránku.')
      return false
    }
    // The other tab may have repaired unreadable data (restored a backup): leave recovery mode then.
    if (recoveryRequired.current) setError('')
    diskSnapshot.current = fromDisk.raw
    recoveryRequired.current = false
    stateRef.current = fromDisk.state
    setState(fromDisk.state)
    setUndo(null)
    return true
  }

  /** Before a write: if another tab saved in the meantime, load its data and let the user redo the change. */
  function changedElsewhere(): boolean {
    if (localStorage.getItem(STORAGE_KEY) === diskSnapshot.current) return false
    if (adoptFromDisk()) setError('Mezitím se data změnila v jiné kartě. Načetl jsem je, zopakuj prosím poslední úpravu.')
    return true
  }

  /** The single write path: validates, never overwrites another tab's newer data, keeps one undo step. */
  function commit(next: StudyState, message: string, recover = false): boolean {
    try {
      if (recoveryRequired.current && !recover) throw new Error('Nejprve obnov data ze zálohy nebo nahraj výpis.')
      if (!recover && changedElsewhere()) return false
      next = { ...next, updatedAt: new Date().toISOString() }
      validateState(next)
      saveStudy(next)
      diskSnapshot.current = localStorage.getItem(STORAGE_KEY)
      // In recovery mode the in-memory state is only a blank placeholder: never offer it as undo.
      setUndo(recoveryRequired.current ? null : stateRef.current)
      recoveryRequired.current = false
      stateRef.current = next
      setState(next)
      setToast(message)
      setError('')
      return true
    } catch (e) {
      setError(e instanceof Error ? `Změna nebyla uložena: ${e.message}` : 'Změnu se nepodařilo uložit. Stáhni zálohu a zkus to znovu.')
      return false
    }
  }

  function undoLast() {
    if (!undo || changedElsewhere()) return
    try {
      saveStudy(undo)
      diskSnapshot.current = localStorage.getItem(STORAGE_KEY)
      stateRef.current = undo
      setState(undo)
      setUndo(null)
      setToast('Poslední změna vrácena.')
    } catch {
      setError('Změnu se nepodařilo vrátit.')
    }
  }

  // Course data comes from Bílá kniha through /api (lib/sources.ts). It refreshes on its own once a day;
  // only catalogue fields change, and the change can be undone like any other.
  const syncing = useRef(false)
  async function syncCatalogueNow(manual: boolean): Promise<string> {
    if (syncing.current) return 'Aktualizace už běží.'
    syncing.current = true
    try {
      const update = await fetchCatalogueUpdate(stateRef.current, manual)
      // The automatic refresh steps aside if another tab saved meanwhile (most likely its own refresh).
      if (!manual && localStorage.getItem(STORAGE_KEY) !== diskSnapshot.current) {
        adoptFromDisk()
        return ''
      }
      const { state: next, changes } = syncCatalogue(stateRef.current, update.plan, update.extra, { generatedAt: update.generatedAt, syncedAt: new Date().toISOString() })
      const message = changes.length ? `Předměty aktualizovány z Bílé knihy: ${describeChanges(changes)}.` : 'Předměty odpovídají Bílé knize.'
      if (!commit(next, changes.length || manual ? message : '')) throw new Error('Aktualizaci se nepodařilo uložit.')
      return message
    } finally {
      syncing.current = false
    }
  }

  const hasStudy = state.enrollments.length > 0
  useEffect(() => {
    if (!hasStudy || recoveryRequired.current || !catalogueIsStale(stateRef.current)) return
    syncCatalogueNow(false).catch(e => console.warn('Catalogue sync skipped:', e))
  }, [hasStudy]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 6000)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => {
    // Another tab saved: follow it quietly (the daily catalogue refresh alone writes once a day).
    // key === null means that tab cleared the whole storage.
    const listener = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return
      if (event.key === STORAGE_KEY || event.key === null) adoptFromDisk()
      if (event.key === FEEDS_KEY || event.key === null) setFeedVersion(v => v + 1)
    }
    window.addEventListener('storage', listener)
    return () => window.removeEventListener('storage', listener)
  }, [])

  // WebMCP tools for browser agents, where the standard exists. Read-only except opening a detail.
  useEffect(() => {
    const context = (document as Document & { modelContext?: { registerTool: (tool: Record<string, unknown>, options: { signal: AbortSignal }) => void | Promise<void> } }).modelContext
    if (!context?.registerTool) return
    const lifecycle = new AbortController()
    const register = (tool: Record<string, unknown>) => {
      try { void Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(() => {}) } catch { /* not available in every browser */ }
    }
    register({
      name: 'get_study_overview', title: 'Přehled studia',
      description: 'Read credit progress, repeated courses and current planned semester totals from this browser.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: (input: unknown) => {
        if (!input || typeof input !== 'object' || Object.keys(input).length) throw new Error('Nástroj nepřijímá parametry.')
        const s = stateRef.current
        return { earnedCredits: earnedCredits(s), targetCredits: s.settings.targetCredits, plannedCredits: plannedCredits(s), repeatingCourses: [...repeatingCodes(s)], plan: activePlan(s).name }
      },
    })
    register({
      name: 'open_course_detail', title: 'Otevřít detail předmětu',
      description: 'Open a course detail panel for an existing course code. Does not change results or the plan.',
      inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'], additionalProperties: false },
      annotations: { readOnlyHint: false, untrustedContentHint: true },
      execute: (input: unknown) => {
        const p = input as { code?: string }
        if (!p || typeof p.code !== 'string' || Object.keys(p).length !== 1 || !stateRef.current.courses.some(c => c.code === p.code)) throw new Error('Předmět nebyl nalezen.')
        setPanel({ kind: 'course', code: p.code })
        return { status: 'detail_opened', code: p.code }
      },
    })
    return () => lifecycle.abort()
  }, [])

  // ---- Plan and course actions ----

  function applyMove(code: string, target: string | null) {
    const current = stateRef.current
    if (completedCodes(current).has(code)) return
    commit(placeCourse(current, code, target), target ? 'Předmět přesunut.' : 'Předmět vrácen do zásobníku.')
    setDialog(null)
  }

  function move(code: string, target: string | null) {
    const current = stateRef.current
    if (completedCodes(current).has(code)) return
    const warnings = moveWarnings(current, code, target)
    if (warnings.length) setDialog({ kind: 'move', code, target, warnings })
    else applyMove(code, target)
  }

  /** Saves a course; a new one goes to Vybrané unless it is compulsory, a repeat, or `star` is false. */
  function saveCourse(course: Course, star = true): boolean {
    const current = stateRef.current
    const exists = current.courses.some(c => c.code === course.code)
    // A new course that is neither compulsory nor a repeat would not show in the pool unstarred.
    const added = star && course.starred === undefined && !mustPlan(course, repeatingCodes(current)) ? { ...course, starred: true } : course
    return commit({ ...current, courses: exists ? current.courses.map(c => (c.code === course.code ? course : c)) : [...current.courses, added] }, exists ? 'Předmět uložen.' : 'Předmět přidán do zásobníku.')
  }

  function removeCourse(code: string) {
    const current = stateRef.current
    if (current.enrollments.some(e => e.code === code)) {
      setError('Předmět s výsledky z KOSu odebrat nejde.')
      return
    }
    const plans = current.plans.map(p => {
      const placements = { ...p.placements }
      delete placements[code]
      return { ...p, placements }
    })
    if (commit({ ...current, courses: current.courses.filter(c => c.code !== code), plans }, 'Předmět odebrán.')) setPanel(null)
  }

  /** Vybrané: a course the study lacks is looked up in Bílá kniha and added starred. */
  async function toggleStar(code: string) {
    const current = stateRef.current
    const existing = current.courses.find(c => c.code === code)
    if (existing) {
      const starred = !existing.starred
      commit({ ...current, courses: current.courses.map(c => (c.code === code ? { ...c, starred } : c)) }, starred ? 'Přidáno do Vybraných.' : 'Odebráno z Vybraných.')
      return
    }
    try {
      const { course } = await lookupCourse(code)
      commit({ ...stateRef.current, courses: [...stateRef.current.courses, { ...course, starred: true }] }, 'Přidáno do Vybraných.')
    } catch (e) {
      setError(`Předmět ${code} se nepodařilo přidat.${e instanceof Error && e.message ? ` ${e.message}` : ''}`)
    }
  }

  /** From the Katalog: the course is looked up first if the study lacks it. */
  async function addFromCatalogueToPlan(code: string, semester: string) {
    try {
      await addToPlan(code, semester)
    } catch (e) {
      setError(`Předmět ${code} se nepodařilo přidat.${e instanceof Error && e.message ? ` ${e.message}` : ''}`)
    }
  }

  /** Opens the Katalog, filtered to one group's courses when given ("Vybrat předmět"). */
  function browseCatalogue(group?: Group) {
    if (group) {
      const role: CatalogueRole = group === 'electiveCore' || group === 'programming' || group === 'introduction' ? group : group === 'other' ? 'V' : 'P'
      setCatalogueFilters({ ...DEFAULT_FILTERS, scope: 'plan', roles: [role] })
    }
    setView('catalog')
  }

  async function addToPlan(code: string, semester: string) {
    if (!stateRef.current.courses.some(c => c.code === code)) {
      const { course } = await lookupCourse(code)
      if (!saveCourse(course, false)) return
    }
    move(code, semester)
  }

  function createVariant(e: FormEvent) {
    e.preventDefault()
    const current = stateRef.current
    const id = crypto.randomUUID()
    if (commit({ ...current, plans: [...current.plans, { id, name: variantName.trim(), placements: { ...activePlan(current).placements } }], activePlanId: id }, 'Nová varianta vytvořena.')) setDialog(null)
  }

  function issueAction(action: IssueAction) {
    if (action.to === 'course') setPanel({ kind: 'course', code: action.code })
    else if (action.to === 'settings') setView('settings')
    else if (action.to === 'catalogue') browseCatalogue(action.group)
    else {
      setFocusPool(action.to === 'pool')
      setView('plan')
    }
  }

  function saveFeeds(urls: FeedUrls) {
    saveFeedUrls(urls)
    setFeedVersion(v => v + 1)
  }

  function resetStudy() {
    if (!recoveryRequired.current && localStorage.getItem(STORAGE_KEY) !== diskSnapshot.current) {
      adoptFromDisk()
      throw new Error('Mezitím se data změnila v jiné kartě. Načetl jsem je, zkus reset znovu.')
    }
    const fresh = initialState()
    try {
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem(ADVISOR_KEY)
      void clearAdvisorFiles()
      clearFeedUrls()
    } catch {
      throw new Error('Data se nepodařilo smazat. Zkontroluj, zda prohlížeč povoluje ukládání, a zkus to znovu.')
    }
    setFeedVersion(v => v + 1)
    diskSnapshot.current = null
    recoveryRequired.current = false
    stateRef.current = fresh
    setState(fresh)
    setUndo(null)
    setToast('')
    setError('')
    setPanel(null)
    setDialog(null)
    setView('overview')
  }

  if (!state.enrollments.length && !recoveryRequired.current) {
    return <Onboarding
      state={state}
      error={error}
      onName={(name: string) => commit({ ...state, settings: { ...state.settings, name } }, '')}
      onComplete={(imported: StudyState) => {
        if (commit(imported, 'Studijní data importována.')) {
          setUndo(null)
          setView('overview')
        }
      }}
    />
  }

  return <>
    <Header view={view} name={state.settings.name} importedAt={state.official.importedAt} onView={v => { setFocusPool(false); setView(v) }} onImport={() => setDialog({ kind: 'import', mode: 'pdf' })} />
    {error && <div className="error-bar" role="alert"><AlertCircle size={16} aria-hidden="true" /><span>{error}</span><button type="button" className="icon-btn" aria-label="Zavřít" onClick={() => setError('')}><X size={16} /></button></div>}
    <Suspense fallback={<main className="page"><span className="spinner" /></main>}>
      {view === 'overview' && <Overview state={state} feeds={feeds} onAction={issueAction} onCourse={code => setPanel({ kind: 'course', code })} onOpenPlan={() => setView('plan')} onSettings={() => setView('settings')} />}
      {view === 'plan' && <PlanView
        state={state}
        focusPool={focusPool}
        onMove={move}
        onCourse={(code: string) => setPanel({ kind: 'course', code })}
        onAdd={() => setPanel({ kind: 'add' })}
        onBrowse={browseCatalogue}
        onStar={toggleStar}
        onSwitchPlan={(id: string) => commit({ ...stateRef.current, activePlanId: id }, 'Varianta přepnuta.')}
        onNewVariant={() => { setVariantName(`${activePlan(state).name} – varianta`); setDialog({ kind: 'variant' }) }}
        onSettings={() => setView('settings')}
      />}
      {view === 'catalog' && <CatalogView
        state={state}
        filters={catalogueFilters}
        sort={catalogueSort}
        onFilters={setCatalogueFilters}
        onSort={setCatalogueSort}
        onCourse={(code: string) => setPanel({ kind: 'course', code })}
        onStar={toggleStar}
        onAddToPlan={addFromCatalogueToPlan}
      />}
      {view === 'results' && <ResultsView state={state} onImport={() => setDialog({ kind: 'import', mode: 'pdf' })} onCourse={(code: string) => setPanel({ kind: 'course', code })} />}
      {/* Once opened, the advisor stays mounted (hidden) so switching tabs does not cut off an answer. */}
      {advisorOpened && <div hidden={view !== 'advisor'}><AdvisorView state={state} onAddToPlan={addToPlan} /></div>}
      {view === 'settings' && <SettingsView
        state={state}
        feeds={feeds}
        onSaveSettings={(settings: StudyState['settings']) => commit({ ...stateRef.current, settings }, '')}
        onSaveFeeds={saveFeeds}
        onSyncCatalogue={() => syncCatalogueNow(true)}
        onRestore={() => setDialog({ kind: 'import', mode: 'backup' })}
        onExportBackup={() => {
          // In recovery mode the readable state is a placeholder; download the stored record as is.
          if (recoveryRequired.current) { if (!exportRaw()) setError('Uložená data nejsou k dispozici.') }
          else exportStudy(stateRef.current)
        }}
        onReset={resetStudy}
      />}
    </Suspense>
    {/* A separate boundary, so loading the panel the first time does not blank the page behind it. */}
    <Suspense fallback={null}>
      {panel && <CoursePanel
        key={panel.kind === 'course' ? panel.code : 'add'}
        state={state}
        code={panel.kind === 'course' ? panel.code : null}
        feeds={feeds}
        onClose={() => setPanel(null)}
        onSave={saveCourse}
        onMove={move}
        onRemove={removeCourse}
      />}
    </Suspense>

    {dialog?.kind === 'import' && <ImportDialog
      state={state}
      mode={dialog.mode}
      onClose={() => setDialog(null)}
      onApply={(next: StudyState, kind?: string) => { if (commit(next, kind === 'backup' ? 'Záloha obnovena.' : kind === 'legacy' ? 'Původní plán načten.' : 'Výpis nahrán.', recoveryRequired.current)) setDialog(null) }}
    />}

    {dialog?.kind === 'variant' && <Modal label="Nová varianta plánu" onClose={() => setDialog(null)}>
      <form onSubmit={createVariant}>
        <div className="dialog-body">
          <h2>Nová varianta plánu</h2>
          <p>Zkopíruje aktuální rozložení. Výsledky studia jsou společné všem variantám.</p>
          <div className="field"><label htmlFor="variant-name">Název</label><input id="variant-name" className="input" required maxLength={60} value={variantName} onChange={e => setVariantName(e.target.value)} autoFocus /></div>
        </div>
        <div className="dialog-actions"><button type="button" className="btn" onClick={() => setDialog(null)}>Zrušit</button><button className="btn primary">Vytvořit</button></div>
      </form>
    </Modal>}

    {dialog?.kind === 'move' && <Modal label="Přesun vyžaduje pozornost" onClose={() => setDialog(null)}>
      <div className="dialog-body">
        <h2>Přesun vyžaduje pozornost</h2>
        {dialog.warnings.map(w => <p key={w}>{w}</p>)}
      </div>
      <div className="dialog-actions"><button type="button" className="btn" onClick={() => setDialog(null)}>Zrušit</button><button type="button" className="btn primary" onClick={() => applyMove(dialog.code, dialog.target)}>Přesto přesunout</button></div>
    </Modal>}

    {toast && <div className="toast" role="status"><span>{toast}</span>{undo && <button type="button" onClick={undoLast}><Undo2 size={14} />Zpět</button>}</div>}
  </>
}
