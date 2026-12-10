import * as THREE from 'three'

/**
 * Deformace tepu srdce ve světových souřadnicích. Stejná funkce existuje ve dvou podobách:
 * GLSL (vertex shader všech materiálů srdce) a JS (částice krve, drobné objekty bez vlastního shaderu).
 *
 * Složky pohybu komor: sestup síňokomorové roviny k hrotu (hrot téměř stojí), radiální zúžení
 * (dutina se zužuje víc než povrch → stěna se ztlušťuje), torze (hrot a báze rotují proti sobě).
 * Síně se při systole komor protahují a plní, při systole síní se stahují. Tepny se rozpínají pulzovou vlnou.
 */
export type DeformRegion = 'heart' | 'artery' | 'vein' | 'none'

export const H_BASE = new THREE.Vector3(0, 0.38, 0)
export const H_AXIS = new THREE.Vector3(0.346, -0.9374, 0.0402).normalize()
export const H_LEN = 2.49
const H_RA = new THREE.Vector3(-0.85, 0.95, -0.05)
const H_LA = new THREE.Vector3(0.5, 0.85, -0.6)
const LONG = 0.115
const TWIST_BASE = -0.08
const TWIST_SPAN = 0.32
const RAD_OUT = 0.07
const RAD_IN = 0.19

/** Stav tepu sdílený mezi shaderem (uniformy) a JS zrcadlem. */
export const beatUniforms = {
  uCvA: { value: 0 }, // stah komor u hrotu (hrot se aktivuje dřív)
  uCvB: { value: 0 }, // stah komor u báze
  uCa: { value: 0 }, // stah síní
  uHTime: { value: 0 },
  uHPhase: { value: 0 },
  uJitA: { value: 0 }, // fibrilace síní
  uJitV: { value: 0 }, // komorová tachykardie
  uPulse: { value: 1 }, // síla pulzové vlny
  uInfarct: { value: 0 }, // porucha kinetiky přední stěny
  uGlow: { value: 0 }, // viditelnost vlny vzruchu na stěnách (režim převodního systému)
}

const f = (n: number) => n.toFixed(5)
const v3 = (v: THREE.Vector3) => `vec3(${f(v.x)}, ${f(v.y)}, ${f(v.z)})`

/** GLSL: deklarace a funkce deformace (vkládá se za #include <common> ve vertex shaderu). */
export const deformGLSL = /* glsl */ `
uniform float uCvA; uniform float uCvB; uniform float uCa; uniform float uHTime; uniform float uHPhase;
uniform float uJitA; uniform float uJitV; uniform float uPulse; uniform float uInfarct; uniform float uInner;
const vec3 H_BASE = ${v3(H_BASE)};
const vec3 H_AXIS = ${v3(H_AXIS)};
const float H_LEN = ${f(H_LEN)};
const vec3 H_RA = ${v3(H_RA)};
const vec3 H_LA = ${v3(H_LA)};
vec3 hRot(vec3 v, float a) {
  float c = cos(a); float s = sin(a);
  return v * c + cross(H_AXIS, v) * s + H_AXIS * dot(H_AXIS, v) * (1.0 - c);
}
float hPulse(float ph) {
  ph = fract(ph);
  return smoothstep(0.18, 0.3, ph) * (1.0 - smoothstep(0.3, 0.8, ph));
}
vec3 heartDeform(vec3 p, vec3 n, out float ang) {
  vec3 d = p - H_BASE;
  float h = dot(d, H_AXIS);
  float s = h / H_LEN;
  vec3 perp = d - H_AXIS * h;
  float sv = clamp(s, 0.0, 1.0);
  float c = mix(uCvB, uCvA, sv);
  float up = 1.0 - smoothstep(0.0, 0.42, -s);
#ifdef H_VESSEL
  float wz = up * (1.0 - smoothstep(0.0, 0.12, s));
  float dl = c * ${f(LONG)} * H_LEN * wz;
  ang = ${f(TWIST_BASE)} * c * wz;
#else
  float dl = c * ${f(LONG)} * H_LEN * (s >= 0.0 ? 1.0 - sv : up);
  ang = c * (${f(TWIST_BASE)} + ${f(TWIST_SPAN)} * sv) * (s >= 0.0 ? 1.0 : up);
  float wV = smoothstep(-0.06, 0.1, s);
  float prof = mix(0.6, 1.0, smoothstep(0.0, 0.4, s)) * mix(1.0, 0.85, smoothstep(0.7, 1.0, s));
  float mask = max(smoothstep(0.05, 0.5, p.z + 0.15) * smoothstep(-0.2, 0.3, p.x), smoothstep(0.8, 0.98, s));
  float cl = c * (1.0 - uInfarct * mask * 0.85);
  perp *= 1.0 - cl * (${f(RAD_OUT)} + ${f(RAD_IN)} * uInner) * wV * prof;
  perp *= 1.0 + uJitV * 0.014 * sin(uHTime * 40.0) * wV;
#endif
  perp = hRot(perp, ang);
  vec3 q = H_BASE + H_AXIS * (h + dl) + perp;
#ifndef H_ARTERY
  float dRA = distance(p, H_RA); float dLA = distance(p, H_LA);
  vec3 ca = mix(H_LA, H_RA, smoothstep(-0.3, 0.3, dLA - dRA));
  float wA = smoothstep(0.02, 0.3, -s) * (1.0 - smoothstep(0.95, 1.5, min(dRA, dLA)));
  q = ca + (q - ca) * (1.0 - uCa * 0.11 * wA + c * 0.03 * wA);
  q += uJitA * wA * 0.012 * vec3(sin(uHTime * 55.0 + p.y * 9.0), sin(uHTime * 47.0 + p.z * 11.0), sin(uHTime * 61.0 + p.x * 7.0));
#else
  q += n * uPulse * 0.02 * hPulse(uHPhase - 0.02 - distance(p, vec3(0.0, 0.5, -0.05)) * 0.035);
#endif
  return q;
}
`

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const d = new THREE.Vector3()
const perp = new THREE.Vector3()
const cr = new THREE.Vector3()
const ca = new THREE.Vector3()

