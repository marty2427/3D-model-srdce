import { createContext, useContext, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { useStore } from '../store'
import { heartClock } from '../lib/heartClock'
import { atrialContraction, avValveOpen, semilunarOpen, ventricleContraction } from '../lib/cycle'
import { coronary, curveFrom, cardiacVeins, ellipsoids, paths, ladCurve, LAD_LESION_T, sinusRadius, type V3 } from './geometry'
import { HeartMaterial } from './materials'
import { colors } from './constants'
import { buildBlob, extractTriangles } from './blob'
import { getEpicardiumMap } from './textures'
import { LeftVentricleInterior, RightVentricleInterior, VentricleCavity } from './Interior'
import { beatUniforms, H_AXIS, H_BASE, H_LEN } from './deform'
import { Valve } from './Valve'
import { Vessel, VesselCap } from './Vessel'
import { Pick } from './Pick'
import { ConductionSystem } from './Conduction'
import { Labels } from './Labels'
import { BloodFlow, CoronaryFlow } from './BloodFlow'
import { Grafts, LadLesion, Pacemaker, Stent } from './Interventions'
import { ParamsContext, useHeartParams, useParams } from './params'


/** Barva vrcholu svaloviny: svalovina + žlutavý epikardiální tuk ve žlábcích kolem věnčitých tepen a v síňokomorovém žlábku. */
const FAT_R = 0.16
/** vzorky podél věnčitých tepen v prostorové mřížce (buňka = dosah tuku) – rychlé hledání nejbližšího */
const fatGrid = new Map<number, number[]>()
const fatKey = (ix: number, iy: number, iz: number) => (ix + 64) * 16384 + (iy + 64) * 128 + (iz + 64)
for (const pts of [coronary.lad, coronary.lcx, coronary.rca, coronary.pda, coronary.diagonal, coronary.marginal, coronary.acuteMarginal]) {
  for (const v of curveFrom(pts).getPoints(60)) {
    const key = fatKey(Math.floor(v.x / FAT_R), Math.floor(v.y / FAT_R), Math.floor(v.z / FAT_R))
    let cell = fatGrid.get(key)
    if (!cell) fatGrid.set(key, (cell = []))
    cell.push(v.x, v.y, v.z)
  }
}
function fatNear(x: number, y: number, z: number) {
  const ix = Math.floor(x / FAT_R)
  const iy = Math.floor(y / FAT_R)
  const iz = Math.floor(z / FAT_R)
  let best = FAT_R
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++)
      for (let c = -1; c <= 1; c++) {
        const cell = fatGrid.get(fatKey(ix + a, iy + b, iz + c))
        if (!cell) continue
        for (let i = 0; i < cell.length; i += 3) {
          const d = Math.hypot(x - cell[i], y - cell[i + 1], z - cell[i + 2])
          if (d < best) best = d
        }
      }
  return 1 - best / FAT_R
}
function muscleColor(base: string, fatAmount = 1) {
  const muscle = new THREE.Color(base)
  const fat = new THREE.Color('#e3c58e')
  const dark = new THREE.Color(base).multiplyScalar(0.7)
  return (p: THREE.Vector3, _n: THREE.Vector3, out: THREE.Color) => {
    let f = fatNear(p.x, p.y, p.z)
    // síňokomorový žlábek – pás kolem báze komor
    const sAx = ((p.x - H_BASE.x) * H_AXIS.x + (p.y - H_BASE.y) * H_AXIS.y + (p.z - H_BASE.z) * H_AXIS.z) / H_LEN
    const groove = Math.max(0, 1 - Math.abs(sAx + 0.01) / 0.05)
    f = Math.max(f, groove * 0.9)
    f = Math.pow(f, 1.4) * fatAmount
    // hrot mírně tmavší
    const apex = Math.max(0, Math.min(1, (-p.y - 1.2) / 0.8))
    out.copy(muscle).lerp(dark, apex * 0.5).lerp(fat, f * 0.6)
  }
}

