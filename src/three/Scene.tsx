import { Suspense, useEffect, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, OrbitControls } from '@react-three/drei'
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { getBackgroundMap } from './textures'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { useStore } from '../store'
import { HeartModel } from './HeartModel'

const BASE_DISTANCE = 8.1
const HOME_TARGET = new THREE.Vector3(0, 0.32, 0)
const HOME_DIR = new THREE.Vector3(0.45, 0.63, 8.1).normalize()

function Controls() {
  const ref = useRef<OrbitControlsImpl>(null)
  const resetSignal = useStore((s) => s.resetSignal)
  const { camera, size } = useThree()

  // Přizpůsobení vzdálenosti kamery poměru stran (na výšku je třeba oddálit). Při změně velikosti plátna
  // (např. otevření panelu) se zachová uživatelův úhel i relativní přiblížení; mění se jen měřítko
  // a výchozí poloha pro „Reset pohledu“.
  const fit = useRef(0)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const aspect = size.width / Math.max(1, size.height)
    const next = aspect >= 1 ? BASE_DISTANCE : BASE_DISTANCE / Math.pow(aspect, 0.85)
    if (fit.current === 0) {
      camera.position.copy(HOME_TARGET).addScaledVector(HOME_DIR, next)
    } else {
      const offset = camera.position.clone().sub(c.target).multiplyScalar(next / fit.current)
      camera.position.copy(c.target).add(offset)
    }
    fit.current = next
    c.target0.copy(HOME_TARGET)
    c.position0.copy(HOME_TARGET).addScaledVector(HOME_DIR, next)
    camera.updateProjectionMatrix()
    c.update()
  }, [size.width, size.height, camera])

  // plynulý návrat kamery do výchozí polohy
  const resetting = useRef(false)
  useEffect(() => {
    if (resetSignal > 0) resetting.current = true
  }, [resetSignal])
  useFrame((_, delta) => {
    const c = ref.current
    if (!resetting.current || !c) return
    const k = 1 - Math.exp(-Math.min(delta, 0.1) * 7)
    camera.position.lerp(c.position0, k)
    c.target.lerp(c.target0, k)
    c.update()
    if (camera.position.distanceTo(c.position0) < 0.01 && c.target.distanceTo(c.target0) < 0.01) resetting.current = false
  })
  return (
    <OrbitControls
      ref={ref}
      makeDefault
      target={[0, 0.32, 0]}
      enableDamping
      dampingFactor={0.08}
      minDistance={2.5}
      maxDistance={24}
      enablePan
      panSpeed={0.8}
      onStart={() => {
        resetting.current = false
      }}
    />
  )
}

/** Pozadí jako kopule kolem celé scény – při otáčení kamery nikdy není vidět hrana. */
function Background() {
  return (
    <>
      <color attach="background" args={['#0f1626']} />
      <mesh renderOrder={-10}>
        <sphereGeometry args={[60, 48, 24]} />
        <meshBasicMaterial map={getBackgroundMap()} side={THREE.BackSide} depthWrite={false} toneMapped={false} fog={false} />
      </mesh>
    </>
  )
}

/** Ambientní okluze a vyhlazení – jen na výkonnějších zařízeních. */
/** Dotyková / mobilní zařízení: bez postprocessingu (výkon). Rozhoduje se podle zařízení, ne podle šířky plátna,
 *  aby se vzhled neměnil při otevření postranního panelu. */
const lowPower =
  typeof window !== 'undefined' &&
  (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.matchMedia?.('(pointer: coarse)').matches || new URLSearchParams(location.search).get('ao') === '0')

function Effects() {
  if (lowPower) return null
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO aoRadius={0.5} intensity={2.2} distanceFalloff={0.8} quality="medium" halfRes />
      {/* záře jen u svítících prvků (šíření vzruchu, částice krve) */}
      <Bloom mipmapBlur luminanceThreshold={0.62} luminanceSmoothing={0.3} intensity={0.75} radius={0.72} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Vignette offset={0.25} darkness={0.55} />
      <SMAA />
    </EffectComposer>
  )
}

function Lights() {
  return (
    <>
      <ambientLight intensity={0.18} />
      <hemisphereLight args={['#d9e3ff', '#3a1c1c', 0.35]} />
      {/* hlavní světlo */}
      <directionalLight
        position={[4, 7, 6]}
        intensity={2.4}
        color="#fff0e0"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0008}
        shadow-normalBias={0.06}
        shadow-camera-near={1}
        shadow-camera-far={25}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4.5}
        shadow-camera-bottom={-4}
      />
      {/* výplňové světlo a obrysové světlo zezadu pro oddělení od pozadí */}
      <directionalLight position={[-6, 2, 3]} intensity={0.55} color="#a9bbff" />
      <directionalLight position={[-2, 4, -7]} intensity={1.4} color="#ffd2c0" />
      <directionalLight position={[0, -6, 5]} intensity={0.25} color="#ffd8c8" />
      {/* prostředí pro odlesky – bez externích souborů, jen světelné plochy */}
      <Environment resolution={256} frames={1}>
        <Lightformer intensity={3} form="rect" position={[0, 6, -8]} scale={[12, 6, 1]} color="#fff4ea" />
        <Lightformer intensity={1.5} form="rect" position={[-8, 3, 4]} rotation-y={Math.PI / 3} scale={[6, 8, 1]} color="#dbe6ff" />
        <Lightformer intensity={1.2} form="ring" position={[7, -1, 5]} scale={5} color="#ffd9c9" />
        <Lightformer intensity={0.6} form="rect" position={[0, -8, 0]} rotation-x={Math.PI / 2} scale={[12, 12, 1]} color="#5a3a3a" />
      </Environment>
    </>
  )
}

export function Scene() {
  const select = useStore((s) => s.select)
  return (
    <Canvas
      camera={{ position: [0.45, 0.95, 8.1], fov: 38, near: 0.1, far: 100 }}
      dpr={[1, 2]}
      shadows
      gl={{ antialias: true, localClippingEnabled: true, powerPreference: 'high-performance', toneMapping: THREE.NeutralToneMapping }}
      onPointerMissed={() => {
        if (useStore.getState().selected) select(null)
      }}
      style={{ background: '#0b0f17' }}
    >
      <Background />
      <Lights />
      <Suspense fallback={null}>
        <HeartModel />
      </Suspense>
      <Controls />
      <Effects />
    </Canvas>
  )
}
