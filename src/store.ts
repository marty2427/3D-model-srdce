import { create } from 'zustand'
import type { StructureId } from './data/structures'
import { defaultRiskInput, estimateRisk, riskCategory, type RiskInput } from './data/prevention'

export type Mode =
  | 'anatomie'
  | 'funkce'
  | 'prevodni'
  | 'nemoci'
  | 'infarkt'
  | 'lecba'
  | 'prevence'

export type LayerId = 'svalovina' | 'chlopne' | 'koronarni' | 'prevodni' | 'cevy' | 'popisky'

export type DiseaseId =
  | 'ichs'
  | 'infarkt'
  | 'fibrilace'
  | 'komorova-tachykardie'
  | 'selhani'
  | 'aortalni-stenoza'
  | 'mitralni-insuficience'

export type TreatmentId = 'pci' | 'cabg' | 'trombolyza' | 'kardiostimulator'

export interface AppState {
  mode: Mode
  setMode: (m: Mode) => void

  selected: StructureId | null
  select: (id: StructureId | null) => void
  hovered: StructureId | null
  setHovered: (id: StructureId | null) => void

  cutaway: boolean
  transparent: boolean
  toggleCutaway: () => void
  toggleTransparent: () => void
  resetSignal: number
  requestReset: () => void

  layers: Record<LayerId, boolean>
  toggleLayer: (l: LayerId) => void

  playing: boolean
  setPlaying: (p: boolean) => void
  /** globální pauza tepu (tlačítko vlevo dole) */
  heartPaused: boolean
  toggleHeartPaused: () => void
  speed: number
  setSpeed: (s: number) => void
  /** Krokování srdečního cyklu: index fáze nebo null (volný běh) */
  cycleStep: number | null
  setCycleStep: (s: number | null) => void

  disease: DiseaseId | null
  setDisease: (d: DiseaseId | null) => void

  infarctStep: number
  setInfarctStep: (s: number) => void
  /** automatické přehrávání kroků (infarkt, léčba) */
  autoSteps: boolean
  setAutoSteps: (a: boolean) => void

  treatment: TreatmentId
  setTreatment: (t: TreatmentId) => void
  treatmentStep: number
  setTreatmentStep: (s: number) => void

  /** ilustrativní úroveň rizika z kalkulačky (0–1) */
  /** vstupy kalkulačky rizika (ve store, aby přežily zavření panelu) */
  riskInput: RiskInput
  riskLevel: number
  setRiskInput: (r: RiskInput) => void

  panelOpen: boolean
  setPanelOpen: (o: boolean) => void
  menuOpen: boolean
  setMenuOpen: (o: boolean) => void
}

export const useStore = create<AppState>((set) => ({
  mode: 'anatomie',
  setMode: (mode) =>
    set((s) => {
      if (mode === s.mode) return { menuOpen: false }
      return {
      mode,
      selected: null,
      playing: true,
      cycleStep: null,
      speed: mode === 'funkce' ? 0.25 : mode === 'prevodni' ? 0.25 : 1,
      // převodní systém je vidět jen průhledným srdcem
      transparent: mode === 'prevodni' || mode === 'funkce' || (mode === 'lecba' && s.treatment === 'kardiostimulator'),
      // vrstvy lze vypínat jen v anatomii a převodním systému – jinde musí být model úplný
      layers: mode === 'anatomie' || mode === 'prevodni' ? s.layers : { ...s.layers, svalovina: true, chlopne: true, koronarni: true, cevy: true },
      cutaway: mode === 'anatomie' ? s.cutaway : false,
      panelOpen: mode === 'prevence',
      menuOpen: false,
      autoSteps: false,
      }
    }),

  selected: null,
  // výběr struktury otevře panel; zrušení výběru ho nezavírá (může v něm být text režimu)
  select: (id) => set((s) => ({ selected: id, panelOpen: id !== null ? true : s.panelOpen, menuOpen: id !== null ? false : s.menuOpen })),
  hovered: null,
  setHovered: (hovered) => set({ hovered }),

  cutaway: false,
  transparent: false,
  toggleCutaway: () => set((s) => ({ cutaway: !s.cutaway })),
  toggleTransparent: () => set((s) => ({ transparent: !s.transparent })),
  resetSignal: 0,
  requestReset: () => set((s) => ({ resetSignal: s.resetSignal + 1 })),

  layers: {
    svalovina: true,
    chlopne: true,
    koronarni: true,
    prevodni: false,
    cevy: true,
    popisky: true,
  },
  toggleLayer: (l) => set((s) => ({ layers: { ...s.layers, [l]: !s.layers[l] } })),

  playing: true,
  setPlaying: (playing) => set((s) => ({ playing, heartPaused: playing ? false : s.heartPaused })),
  heartPaused: false,
  toggleHeartPaused: () => set((s) => ({ heartPaused: !s.heartPaused })),
  speed: 1,
  setSpeed: (speed) => set({ speed, heartPaused: false }),
  cycleStep: null,
  setCycleStep: (cycleStep) => set({ cycleStep, playing: cycleStep === null, heartPaused: false }),

  disease: null,
  setDisease: (disease) => set({ disease, selected: null, panelOpen: disease !== null, menuOpen: false }),

  infarctStep: 0,
  setInfarctStep: (infarctStep) => set({ infarctStep }),
  autoSteps: false,
  setAutoSteps: (autoSteps) => set((s) => ({ autoSteps, heartPaused: autoSteps ? false : s.heartPaused })),

  treatment: 'pci',
  setTreatment: (treatment) =>
    set({ treatment, treatmentStep: 0, autoSteps: false, transparent: treatment === 'kardiostimulator' }),
  treatmentStep: 0,
  setTreatmentStep: (treatmentStep) => set({ treatmentStep }),

  riskInput: defaultRiskInput,
  riskLevel: riskCategory(estimateRisk(defaultRiskInput), defaultRiskInput).level,
  setRiskInput: (riskInput) => set({ riskInput, riskLevel: riskCategory(estimateRisk(riskInput), riskInput).level }),

  panelOpen: false,
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  menuOpen: false,
  setMenuOpen: (menuOpen) => set({ menuOpen }),
}))