/** Tvary tvořící tělo srdce. Index = "strana" vrcholu pro rozdělení na dutiny. */
const apexBump = { center: [0.78, -1.62, -0.02] as V3, scale: [0.42, 0.55, 0.42] as V3, rotZ: 0.4 }
const raAuricle = { center: [-0.55, 1.22, 0.4] as V3, scale: [0.34, 0.2, 0.24] as V3, rotZ: 0.5 }
const laAuricle = { center: [0.62, 0.95, 0.1] as V3, scale: [0.34, 0.17, 0.22] as V3, rotZ: -0.4 }
/** výtokový trakt pravé komory (conus arteriosus) – plynule přechází do plicnice */
const conus = { center: [-0.27, 0.3, 0.55] as V3, scale: [0.25, 0.43, 0.24] as V3, rotZ: -0.67 }
/** výplň síňokomorového přechodu – srdce tam nemá „pas“, chlopně leží uvnitř svaloviny báze */
const baseRight = { center: [-0.68, 0.36, 0.1] as V3, scale: [0.6, 0.38, 0.55] as V3, rotZ: 0.25 }
const baseLeft = { center: [0.36, 0.3, -0.36] as V3, scale: [0.62, 0.4, 0.55] as V3, rotZ: 0.2 }
const SIDE = { lv: [0, 2, 9], rv: [1, 7, 8], ra: [3, 4], la: [5, 6] }
const fatColor = new THREE.Color('#e3c58e')

/**
 * Celé tělo srdce jako jeden hladký povrch (komory, hrot, síně, ouška), rozdělený na čtyři dutiny.
 * Síně a komory se pak škálují ve vlastních skupinách kolem síňokomorové roviny, takže šev zůstává těsný.
 */
