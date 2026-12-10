import { useId, useMemo, useState } from 'react'
import { useStore } from '../store'
import { estimateRisk, formatPct, rawRisk, riskCategory, riskFactors, type RiskInput } from '../data/prevention'
import { RichText } from '../components/RichText'
import { SectionTitle, Toggle } from '../components/ui'

/** Řádek formuláře. Není to <label> – klik na popisek by u skupiny tlačítek aktivoval první z nich. */
function Field({ label, children }: { label: string; children: (labelId: string) => React.ReactNode }) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-2 py-1 text-sm">
      <span id={id} className="text-ink/90">
        {label}
      </span>
      {children(id)}
    </div>
  )
}

function Range({ labelId, value, min, max, step = 1, onChange, unit, digits = 0 }: { labelId: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; unit: string; digits?: number }) {
  return (
    <span className="flex items-center gap-2">
      <input type="range" aria-labelledby={labelId} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-28 accent-[#ff5a4a] sm:w-36" />
      <span className="w-20 text-right tabular-nums text-accent-2">
        {value.toLocaleString('cs-CZ', { minimumFractionDigits: digits, maximumFractionDigits: digits })} {unit}
      </span>
    </span>
  )
}

function Choice<T extends string | boolean>({ labelId, value, options, onChange }: { labelId: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <span role="radiogroup" aria-labelledby={labelId} className="flex rounded-md border border-line bg-panel p-0.5 text-xs">
      {options.map(([v, l]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`rounded px-2.5 py-0.5 ${value === v ? 'bg-accent text-white' : 'text-muted hover:text-ink'}`}
        >
          {l}
        </button>
      ))}
    </span>
  )
}
const YES_NO = [
  [false, 'Ne'],
  [true, 'Ano'],
] as const
const SEX = [
  ['m', 'Muž'],
  ['f', 'Žena'],
] as const

