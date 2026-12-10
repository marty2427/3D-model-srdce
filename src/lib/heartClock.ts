/**
 * Sdílené hodiny srdce – mutovaný objekt mimo React, čte se v useFrame i v EKG.
 * Fáze cyklu je 0–1; rytmus (frekvenci, nepravidelnost) určuje volající podle stavu aplikace.
 */
export interface Rhythm {
  bpm: number
  /** 0 = pravidelný, 1 = zcela nepravidelný (fibrilace síní) */
  irregularity: number
}

export const heartClock = {
  /** celkový čas animace v sekundách (respektuje zpomalení) */
  time: 0,
  /** fáze srdečního cyklu 0–1 */
  phase: 0,
  /** pořadové číslo stahu */
  beat: 0,
  /** délka aktuálního stahu (s) */
  beatLength: 60 / 70,
  bpm: 70,
  /** reálné zpomalení animace (1 = reálný čas) */
  speed: 1,
  /** poslední delta času (s) */
  dt: 0,
}

let lastFrame = 0
let lastBpm = 70
const MIN_LOOP = 1.8

/** Posune hodiny o reálný čas. Volá se jednou za snímek. */
export function tickHeartClock(
  now: number,
  playing: boolean,
  speed: number,
  rhythm: Rhythm,
  rng: () => number,
  /** je-li zadáno, fáze se cyklí jen v tomto rozsahu (krokování) */
  range?: [number, number],
) {
  if (!lastFrame) lastFrame = now
  const realDt = Math.min(0.1, (now - lastFrame) / 1000)
  lastFrame = now
  heartClock.speed = speed
  heartClock.bpm = rhythm.bpm
  // změna rytmu (jiná nemoc, jiný režim) se projeví hned, ne až po doběhnutí stahu
  if (rhythm.bpm !== lastBpm) {
    lastBpm = rhythm.bpm
    heartClock.beatLength = 60 / rhythm.bpm
  }
  if (!playing) {
    heartClock.dt = 0
    return
  }
  if (range) {
    // krokování: fáze se cyklí v úseku. Krátké úseky (Hisův svazek = 2 % cyklu) by se opakovaly
    // mnohokrát za sekundu, proto smyčka trvá nejméně MIN_LOOP sekund reálného času.
    const span = range[1] - range[0]
    const rate = Math.min(speed / heartClock.beatLength, span / MIN_LOOP)
    const dPhase = realDt * rate
    heartClock.dt = dPhase * heartClock.beatLength
    heartClock.time += heartClock.dt
    let ph = heartClock.phase + dPhase
    if (ph < range[0] || ph >= range[1]) ph = range[0]
    heartClock.phase = ph
    return
  }
  const dt = realDt * speed
  heartClock.dt = dt
  heartClock.time += dt
  let phase = heartClock.phase + dt / heartClock.beatLength
  if (phase >= 1) {
    phase -= 1
    heartClock.beat += 1
    const base = 60 / rhythm.bpm
    const jitter = rhythm.irregularity > 0 ? 1 + (rng() - 0.5) * 1.2 * rhythm.irregularity : 1
    heartClock.beatLength = Math.max(0.25, base * jitter)
  }
  heartClock.phase = phase
}

export function setHeartPhase(p: number) {
  heartClock.phase = ((p % 1) + 1) % 1
}
