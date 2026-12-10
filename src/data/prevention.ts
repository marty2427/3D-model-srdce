export interface RiskFactor {
  name: string
  modifiable: boolean
  text: string
  target?: string
}

export const riskFactors: RiskFactor[] = [
  { name: 'Věk', modifiable: false, text: 'Riziko roste s věkem – u mužů výrazněji po 45. roce, u žen po menopauze (asi po 55. roce), kdy zmizí ochranný vliv estrogenů.' },
  { name: 'Pohlaví', modifiable: false, text: 'Muži onemocní v průměru o 10 let dříve než ženy. U žen jsou ale příznaky infarktu často méně typické, a proto bývá rozpoznán později.' },
  { name: 'Rodinná zátěž', modifiable: false, text: 'Infarkt nebo mrtvice u otce či bratra před 55. rokem, u matky či sestry před 65. rokem zdvojnásobuje riziko. Dědí se sklon k vysokému cholesterolu i tlaku.' },
  { name: 'Kouření', modifiable: true, text: 'Nejsilnější ovlivnitelný faktor: poškozuje endotel, zvyšuje srážlivost a zdvojnásobuje riziko infarktu. Rok po zanechání kouření klesá riziko o polovinu, po 10–15 letech je téměř jako u nekuřáka.', target: '0 cigaret – včetně elektronických a „zahřívaného tabáku“' },
  { name: 'Vysoký krevní tlak', modifiable: true, text: 'Tlak nad 140/90 mm Hg poškozuje stěnu tepen a přetěžuje levou komoru. Nebolí – polovina lidí o něm neví. Měřte si tlak doma alespoň jednou ročně.', target: 'pod 130/80 mm Hg (u většiny dospělých)' },
  { name: 'Cholesterol (LDL)', modifiable: true, text: '[[ldl|LDL cholesterol]] je stavební kámen aterosklerotického plátu. Sníží ho strava s méně nasycenými tuky, pohyb a v případě potřeby [[statin|statiny]].', target: 'LDL pod 3,0 mmol/l u zdravých, pod 1,4 mmol/l po infarktu' },
  { name: 'Cukrovka', modifiable: true, text: 'Diabetes 2. typu zvyšuje riziko infarktu 2–4×; vysoká glykémie „cukruje“ bílkoviny cévní stěny. Diabetici proto patří nejméně do vysokého rizika, i když se cítí zdraví.', target: 'glykovaný hemoglobin (HbA1c) pod 53 mmol/mol' },
  { name: 'Nadváha a obezita', modifiable: true, text: 'Zejména tuk v břiše (obvod pasu nad 94 cm u mužů, 80 cm u žen) produkuje zánětlivé látky, zvyšuje tlak, cholesterol i riziko cukrovky.', target: '[[bmi|BMI]] 18,5–24,9, obvod pasu pod 94/80 cm' },
  { name: 'Nedostatek pohybu', modifiable: true, text: 'Pravidelný pohyb snižuje tlak, zlepšuje cholesterol i citlivost na inzulin a posiluje srdce. Stačí svižná chůze.', target: '150 minut střední zátěže týdně (např. 5× 30 minut chůze)' },
  { name: 'Nezdravá strava', modifiable: true, text: 'Přemíra soli, nasycených tuků, cukru a průmyslově zpracovaných potravin. Ochranná je středomořská strava: zelenina, ovoce, luštěniny, ryby, olivový olej, ořechy.', target: 'sůl pod 5 g denně, 400 g zeleniny a ovoce denně' },
  { name: 'Alkohol', modifiable: true, text: 'Žádná dávka není pro srdce prospěšná – alkohol zvyšuje tlak, přispívá k fibrilaci síní a kardiomyopatii. Dřívější „ochranný účinek“ malých dávek se nepotvrdil.', target: 'co nejméně, nejvýše 100 g alkoholu týdně (asi 7 malých piv nebo 7 dcl vína)' },
  { name: 'Stres a spánek', modifiable: true, text: 'Chronický stres a spánek pod 6 hodin zvyšují tlak a hladinu stresových hormonů. Spánková apnoe (chrápání se zástavami dechu) je častou skrytou příčinou hypertenze.', target: '7–8 hodin spánku, vyšetření při chrápání s únavou' },
]

