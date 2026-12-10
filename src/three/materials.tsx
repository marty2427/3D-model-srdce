import { useContext, useMemo, useRef } from 'react'
import { cutPlane, PickContext } from './constants'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useStore } from '../store'
import { getMuscleBump } from './textures'
import { beatUniforms, deformGLSL, glowGLSL, type DeformRegion } from './deform'

interface HeartMaterialProps {
  color: string
  /** krytí v průhledném režimu (střed plochy; na obrysu je krytí vyšší) */
  transparentOpacity?: number
  /** zda se struktura řeže rovinou řezu */
  clip?: boolean
  /** struktura je vždy neprůhledná (chlopně, převodní systém…) */
  alwaysOpaque?: boolean
  side?: THREE.Side
  emissive?: string
  emissiveIntensity?: number
  roughness?: number
  metalness?: number
  opacity?: number
  flat?: boolean
  /** barvy vrcholů (tuk ve žlábcích apod.) */
  vertexColors?: boolean
  /** hrbolová mapa svaloviny */
  bump?: number
  /** lesk vlhkého povrchu */
  clearcoat?: number
  /** barevná mapa (násobí se s barvou) */
  map?: THREE.Texture | null
  /** krytí podle atributu aWeight (měkké okraje) */
  vertexAlpha?: boolean
  /** jak se struktura hýbe s tepem */
  region?: DeformRegion
  /** vnitřní struktura komory (dutina, trabekuly, papilární svaly) – stahuje se víc než povrch */
  inner?: boolean
  /** síla měkkého obrysového prosvětlení (náznak rozptylu světla v tkáni) */
  rim?: number
  /** stěna dutiny: zobrazuje vlnu šířícího se vzruchu */
  glow?: boolean
  /** volá se každý snímek – umožňuje animovat barvu/záři (dostane základní emisi a intenzitu) */
  animate?: (m: THREE.MeshStandardMaterial, baseEmissive: string, baseIntensity: number, delta: number) => void
}

interface MatUniforms {
  uInner: { value: number }
  uGlass: { value: THREE.Vector2 }
  uRim: { value: number }
}

/** Úprava shaderu: deformace tepu ve světových souřadnicích, obrysové prosvětlení, „skleněná“ průhlednost. */
function makeInjector(vertexAlpha: boolean, region: DeformRegion, glow: boolean, mu: MatUniforms) {
  return (shader: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, mu)
    let vh = '#include <common>'
    let vb = '#include <begin_vertex>'
    let fh = '#include <common>\nuniform vec2 uGlass;\nuniform float uRim;'
    let fa = '#include <alphamap_fragment>'
    if (vertexAlpha) {
      vh += '\nattribute float aWeight;\nvarying float vWeight;'
      vb += '\nvWeight = aWeight;'
      fh += '\nvarying float vWeight;'
      fa += '\ndiffuseColor.a *= vWeight;'
    }
    let glowFrag = ''
    if (glow) {
      Object.assign(shader.uniforms, beatUniforms)
      vh += '\nvarying vec3 vHPos;'
      vb += '\nvHPos = (modelMatrix * vec4(position, 1.0)).xyz;'
      fh += '\n' + glowGLSL
      glowFrag = /* glsl */ `
          float hG = heartGlow();
          totalEmissiveRadiance += vec3(1.0, 0.78, 0.36) * hG * 0.9;
          diffuseColor.a = max(diffuseColor.a, min(1.0, hG) * 0.5 * step(0.001, uGlass.y) + diffuseColor.a * (1.0 - step(0.001, uGlass.y)));`
    }
    let vs = shader.vertexShader
    if (region !== 'none') {
      Object.assign(shader.uniforms, beatUniforms)
      const defs = region === 'artery' ? '#define H_VESSEL\n#define H_ARTERY\n' : region === 'vein' ? '#define H_VESSEL\n' : ''
      vh += '\n' + defs + deformGLSL
      vs = vs
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
          vec4 hWorld = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            hWorld = instanceMatrix * hWorld;
          #endif
          hWorld = modelMatrix * hWorld;
          {
            vec3 hN = inverseTransformDirection(transformedNormal, viewMatrix);
            float hAng;
            hWorld.xyz = heartDeform(hWorld.xyz, hN, hAng);
            #ifndef FLAT_SHADED
              vNormal = normalize((viewMatrix * vec4(hRot(hN, hAng), 0.0)).xyz);
            #endif
          }
          vec4 mvPosition = viewMatrix * hWorld;
          gl_Position = projectionMatrix * mvPosition;`,
        )
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = hWorld;')
    }
    shader.vertexShader = vs.replace('#include <common>', vh).replace('#include <begin_vertex>', vb)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', fh)
      .replace('#include <alphamap_fragment>', fa)
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          float hF = 1.0 - saturate(abs(dot(normal, normalize(vViewPosition))));
          totalEmissiveRadiance += diffuseColor.rgb * uRim * pow(hF, 2.5);
          if (uGlass.y > 0.0) diffuseColor.a *= mix(uGlass.x, uGlass.y, pow(hF, 1.3));${glowFrag}
        }`,
      )
  }
}