/** Interaktivní kalkulačka rizika – výsledek se promítá do modelu (plát v RIA). */
function RiskCalculator() {
  const inp = useStore((s) => s.riskInput)
  const setRiskInput = useStore((s) => s.setRiskInput)
  const pct = estimateRisk(inp)
  const cat = riskCategory(pct, inp)
  const set = <K extends keyof RiskInput>(k: K, v: RiskInput[K]) => setRiskInput({ ...inp, [k]: v })
  // co by pomohlo nejvíc – relativní snížení (počítá se z neomezené hodnoty, aby bylo vidět i u velmi vysokého rizika)
  const whatIf = useMemo(() => {
    const base = rawRisk(inp)
    const opts: { label: string; drop: number }[] = []
    const add = (label: string, changed: RiskInput) => opts.push({ label, drop: Math.round((1 - rawRisk(changed) / base) * 100) })
    if (inp.smoker) add('přestat kouřit', { ...inp, smoker: false })
    if (inp.sbp > 130) add('tlak na 130', { ...inp, sbp: 130 })
    if (inp.chol > 5) add('cholesterol na 5,0', { ...inp, chol: 5 })
    if (!inp.active) add('pravidelný pohyb', { ...inp, active: true })
    if (inp.bmi > 25) add('BMI na 25', { ...inp, bmi: 25 })
    return opts
      .filter((o) => o.drop >= 2)
      .sort((a, b) => b.drop - a.drop)
      .slice(0, 3)
  }, [inp])

  return (
    <div>
      <div className="rounded-xl border border-line bg-panel-2 p-3">
        <Field label="Věk">{(id) => <Range labelId={id} value={inp.age} min={30} max={79} onChange={(v) => set('age', v)} unit="let" />}</Field>
        <Field label="Pohlaví">{(id) => <Choice labelId={id} value={inp.sex} options={SEX} onChange={(v) => set('sex', v)} />}</Field>
        <Field label="Kouření">{(id) => <Choice labelId={id} value={inp.smoker} options={YES_NO} onChange={(v) => set('smoker', v)} />}</Field>
        <Field label="Systolický tlak">{(id) => <Range labelId={id} value={inp.sbp} min={100} max={200} step={5} onChange={(v) => set('sbp', v)} unit="mm Hg" />}</Field>
        <Field label="Celkový cholesterol">
          {(id) => <Range labelId={id} value={inp.chol} min={3} max={9} step={0.1} digits={1} onChange={(v) => set('chol', Number(v.toFixed(1)))} unit="mmol/l" />}
        </Field>
        <Field label="Cukrovka">{(id) => <Choice labelId={id} value={inp.diabetes} options={YES_NO} onChange={(v) => set('diabetes', v)} />}</Field>
        <Field label="BMI">{(id) => <Range labelId={id} value={inp.bmi} min={18} max={45} step={0.5} digits={1} onChange={(v) => set('bmi', v)} unit="kg/m²" />}</Field>
        <Field label="Pohyb ≥ 150 min/týden">{(id) => <Choice labelId={id} value={inp.active} options={YES_NO} onChange={(v) => set('active', v)} />}</Field>
        <Field label="Infarkt v rodině (předčasný)">{(id) => <Choice labelId={id} value={inp.family} options={YES_NO} onChange={(v) => set('family', v)} />}</Field>
      </div>

      <div className="mt-3 rounded-xl border p-3" style={{ borderColor: cat.color + '66', background: cat.color + '14' }}>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">Orientační 10leté riziko srdečně-cévní příhody</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-3xl font-bold tabular-nums" style={{ color: cat.color }}>
            {formatPct(pct)} %
          </span>
          <span className="font-semibold" style={{ color: cat.color }}>
            {cat.label}
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, (pct / 30) * 100)}%`, background: cat.color }} />
        </div>
        <p className="mt-2 text-sm">{cat.advice}</p>
        {whatIf.length > 0 && (
          <div className="mt-2 text-xs text-muted">
            <span className="font-semibold text-ink">Co by riziko snížilo nejvíc (relativně): </span>
            {whatIf.map((w, i) => (
              <span key={w.label}>
                {i > 0 && ' · '}
                {w.label} <span className="tabular-nums text-ink">−{w.drop} %</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <p className="mt-2 text-[11px] leading-snug text-muted">
        Zjednodušený model přibližně kalibrovaný na evropské tabulky SCORE2 (země s vysokým rizikem), kategorie podle ESC 2021 – pouze pro ilustraci vlivu jednotlivých faktorů. Skutečné riziko určí lékař podle laboratorních hodnot.
        Velikost plátu v RIA na modelu je jen symbolická.
      </p>
    </div>
  )
}

export function PreventionMenu() {
  const riskLevel = useStore((s) => s.riskLevel)
  const setPanelOpen = useStore((s) => s.setPanelOpen)
  const layers = useStore((s) => s.layers)
  const toggleLayer = useStore((s) => s.toggleLayer)
  const transparent = useStore((s) => s.transparent)
  const toggleTransparent = useStore((s) => s.toggleTransparent)
  return (
    <div>
      <SectionTitle>Prevence</SectionTitle>
      <p className="text-xs leading-relaxed text-muted">
        Až 80 % infarktů lze odvrátit. Vyzkoušejte v panelu vpravo kalkulačku rizika – model ukáže, jak by mohla vypadat věnčitá tepna při dlouhodobém působení rizikových faktorů.
      </p>
      <button type="button" onClick={() => setPanelOpen(true)} className="mt-2 w-full rounded-md border border-accent/60 bg-accent/15 px-2 py-1.5 text-sm font-medium text-white hover:bg-accent/25">
        Otevřít kalkulačku rizika
      </button>
      <div className="mt-3 text-xs text-muted">
        Aktuální ilustrace na modelu: <span className="text-accent-2">{riskLevel < 0.2 ? 'zdravá tepna' : riskLevel < 0.5 ? 'malý plát' : riskLevel < 0.85 ? 'významné zúžení' : 'kritické zúžení'}</span>
      </div>
      <SectionTitle>Zobrazení</SectionTitle>
      <Toggle on={transparent} onChange={toggleTransparent} label="Průhledná svalovina" />
      <Toggle on={layers.popisky} onChange={() => toggleLayer('popisky')} label="Popisky" />
    </div>
  )
}

export function PreventionPanel() {
  const [tab, setTab] = useState<'kalkulacka' | 'faktory'>('kalkulacka')
  return (
    <div className="text-sm leading-relaxed">
      <div className="mb-3 flex gap-1 rounded-lg border border-line bg-panel-2 p-0.5">
        {(
          [
            ['kalkulacka', 'Kalkulačka rizika'],
            ['faktory', 'Rizikové faktory'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`flex-1 rounded-md px-2 py-1 text-xs font-medium ${tab === k ? 'bg-accent text-white' : 'text-muted hover:text-ink'}`}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'kalkulacka' ? (
        <div className="fade-up">
          <h2 className="text-lg font-bold">Jaké je moje riziko?</h2>
          <p className="mb-3 text-muted">Posuňte hodnoty a sledujte, jak se mění odhad rizika i tepna na modelu.</p>
          <RiskCalculator />
        </div>
      ) : (
        <div className="fade-up">
          <h2 className="text-lg font-bold">Rizikové faktory</h2>
          <p className="text-muted">Čím více faktorů se sejde, tím více se jejich účinek násobí – dva „mírné“ faktory dohromady mohou znamenat vysoké riziko.</p>
          {[
            { m: false, title: 'Neovlivnitelné' },
            { m: true, title: 'Ovlivnitelné – tady se rozhoduje' },
          ].map((g) => (
            <div key={g.title}>
              <h3 className={`mb-1 mt-4 text-[11px] font-semibold uppercase tracking-wider ${g.m ? 'text-[#7ef29a]' : 'text-muted'}`}>{g.title}</h3>
              <div className="space-y-2">
                {riskFactors
                  .filter((f) => f.modifiable === g.m)
                  .map((f) => (
                    <div key={f.name} className="rounded-lg border border-line bg-panel-2 p-2.5">
                      <div className="font-semibold">{f.name}</div>
                      <RichText text={f.text} className="mt-0.5 text-xs text-ink/90" />
                      {f.target && (
                        <div className="mt-1 text-xs">
                          <span className="font-semibold text-accent-2">Cíl: </span>
                          <RichText text={f.target} className="inline" />
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
