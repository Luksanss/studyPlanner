import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, CircleHelp, Copy, Info, Laptop, X } from 'lucide-react'
import Modal from './Modal'
import '../styles/guide.css'

/**
 * "Spuštění na tvém počítači": how to run the advisor through one's own Claude Code (the design's
 * SetupGuide, MSetupGuide and States "Poradce · návod" boards). An intro, then six steps: Node.js,
 * Claude Code and its login, the app's code, its packages, `npm run dev`, and the switch in
 * Poradce. The design draws steps 2, 5 and 6; 1, 3 and 4 follow their pattern.
 *
 * The commands use ~/studyPlanner on purpose, where the drawn step 5 says only `npm run dev`:
 * step 6 promises "next time step 5 is enough", and a new Terminal opens in the home folder.
 */

export const GUIDE_STEPS = 6

/** Where the dialog opens for a known problem: the login, or the dev server that is not running. */
export const GUIDE_STEP = { intro: 0, login: 2, start: 5, connect: 6 } as const

const REPO = 'https://github.com/Luksanss/studyPlanner.git'
const APP_DIR = '~/studyPlanner/frontend'

export default function SetupGuide({ start = 0, onClose, onConnect }: {
  start?: number
  onClose: () => void
  /** Turns Poradce to this computer. Absent where that makes no sense (a phone, the dev server's own page). */
  onConnect?: () => void
}) {
  const [step, setStep] = useState(() => Math.min(Math.max(0, Math.round(start)), GUIDE_STEPS))
  const headingRef = useRef<HTMLHeadingElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const firstRender = useRef(true)

  // A new step starts at its top and is read from its heading, not from the button that led there.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    bodyRef.current?.scrollTo?.({ top: 0 })
    headingRef.current?.focus({ preventScroll: true })
  }, [step])

  const content = STEPS[step]
  const last = step === GUIDE_STEPS

  function next() {
    if (!last) return setStep(step + 1)
    onClose()
    onConnect?.()
  }

  return <Modal label="Spuštění poradce na tvém počítači" onClose={onClose} className="guide">
    <div className="guide-scroll" ref={bodyRef}>
      <div className="guide-top">
        <span>Spuštění na tvém počítači</span>
        <button type="button" className="icon-btn" aria-label="Zavřít návod" onClick={onClose}><X size={16} /></button>
      </div>

      {step > 0 && <div className="guide-progress">
        <span className="guide-bar" aria-hidden="true">
          {Array.from({ length: GUIDE_STEPS }, (_, i) => <span key={i} className={i < step ? 'on' : ''} />)}
        </span>
        <span>Krok {step} z {GUIDE_STEPS}</span>
      </div>}

      {/* Keyed by step, so a command's "Zkopírováno" never carries over to the next step's command. */}
      <div className="guide-body" key={step}>
        <h2 ref={headingRef} tabIndex={-1}>{step > 0 && <span className="guide-num">{step}</span>}{content.title}</h2>
        {content.body}
      </div>

      {step >= GUIDE_STEP.start && <Trouble />}
    </div>

    <div className="guide-foot">
      {step > 0 && <button type="button" className="btn" onClick={() => setStep(step - 1)}>Zpět</button>}
      <button type="button" className="btn primary" onClick={next}>
        {step === 0 ? 'Začít' : !last ? 'Další' : onConnect ? <><Laptop size={15} />Použít Claude Code na tomto počítači</> : 'Hotovo'}
      </button>
    </div>
  </Modal>
}

// ---- The steps ------------------------------------------------------------------------------