function useHeartBody(lvDilate: number, rvDilate: number) {
  return useMemo(() => {
    const lv = { ...ellipsoids.lv, scale: ellipsoids.lv.scale.map((v) => v * lvDilate) as V3 }
    const rv = { ...ellipsoids.rv, scale: ellipsoids.rv.scale.map((v) => v * rvDilate) as V3 }
    const apex = { ...apexBump, scale: apexBump.scale.map((v) => v * lvDilate) as V3 }
    const shapes = [lv, rv, apex, ellipsoids.ra, raAuricle, ellipsoids.la, laAuricle, conus, baseRight, baseLeft]
    const colorV = muscleColor(colors.myocardium)
    const colorA = muscleColor(colors.atrium, 0.6)
    // jedna barevná funkce pro všechny díly: v zóně přesahu síní a komor musí mít oba povrchy stejnou barvu,
    // jinak by se na švu prolínaly dva odstíny
    const tmpCol = new THREE.Color()
    const bodyColor = (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color) => {
      const sAxis = ((p.x - H_BASE.x) * H_AXIS.x + (p.y - H_BASE.y) * H_AXIS.y + (p.z - H_BASE.z) * H_AXIS.z) / H_LEN
      const wA = Math.min(1, Math.max(0, (-sAxis - 0.01) / 0.14))
      colorV(p, n, out)
      if (wA > 0) {
        colorA(p, n, tmpCol)
        out.lerp(tmpCol, wA * wA * (3 - 2 * wA))
      }
      // tukový polštář na bázi mezi cévami
      const basePad = Math.max(0, 1 - Math.hypot((p.x - 0.05) / 0.55, (p.y - 0.75) / 0.35, (p.z - 0.15) / 0.5))
      out.lerp(fatColor, basePad * 0.45)
    }
    // společné SDF, ale každá dutina trasovaná z vlastního středu (vůči němu je hvězdicovitá)
    const blob = buildBlob({ shapes, origin: [0.05, -0.55, 0.1], k: 0.26, detail: 40, noiseAmp: 0.012, colorFn: bodyColor })
    const raBlob = buildBlob({ shapes, origin: ellipsoids.ra.center, k: 0.26, detail: 30, noiseAmp: 0.012, colorFn: bodyColor })
    const laBlob = buildBlob({ shapes, origin: ellipsoids.la.center, k: 0.26, detail: 30, noiseAmp: 0.012, colorFn: bodyColor })
    const sideOf = blob.side
    const MAX_EDGE = 0.12
    const OVERLAP = 0.16
    /** maska vrcholů: o kolik je vrchol blíž k „mým“ tvarům než k ostatním, porovnáno s přesahem */
    const nearMask = (b: typeof blob, mine: number[]) => {
      const n = b.side.length
      const out = new Uint8Array(n)
      const isMine = Array.from({ length: b.shapeCount }, (_, sIdx) => mine.includes(sIdx))
      for (let i = 0; i < n; i++) {
        let dm = Infinity
        let dOther = Infinity
        for (let sIdx = 0; sIdx < b.shapeCount; sIdx++) {
          const dd = b.dists[i * b.shapeCount + sIdx]
          if (isMine[sIdx]) dm = Math.min(dm, dd)
          else dOther = Math.min(dOther, dd)
        }
        out[i] = dm - dOther < OVERLAP ? 1 : 0
      }
      return out
    }
    const sideMask = (ids: number[]) => Uint8Array.from(sideOf, (v) => (ids.includes(v) ? 1 : 0))
    const isLv = sideMask(SIDE.lv)
    const isRv = sideMask(SIDE.rv)
    const nearVent = nearMask(blob, [...SIDE.lv, ...SIDE.rv])
    // komory: mezi LK a PK ostrá hranice (většina vrcholů), směrem k síním přesah přes hranici
    const ventTri = (mine: Uint8Array, other: Uint8Array) => (a: number, b: number, c: number) => {
      if (other[a] + other[b] + other[c] >= 2) return false
      const inM = (v: number) => (mine[v] || (!other[v] && nearVent[v]) ? 1 : 0)
      return inM(a) + inM(b) + inM(c) >= 2
    }
    const lvGeo = extractTriangles(blob.geometry, () => true, 0, undefined, 2, MAX_EDGE, ventTri(isLv, isRv))
    const rvGeo = extractTriangles(blob.geometry, () => true, 0, undefined, 2, MAX_EDGE, ventTri(isRv, isLv))
    // síně s přesahem přes hranici ke komorám, aby na švu nevznikla škvíra
    const nearRa = nearMask(raBlob, SIDE.ra)
    const nearLa = nearMask(laBlob, SIDE.la)
    const raGeo = extractTriangles(raBlob.geometry, (i) => nearRa[i] === 1, 0, undefined, 1, MAX_EDGE)
    const laGeo = extractTriangles(laBlob.geometry, (i) => nearLa[i] === 1, 0, undefined, 1, MAX_EDGE)
    const pos = blob.geometry.attributes.position as THREE.BufferAttribute
    const c = Math.cos(-ellipsoids.lv.rotZ)
    const sn = Math.sin(-ellipsoids.lv.rotZ)
    const sm = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
      return t * t * (3 - 2 * t)
    }
    const patchW = new Float32Array(sideOf.length)
    const patchWeightAt = (i: number) => {
      if (!isLv[i]) return 0
      const dx = pos.getX(i) - ellipsoids.lv.center[0]
      const dy = pos.getY(i) - ellipsoids.lv.center[1]
      const lx = dx * c - dy * sn
      const ly = dx * sn + dy * c
      const lz = pos.getZ(i) - ellipsoids.lv.center[2]
      const front = sm(0.05, 0.4, lz) * (1 - sm(0.45, 0.7, ly)) * sm(-1.0, -0.7, lx)
      const apexR = 1 - sm(-1.15, -0.85, ly)
      return Math.max(front, apexR)
    }
    for (let i = 0; i < patchW.length; i++) patchW[i] = patchWeightAt(i)
    const patch = extractTriangles(blob.geometry, (i) => patchW[i] > 0.01, 0.012, (i) => patchW[i])
    return { lvGeo, rvGeo, raGeo, laGeo, patch }
  }, [lvDilate, rvDilate])
}

const BodyContext = createContext<ReturnType<typeof useHeartBody> | null>(null)

function Cavity({ e, color, f, dil = 1 }: { e: typeof ellipsoids.lv; color: string; f: number; dil?: number }) {
  const cav = useMemo(() => new THREE.SphereGeometry(1, 32, 24), [])
  return (
    <group position={e.center} rotation={[0, 0, e.rotZ]}>
      <mesh geometry={cav} scale={[e.scale[0] * f * dil, e.scale[1] * f * dil, e.scale[2] * f * dil]}>
        <HeartMaterial color={color} side={THREE.BackSide} transparentOpacity={0.08} roughness={0.9} clearcoat={0} rim={0.12} />
      </mesh>
    </group>
  )
}