export interface RiskInput {
  age: number
  sex: 'm' | 'f'
  smoker: boolean
  sbp: number
  chol: number
  diabetes: boolean
  bmi: number
  active: boolean
  family: boolean
}

export const defaultRiskInput: RiskInput = {
  age: 50,
  sex: 'm',
  smoker: false,
  sbp: 130,
  chol: 5.2,
  diabetes: false,
  bmi: 26,
  active: true,
  family: false,
}

/**
 * Orientační odhad 10letého rizika kardiovaskulární příhody (v %), bez horního omezení.
 * Zjednodušený multiplikativní model kalibrovaný přibližně na tabulky SCORE2 pro země s vysokým rizikem
 * (kam patří Česko) – slouží jen k ilustraci vlivu jednotlivých faktorů, nenahrazuje lékařské vyšetření.
 */
export function rawRisk(i: RiskInput): number {
  let r = 1.6 * Math.pow(2, (i.age - 40) / 10) // muž, 40 let, bez rizikových faktorů ≈ 1,6 %
  if (i.sex === 'f') r *= 0.6
  if (i.smoker) r *= 1.8
  r *= Math.pow(1.5, (i.sbp - 120) / 20)
  r *= Math.pow(1.3, i.chol - 5)
  if (i.diabetes) r *= 2.0
  r *= 1 + Math.max(0, i.bmi - 25) * 0.03
  if (!i.active) r *= 1.25
  if (i.family) r *= 1.5
  return Math.max(0.3, r)
}

/** Zobrazovaná hodnota (nad 60 % nemá odhad smysl). */
export const estimateRisk = (i: RiskInput) => Math.min(60, rawRisk(i))

/** Česky formátované procento: pod 10 % na jedno desetinné místo s čárkou. */
export function formatPct(pct: number) {
  if (pct >= 60) return '> 60'
  return pct < 9.95 ? pct.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : String(Math.round(pct))
}

export interface RiskCategory {
  label: string
  color: string
  level: number
  advice: string
}

/**
 * Kategorie podle doporučení ESC 2021 (prahy závisí na věku: < 50 let 2,5 / 7,5 %, 50–69 let 5 / 10 %, ≥ 70 let 7,5 / 15 %).
 * Diabetici do tabulek SCORE2 nepatří a nikdy nejsou v nízkém riziku.
 */
export function riskCategory(pct: number, i: Pick<RiskInput, 'age' | 'diabetes'>): RiskCategory {
  const [lo, hi] = i.age < 50 ? [2.5, 7.5] : i.age < 70 ? [5, 10] : [7.5, 15]
  let tier = pct < lo ? 0 : pct < hi ? 1 : 2
  if (i.diabetes) tier = Math.max(tier, 1)
  if (tier === 0)
    return { label: 'Nízké až střední riziko', color: '#7ef29a', level: 0.15, advice: 'Udržujte zdravý životní styl a nechte si při preventivní prohlídce kontrolovat tlak a cholesterol.' }
  if (tier === 1)
    return {
      label: 'Vysoké riziko',
      color: '#ffb35c',
      level: 0.55,
      advice: i.diabetes
        ? 'Cukrovka sama řadí člověka nejméně do vysokého rizika. Poraďte se s lékařem o cílových hodnotách tlaku, cholesterolu a glykémie.'
        : 'Zaměřte se na ovlivnitelné faktory – největší přínos má zanechání kouření, pohyb a úprava tlaku. Vyplatí se vyšetření u praktického lékaře.',
    }
  return { label: 'Velmi vysoké riziko', color: '#ff5a4a', level: 1, advice: 'Navštivte lékaře. Kombinace léků a změny životního stylu může riziko snížit o více než polovinu.' }
}