const STEPS: { title: string; body: ReactNode }[] = [
  {
    title: 'Poradce na vlastním počítači',
    body: <>
      <p>Poradce odpovídá přes tvůj vlastní Claude Code: běží u tebe a platí se z tvého předplatného Claude. Web jen pošle dotaz na program, který si spustíš na svém počítači.</p>
      <div className="guide-needs">
        <span className="guide-label">Co potřebuješ</span>
        <ul>
          <li><Check size={14} />Mac nebo Linux</li>
          <li><Check size={14} />Chrome (nebo Edge)</li>
          <li><Check size={14} />placený účet Claude (Pro, Max nebo Team)</li>
        </ul>
      </div>
      <p className="guide-note"><Info size={14} /><span>Výsledky a plán máš jen ve svém prohlížeči. Poradci je posílá tvůj Claude Code přímo do Anthropicu, majitel webu je nevidí.</span></p>
    </>,
  },
  {
    title: 'Nainstaluj Node.js',
    body: <>
      <p>Aplikace běží v Node.js. Stáhni z <a href="https://nodejs.org/" target="_blank" rel="noreferrer">nodejs.org</a> instalátor verze LTS a nainstaluj ho.</p>
      <p>Jestli Node.js už máš, stačí verze 22.13 nebo novější. Zjistíš ji v Terminálu:</p>
      <Command text="node -v" />
    </>,
  },
  {
    title: 'Nainstaluj Claude Code a přihlas se',
    body: <>
      <p>Otevři Terminál a spusť:</p>
      <Command text="curl -fsSL https://claude.ai/install.sh | bash" />
      <p>Pak se přihlas svým účtem Claude. Otevře se prohlížeč a na konci vložíš kód zpátky do terminálu:</p>
      <Command text="claude auth login" />
    </>,
  },
  {
    title: 'Stáhni aplikaci',
    body: <>
      <p>Stáhni si kód aplikace do domovské složky:</p>
      <Command text={`cd ~ && git clone ${REPO}`} />
      <p>Když Mac nabídne doinstalovat vývojářské nástroje, potvrď to a příkaz spusť znovu.</p>
    </>,
  },
  {
    title: 'Nainstaluj ji',
    body: <>
      <Command text={`cd ${APP_DIR} && npm ci`} />
      <p>Stáhne knihovny, které aplikace potřebuje. Trvá to asi minutu.</p>
    </>,
  },
  {
    title: 'Spusť ji',
    body: <>
      <Command text={`cd ${APP_DIR} && npm run dev`} />
      <p>Až uvidíš <code>Local: http://127.0.0.1:5173/</code>, běží. Terminál nech otevřený, zavřením se poradce vypne.</p>
    </>,
  },
  {
    title: 'Zapni Poradce na webu',
    body: <>
      <p>Klikni na <strong>Použít Claude Code na tomto počítači</strong>. Chrome se zeptá, jestli web smí přistupovat k aplikacím na tomto zařízení; klikni na <strong>Povolit</strong>.</p>
      <p>Pod polem pro zprávu se objeví „Odpovídá Claude Code na tomhle počítači“.</p>
      <p className="guide-done"><Check size={14} />Příště stačí krok 5. Volbu si pamatuju.</p>
    </>,
  },
]

/** The errors Poradce shows, each with what to do; the same list in steps 5 and 6. */
function Trouble() {
  return <details className="guide-trouble">
    <summary><CircleHelp size={14} />Když to nejde<ChevronDown size={14} className="guide-chevron" /></summary>
    <ul>
      <li><strong>„Na tomhle počítači neběží npm run dev.“</strong><span>Terminál z kroku 5 je zavřený, spusť ho znovu.</span></li>
      <li><strong>„Prohlížeč tomuhle webu zakázal přístup k tvému počítači…“</strong><span>Klikni na ikonu vlevo od adresy → Nastavení webu → povol přístup k místní síti / zařízením a stránku obnov.</span></li>
      <li><strong>„Claude Code na tvém počítači není přihlášený…“</strong><span>Spusť znovu <code>claude auth login</code>.</span></li>
      <li><strong><code>Port 5173 is already in use</code></strong><span>Aplikace už běží v jiném okně terminálu, stačí to jedno.</span></li>
    </ul>
  </details>
}

/**
 * One command with a copy button. Where the browser refuses the clipboard, the command is selected
 * instead and the button says so, so ⌘C copies it.
 */
function Command({ text }: { text: string }) {
  const [done, setDone] = useState<'copied' | 'selected' | null>(null)
  const codeRef = useRef<HTMLElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  function show(result: 'copied' | 'selected') {
    setDone(result)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setDone(null), 2500)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      show('copied')
    } catch {
      const code = codeRef.current
      const selection = window.getSelection()
      if (!code || !selection) return
      const range = document.createRange()
      range.selectNodeContents(code)
      selection.removeAllRanges()
      selection.addRange(range)
      show('selected')
    }
  }

  const label = done === 'copied' ? 'Příkaz zkopírován' : done === 'selected' ? 'Příkaz je označený, zkopíruj ho klávesami Cmd+C' : 'Kopírovat příkaz'
  return <div className="guide-cmd">
    <code ref={codeRef}>{text}</code>
    <button type="button" aria-label={label} onClick={() => void copy()}>
      {done ? <Check size={14} /> : <Copy size={14} />}{done === 'copied' ? 'Zkopírováno' : done === 'selected' ? 'Označeno' : 'Kopírovat'}
    </button>
  </div>
}