/** Stěna dutiny – stah řeší vertex shader (spojitý šev mezi síněmi a komorami). */
function Wall({ geometry, visible }: { geometry: THREE.BufferGeometry; visible: boolean }) {
  return (
    <mesh geometry={geometry} visible={visible} receiveShadow>
      <HeartMaterial color="#ffffff" vertexColors bump={0.006} map={getEpicardiumMap()} rim={0.38} glow />
    </mesh>
  )
}

/** Stěny všech dutin (nesškálované – deformace ve shaderu). */
function Walls() {
  const layers = useStore((s) => s.layers)
  const body = useContext(BodyContext)!
  const visible = layers.svalovina
  return (
    <>
      <Pick id="prava-sin">
        <Wall geometry={body.raGeo} visible={visible} />
      </Pick>
      <Pick id="leva-sin">
        <Wall geometry={body.laGeo} visible={visible} />
      </Pick>
      <Pick id="prava-komora">
        <Wall geometry={body.rvGeo} visible={visible} />
      </Pick>
      <Pick id="leva-komora">
        <Wall geometry={body.lvGeo} visible={visible} />
      </Pick>
      <InfarctPatch visible={visible} geometry={body.patch} />
    </>
  )
}

function Atria() {
  const layers = useStore((s) => s.layers)
  const visible = layers.svalovina
  if (!visible) return null
  return (
    <>
      <Pick id="prava-sin">
        <Cavity e={ellipsoids.ra} color={colors.cavityDeoxy} f={0.8} />
      </Pick>
      <Pick id="leva-sin">
        <Cavity e={ellipsoids.la} color={colors.cavityOxy} f={0.78} />
      </Pick>
    </>
  )
}

function Ventricles() {
  const params = useParams()
  const layers = useStore((s) => s.layers)
  const visible = layers.svalovina
  return (
    <>
      <Pick id="prava-komora">
        {visible && <VentricleCavity e={ellipsoids.rv} color="#5a3d78" f={0.82} dil={params.rvDilate} seed={2} />}
        {visible && <RightVentricleInterior f={0.82} dil={params.rvDilate} />}
      </Pick>
      <Pick id="leva-komora">
        {visible && <VentricleCavity e={ellipsoids.lv} color="#8a2a2e" f={params.lvCavity} dil={params.lvDilate} seed={1} />}
        {visible && <LeftVentricleInterior f={params.lvCavity} dil={params.lvDilate} />}
      </Pick>
    </>
  )
}

/** Postižená oblast přední stěny (povodí RIA): ischemie → nekróza. */
function InfarctPatch({ visible, geometry }: { visible: boolean; geometry: THREE.BufferGeometry }) {
  const params = useParams()
  const target = useMemo(() => {
    const c = new THREE.Color(colors.myocardium)
    if (params.infarct > 0.75) c.set(colors.necrosis)
    else if (params.infarct > 0.05) c.set(colors.ischemia).lerp(new THREE.Color(colors.myocardium), 1 - Math.min(1, params.infarct * 2))
    return c
  }, [params.infarct])
  const opacityTarget = params.infarct > 0.05 ? 1 : 0
  return (
    <mesh geometry={geometry} visible={visible}>
      <HeartMaterial
        color={colors.myocardium}
        opacity={0.999}
        roughness={0.7}
        bump={0.014}
        map={getEpicardiumMap()}
        vertexAlpha
        animate={(m, _e, _i, dt) => {
          const k = 1 - Math.exp(-dt * 3.5)
          m.color.lerp(target, k)
          m.opacity += (opacityTarget - m.opacity) * k
          m.visible = m.opacity > 0.02
        }}
      />
    </mesh>
  )
}

function Valves() {
  const params = useParams()
  const layers = useStore((s) => s.layers)
  if (!layers.chlopne) return null
  const av = () => avValveOpen(heartClock.phase)
  const sl = () => semilunarOpen(heartClock.phase)
  return (
    <>
      <Pick id="trikuspidalni">
        <Valve position={[-0.78, 0.4, 0.15]} direction={[0.35, -1, 0.35]} radius={0.3} leaflets={3} kind="av" openFn={av} />
      </Pick>
      <Pick id="mitralni">
        <Valve
          position={[0.45, 0.3, -0.42]}
          direction={[-0.1, -1, 0.35]}
          radius={0.27}
          leaflets={2}
          kind="av"
          openFn={av}
          minOpen={params.mitralRegurgitation ? 0.28 : 0}
        />
      </Pick>
      <Pick id="pulmonalni">
        <Valve position={[-0.05, 0.62, 0.55]} direction={[0.3, 1, -0.1]} radius={0.18} leaflets={3} kind="semilunar" openFn={sl} />
      </Pick>
      <Pick id="aortalni">
        <Valve
          position={[0.0, 0.5, -0.05]}
          direction={[-0.05, 1, 0]}
          radius={0.2}
          leaflets={3}
          kind="semilunar"
          openFn={sl}
          thick={params.aorticStenosis}
          maxOpen={params.aorticStenosis ? 0.3 : 1}
        />
      </Pick>
    </>
  )
}

