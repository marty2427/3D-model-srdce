import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { glossary } from '../data/glossary'

const TIP_W = 264

/** Pojem ze slovníčku s tooltipem (myš: najetí, dotyk: klepnutí, klávesnice: zaměření). */
export function Term({ k, children }: { k: string; children?: ReactNode }) {
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean } | null>(null)
  const ref = useRef<HTMLSpanElement>(null)
  const id = useId()
  const g = glossary[k]

  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    // tooltip je v portálu s pevnou pozicí – neořízne ho rolovací panel a vždy se vejde do okna
    const x = Math.min(window.innerWidth - TIP_W - 8, Math.max(8, r.left + r.width / 2 - TIP_W / 2))
    const below = r.top < 170
    setPos({ x, y: below ? r.bottom + 6 : window.innerHeight - r.top + 6, below })
  }
  const hide = () => setPos(null)

  useEffect(() => {
    if (!pos) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPos(null)
    const onScroll = () => setPos(null)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [pos])

  if (!g) return <>{children ?? k}</>
  return (
    <span
      ref={ref}
      className="term"
      tabIndex={0}
      role="button"
      aria-describedby={pos ? id : undefined}
      onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
      onPointerLeave={(e) => e.pointerType === 'mouse' && hide()}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && show()}
      onBlur={hide}
      onClick={(e) => {
        if ((e.nativeEvent as PointerEvent).pointerType === 'mouse' || !pos) show()
        else hide()
      }}
    >
      {children ?? g.term}
      {pos &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            style={{ position: 'fixed', left: pos.x, width: TIP_W, ...(pos.below ? { top: pos.y } : { bottom: pos.y }) }}
            className="z-[100] block rounded-lg border border-line bg-panel-2 p-2.5 text-xs leading-relaxed text-ink shadow-xl shadow-black/40 fade-up"
          >
            <span className="mb-1 block font-semibold text-accent-2">{g.term}</span>
            {g.text}
          </span>,
          document.body,
        )}
    </span>
  )
}

/** Tvar hesla uprostřed věty: bez závorky s vysvětlením a s malým písmenem (zkratky zůstávají). */
function inlineLabel(term: string, atStart: boolean) {
  const base = term.split(' (')[0]
  if (atStart) return base
  return /^\p{Lu}\p{Ll}/u.test(base) ? base[0].toLowerCase() + base.slice(1) : base
}

/** Text s odkazy na slovníček ve tvaru [[klic]] nebo [[klic|text]] a **tučným** písmem. */
export function RichText({ text, className }: { text: string; className?: string }) {
  const parts: ReactNode[] = []
  let last = 0
  let m: RegExpExecArray | null
  const RE = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\*\*([^*]+)\*\*/g
  let i = 0
  while ((m = RE.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    if (m[3] !== undefined) parts.push(<strong key={i++} className="font-semibold text-ink">{m[3]}</strong>)
    else {
      const before = text.slice(0, m.index)
      const atStart = before.trim() === '' || /[.!?:]\s*$/.test(before)
      const term = glossary[m[1]]?.term
      parts.push(
        <Term key={i++} k={m[1]}>
          {m[2] ?? (term ? inlineLabel(term, atStart) : m[1])}
        </Term>,
      )
    }
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <p className={className}>{parts}</p>
}