/** JS zrcadlo shaderové deformace (bez pulzové vlny). Upravuje vektor na místě. */
export function deformPoint(p: THREE.Vector3, inner = 0, region: DeformRegion = 'heart') {
  if (region === 'none') return p
  const u = beatUniforms
  const px = p.x
  const py = p.y
  const pz = p.z
  d.copy(p).sub(H_BASE)
  const h = d.dot(H_AXIS)
  const s = h / H_LEN
  perp.copy(d).addScaledVector(H_AXIS, -h)
  const sv = Math.min(1, Math.max(0, s))
  const c = mix(u.uCvB.value, u.uCvA.value, sv)
  const up = 1 - sstep(0, 0.42, -s)
  let dl: number
  let ang: number
  if (region !== 'heart') {
    const wz = up * (1 - sstep(0, 0.12, s))
    dl = c * LONG * H_LEN * wz
    ang = TWIST_BASE * c * wz
  } else {
    dl = c * LONG * H_LEN * (s >= 0 ? 1 - sv : up)
    ang = c * (TWIST_BASE + TWIST_SPAN * sv) * (s >= 0 ? 1 : up)
    const wV = sstep(-0.06, 0.1, s)
    const prof = mix(0.6, 1, sstep(0, 0.4, s)) * mix(1, 0.85, sstep(0.7, 1, s))
    const mask = Math.max(sstep(0.05, 0.5, pz + 0.15) * sstep(-0.2, 0.3, px), sstep(0.8, 0.98, s))
    const cl = c * (1 - u.uInfarct.value * mask * 0.85)
    perp.multiplyScalar(1 - cl * (RAD_OUT + RAD_IN * inner) * wV * prof)
    perp.multiplyScalar(1 + u.uJitV.value * 0.014 * Math.sin(u.uHTime.value * 40) * wV)
  }
  // Rodriguesova rotace kolem osy srdce
  const co = Math.cos(ang)
  const si = Math.sin(ang)
  cr.crossVectors(H_AXIS, perp)
  const k = H_AXIS.dot(perp) * (1 - co)
  perp.multiplyScalar(co).addScaledVector(cr, si).addScaledVector(H_AXIS, k)
  p.copy(H_BASE).addScaledVector(H_AXIS, h + dl).add(perp)
  if (region !== 'artery') {
    const dRA = Math.hypot(px - H_RA.x, py - H_RA.y, pz - H_RA.z)
    const dLA = Math.hypot(px - H_LA.x, py - H_LA.y, pz - H_LA.z)
    ca.copy(H_LA).lerp(H_RA, sstep(-0.3, 0.3, dLA - dRA))
    const wA = sstep(0.02, 0.3, -s) * (1 - sstep(0.95, 1.5, Math.min(dRA, dLA)))
    if (wA > 0) {
      p.sub(ca).multiplyScalar(1 - u.uCa.value * 0.11 * wA + c * 0.03 * wA).add(ca)
      const j = u.uJitA.value * wA * 0.012
      if (j) {
        const t = u.uHTime.value
        p.x += j * Math.sin(t * 55 + py * 9)
        p.y += j * Math.sin(t * 47 + pz * 11)
        p.z += j * Math.sin(t * 61 + px * 7)
      }
    }
  }
  return p
}

/** GLSL (fragment): vlna vzruchu šířící se stěnou – síněmi od SA uzlu, komorami od hrotu k bázi. */
export const glowGLSL = /* glsl */ `
uniform float uGlow; uniform float uHPhase; uniform float uHTime; uniform float uJitA; uniform float uJitV;
varying vec3 vHPos;
float hAct(float p, float t0, float t1) { return smoothstep(t0 - 0.008, t0 + 0.004, p) * (1.0 - smoothstep(t1, t1 + 0.09, p)); }
float heartGlow() {
  float s = dot(vHPos - ${v3(H_BASE)}, ${v3(H_AXIS)}) / ${f(H_LEN)};
  float wV = smoothstep(-0.07, 0.03, s);
  float tv = 0.15 + 0.035 * (1.0 - clamp(s, 0.0, 1.0));
  float gv = uJitV > 0.5 ? 0.5 * abs(sin(uHTime * 24.0 + s * 6.0)) : hAct(uHPhase, tv, tv + 0.03);
  float ta = 0.004 + distance(vHPos, vec3(-1.0, 1.42, 0.12)) * 0.034;
  float ga = uJitA > 0.5 ? 0.35 * abs(sin(uHTime * 43.0 + vHPos.x * 9.0) * sin(uHTime * 29.0 + vHPos.y * 7.0)) : hAct(uHPhase, ta, ta + 0.02);
  return uGlow * mix(ga * 1.2, gv * 0.55, wV);
}
`