/** Materiál srdečních struktur: reaguje na řez, průhlednost a výběr; hýbe se s tepem. */
export function HeartMaterial({
  color,
  transparentOpacity = 0.22,
  clip = true,
  alwaysOpaque = false,
  side,
  emissive,
  emissiveIntensity,
  roughness = 0.5,
  metalness = 0.0,
  opacity,
  flat,
  vertexColors = false,
  bump = 0,
  clearcoat = 0.18,
  map = null,
  vertexAlpha = false,
  region = 'heart',
  inner = false,
  rim = 0.3,
  glow = false,
  animate,
}: HeartMaterialProps) {
  const ref = useRef<THREE.MeshPhysicalMaterial>(null)
  const cutaway = useStore((s) => s.cutaway)
  const transparent = useStore((s) => s.transparent)
  const pick = useContext(PickContext)
  const hl = pick.selected ? 2 : pick.hovered ? 1 : 0
  // zvýraznění: výběr teplou žlutou, najetí jen jemným prosvětlením (emise se sčítá s osvětlením, proto nízké hodnoty)
  const em = hl === 2 ? '#ffc94d' : hl === 1 ? '#ffb7a6' : (emissive ?? '#000000')
  const emI = hl === 2 ? 0.2 : hl === 1 ? 0.07 : (emissiveIntensity ?? 0)
  const glass = transparent && !alwaysOpaque
  const isT = glass || (opacity !== undefined && opacity < 1)

  const mu = useMemo<MatUniforms>(() => ({ uInner: { value: 0 }, uGlass: { value: new THREE.Vector2(0, 0) }, uRim: { value: 0 } }), [])
  const injector = useMemo(() => makeInjector(vertexAlpha, region, glow, mu), [vertexAlpha, region, glow, mu])
  mu.uInner.value = inner ? 1 : 0
  mu.uRim.value = glass ? Math.max(0.75, rim * 2.4) : rim
  // průhledný režim: střed plochy téměř čirý, obrys výraznější (čitelný tvar místo ploché mlhy)
  if (glass) mu.uGlass.value.set(transparentOpacity * 0.4, Math.min(0.92, transparentOpacity * 3.4))
  else mu.uGlass.value.set(0, 0)

  useFrame((_, delta) => {
    if (animate && ref.current) animate(ref.current, em, emI, Math.min(delta, 0.1))
  })
  return (
    <meshPhysicalMaterial
      ref={ref}
      color={color}
      roughness={roughness}
      metalness={metalness}
      emissive={em}
      emissiveIntensity={emI}
      transparent={isT}
      opacity={opacity !== undefined && opacity < 1 ? opacity : 1}
      depthWrite={!isT}
      side={side ?? (cutaway ? THREE.DoubleSide : THREE.FrontSide)}
      clippingPlanes={cutaway && clip ? [cutPlane] : null}
      clipShadows
      flatShading={flat ?? false}
      vertexColors={vertexColors}
      map={map}
      onBeforeCompile={injector}
      customProgramCacheKey={() => `heart4-${vertexAlpha ? 1 : 0}-${region}-${glow ? 1 : 0}`}
      bumpMap={bump > 0 ? getMuscleBump() : null}
      bumpScale={bump}
      clearcoat={isT ? 0 : clearcoat}
      clearcoatRoughness={0.4}
      sheen={isT ? 0 : 0.35}
      sheenRoughness={0.55}
      sheenColor="#ff9c8a"
      envMapIntensity={0.75}
    />
  )
}