function GreatVessels() {
  const layers = useStore((s) => s.layers)
  if (!layers.cevy) return null
  return (
    <>
      <Pick id="aorta">
        {/* kořen aorty s Valsalvovými siny */}
        <Vessel points={paths.aorticRoot} radius={0.2} color={colors.artery} segments={24} radial={36} taper={sinusRadius(1, 0.42)} region="artery" />
        <Vessel points={paths.aorta} radius={0.22} color={colors.artery} segments={96} radial={16} taper={(t) => 0.95 + 0.05 * Math.min(1, t * 10) - t * 0.22} region="artery" />
        <Vessel points={paths.brachiocephalic} radius={0.085} color={colors.artery} segments={16} region="artery" />
        <Vessel points={paths.leftCarotid} radius={0.07} color={colors.artery} segments={16} region="artery" />
        <Vessel points={paths.leftSubclavian} radius={0.07} color={colors.artery} segments={16} region="artery" />
      </Pick>
      <Pick id="plicnice">
        <Vessel points={paths.pulmonaryTrunk} radius={0.2} color={colors.pulmonaryArtery} segments={40} radial={24} taper={(t, a) => (t < 0.3 ? sinusRadius(1, 0.3)(t / 0.3, a) : 1)} region="artery" />
        <VesselCap at={paths.pulmonaryTrunk[3]} radius={0.19} color={colors.pulmonaryArtery} region="artery" />
        <Vessel points={paths.rightPA} radius={0.15} color={colors.pulmonaryArtery} segments={40} region="artery" />
        <Vessel points={paths.leftPA} radius={0.15} color={colors.pulmonaryArtery} segments={32} region="artery" />
      </Pick>
      <Pick id="horni-duta-zila">
        <Vessel points={paths.svc} radius={0.2} color={colors.vein} segments={24} region="vein" />
      </Pick>
      <Pick id="dolni-duta-zila">
        <Vessel points={paths.ivc} radius={0.22} color={colors.vein} segments={32} region="vein" />
      </Pick>
      <Pick id="plicni-zily">
        <Vessel points={paths.pvRightUpper} radius={0.11} color={colors.pulmonaryVein} segments={20} region="vein" />
        <Vessel points={paths.pvRightLower} radius={0.11} color={colors.pulmonaryVein} segments={20} region="vein" />
        <Vessel points={paths.pvLeftUpper} radius={0.11} color={colors.pulmonaryVein} segments={20} region="vein" />
        <Vessel points={paths.pvLeftLower} radius={0.11} color={colors.pulmonaryVein} segments={20} region="vein" />
      </Pick>
    </>
  )
}


function Coronaries() {
  const params = useParams()
  const layers = useStore((s) => s.layers)
  const split = useMemo(() => {
    const pts = ladCurve.getPoints(48).map((p) => [p.x, p.y, p.z] as V3)
    const i = Math.round(LAD_LESION_T * 48)
    return { prox: pts.slice(0, i + 2), dist: pts.slice(i) }
  }, [])
  if (!layers.koronarni) return null
  const distColor = new THREE.Color(colors.coronary).lerp(new THREE.Color('#6e4a4a'), 1 - params.ladFlow)
  const r = 0.045
  return (
    <>
      <Pick id="ria">
        <Vessel points={coronary.leftMain} radius={0.055} color={colors.coronary} segments={12} radial={8} />
        <Vessel points={split.prox} radius={r} color={colors.coronary} segments={24} radial={8} />
        <Vessel points={split.dist} radius={r} color={`#${distColor.getHexString()}`} segments={40} radial={8} taper={(t) => 1 - 0.4 * t} />
        <Vessel points={coronary.diagonal} radius={0.032} color={`#${distColor.getHexString()}`} segments={20} radial={8} taper={(t) => 1 - 0.4 * t} />
      </Pick>
      <Pick id="rcx">
        <Vessel points={coronary.lcx} radius={0.042} color={colors.coronary} segments={40} radial={8} taper={(t) => 1 - 0.35 * t} />
        <Vessel points={coronary.marginal} radius={0.032} color={colors.coronary} segments={20} radial={8} taper={(t) => 1 - 0.4 * t} />
      </Pick>
      {/* srdeční žíly – velká srdeční žíla podél RIA a koronární sinus vzadu */}
      {cardiacVeins.map((pts, i) => (
        <Vessel key={i} points={pts} radius={0.03} color={colors.vein} segments={32} radial={7} taper={(t) => 0.6 + 0.6 * t} />
      ))}
      <Pick id="rca">
        <Vessel points={coronary.rca} radius={0.045} color={colors.coronary} segments={48} radial={8} taper={(t) => 1 - 0.3 * t} />
        <Vessel points={coronary.pda} radius={0.032} color={colors.coronary} segments={24} radial={8} taper={(t) => 1 - 0.4 * t} />
        <Vessel points={coronary.acuteMarginal} radius={0.03} color={colors.coronary} segments={20} radial={8} taper={(t) => 1 - 0.4 * t} />
      </Pick>
    </>
  )
}

/** Celý model srdce včetně tepu. */
export function HeartModel() {
  const params = useHeartParams()
  const mode = useStore((s) => s.mode)
  const layers = useStore((s) => s.layers)
  const cutaway = useStore((s) => s.cutaway)
  const swayRef = useRef<THREE.Group>(null)

  // stav tepu → uniformy shaderu (a JS zrcadlo deformace pro částice)
  useFrame((_, delta) => {
    const p = heartClock.phase
    const u = beatUniforms
    const k = params.contractility
    // hrot se aktivuje o něco dřív než báze – stah se „vlní“ od hrotu vzhůru
    u.uCvA.value = ventricleContraction((p + 0.012) % 1) * k
    u.uCvB.value = ventricleContraction((p + 1 - 0.022) % 1) * k
    u.uCa.value = atrialContraction(p) * params.atrialKick
    u.uHTime.value = heartClock.time
    u.uHPhase.value = p
    u.uPulse.value = 0.35 + 0.65 * k
    u.uJitA.value = params.atrialFibrillation ? 1 : 0
    u.uJitV.value = params.ventricularTachycardia ? 1 : 0
    u.uGlow.value = mode === 'prevodni' ? 1 : 0
    const inf = params.infarct > 0.05 ? Math.min(1, 0.4 + params.infarct * 0.6) : 0
    u.uInfarct.value += (inf - u.uInfarct.value) * (1 - Math.exp(-Math.min(delta, 0.1) * 3))
    // celé srdce se při stahu nepatrně pootočí a přitáhne (úder hrotu)
    if (swayRef.current) {
      const c = u.uCvB.value
      swayRef.current.rotation.set(0.012 * c, -0.02 * c, 0.014 * c)
      swayRef.current.position.set(0, 0.012 * c, 0.02 * c)
    }
  })

  const showConduction = layers.prevodni || mode === 'prevodni'
  const body = useHeartBody(params.lvDilate, params.rvDilate)

  return (
    <ParamsContext.Provider value={params}>
      <BodyContext.Provider value={body}>
        <group ref={swayRef}>
          <Walls />
          <Ventricles />
          <Atria />
          <Coronaries />
          {layers.koronarni && <LadLesion />}
          {layers.koronarni && <Stent />}
          {layers.koronarni && <Grafts />}
          {layers.koronarni && (mode === 'infarkt' || mode === 'lecba' || mode === 'nemoci') && <CoronaryFlow />}
          {showConduction && <ConductionSystem animated={mode === 'prevodni' || mode === 'nemoci' || mode === 'lecba'} />}
          <Valves />
          <GreatVessels />
          <Pacemaker />
          {(mode === 'funkce' || mode === 'nemoci') && <BloodFlow />}
          <Labels cutaway={cutaway} />
        </group>
      </BodyContext.Provider>
    </ParamsContext.Provider>
  )
}
