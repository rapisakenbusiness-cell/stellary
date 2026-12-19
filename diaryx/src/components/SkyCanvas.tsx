import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  CinematicPostShader,
  type PlanetVariant,
  createPlanetShaderMaterial,
  createSpiralGalaxyShaderMaterial,
} from '../lib/galaxyShaders';
import {
  extractHashtags,
  hashString,
  mapEntryToGalaxy3D,
  type SkyPage,
} from '../types/galaxy';

export interface SkyCanvasHandle {
  toScreen: (worldX: number, worldY: number, seed?: number) => { x: number; y: number };
  focusPage: (page: SkyPage) => void;
  launchToPage: (page: SkyPage) => void;
}

interface SkyCanvasProps {
  pages: SkyPage[];
  currentUserId: string | null;
  interactive: boolean;
  onSelectPage: (page: SkyPage) => void;
}

const _projVec = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _lookGoal = new THREE.Vector3();
const _pointer = new THREE.Vector2();
const _trailStart = new THREE.Vector3();
const _trailEnd = new THREE.Vector3();
const _shipTangent = new THREE.Vector3();
const _shipUp = new THREE.Vector3(0, 1, 0);
const _shipDummy = new THREE.Object3D();
const _asteroidMat4 = new THREE.Matrix4();
const _asteroidPos = new THREE.Vector3();
const _asteroidQuat = new THREE.Quaternion();
const _asteroidEuler = new THREE.Euler();
const _asteroidScale = new THREE.Vector3();
// Reusable per-frame temporaries (avoid GC hitches on mobile)
const _followCam = new THREE.Vector3();
const _idleOffset = new THREE.Vector3();
const _lookTmp = new THREE.Vector3();
const _ringPos = new THREE.Vector3();

// One consistent seed for every place a page's 3D position is computed
const pageSeed = (p: SkyPage): number => p.seed || hashString(p.id);

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function disposeGroup(grp: THREE.Group) {
  while (grp.children.length > 0) {
    const child = grp.children[0];
    grp.remove(child);
    child.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });
  }
}

function createSoftGlowTexture(innerHex = '#FFFFFF', outerHex = '#FFFFFF'): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0, innerHex);
  grad.addColorStop(0.22, outerHex);
  grad.addColorStop(0.54, `${outerHex}55`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDiskGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0, 'rgba(255, 245, 214, 0.72)');
  grad.addColorStop(0.18, 'rgba(255, 194, 130, 0.36)');
  grad.addColorStop(0.42, 'rgba(232, 114, 182, 0.16)');
  grad.addColorStop(0.72, 'rgba(116, 86, 215, 0.06)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSparkleTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx * 0.85);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.24, 'rgba(255,255,255,0.82)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cx);
  ctx.fillStyle = '#FFFFFF';
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.ellipse(0, 0, cx * 0.92, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(Math.PI / 2);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const SkyCanvas = forwardRef<SkyCanvasHandle, SkyCanvasProps>(function SkyCanvas(
  { pages, currentUserId, interactive, onSelectPage },
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const userIdRef = useRef(currentUserId);
  userIdRef.current = currentUserId;

  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;

  const onSelectRef = useRef(onSelectPage);
  onSelectRef.current = onSelectPage;

  // Cache of photo textures so rebuilds don't reload / leak them
  const photoTexCache = useRef(new Map<string, { url: string; tex: THREE.Texture }>());

  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer;
    composer: EffectComposer | null;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    galaxyGroup: THREE.Group;
    entriesGroup: THREE.Group;
    constellationGroup: THREE.Group;
    clickables: THREE.Object3D[];
    shipHitMesh: THREE.Object3D;
    animatedEntries: Array<{
      group: THREE.Group;
      page: SkyPage;
      baseScale: number;
      sparks?: THREE.Mesh[];
      nebulaSprites?: THREE.Sprite[];
    }>;
    cameraAnimating: boolean;
    introActive: boolean;
    followShipUntil: number;
    shipBoostUntil: number;
    lastUserInteract: number;
    maxAnisotropy: number;
    glowTex: THREE.CanvasTexture;
    sparkleTex: THREE.CanvasTexture;
    spawnLaunchTrail: (targetLocal: THREE.Vector3, colorHex: string) => void;
  } | null>(null);

  const rebuildEntriesRef = useRef<(() => void) | null>(null);

  useImperativeHandle(ref, () => ({
    toScreen(worldX: number, worldY: number, seed = 7) {
      const s = sceneRef.current;
      if (!s) {
        return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      }
      const local = mapEntryToGalaxy3D(worldX, worldY, seed);
      _projVec.set(local.x, local.y, local.z);
      s.galaxyGroup.localToWorld(_projVec);
      _projVec.project(s.camera);
      return {
        x: ((_projVec.x + 1) / 2) * window.innerWidth,
        y: ((-_projVec.y + 1) / 2) * window.innerHeight,
      };
    },
    focusPage(page: SkyPage) {
      const s = sceneRef.current;
      if (!s) return;
      s.introActive = false;
      s.followShipUntil = 0;
      const local = mapEntryToGalaxy3D(page.x, page.y, pageSeed(page));
      _worldPos.set(local.x, local.y, local.z);
      s.galaxyGroup.localToWorld(_worldPos);

      _lookGoal.copy(_worldPos);
      const dir = _worldPos.clone().normalize();
      if (dir.lengthSq() < 0.01) dir.set(0, 0.3, 1);
      _camGoal.copy(_worldPos).addScaledVector(dir, 9.5);
      _camGoal.y += 3.2;
      s.cameraAnimating = true;
    },
    launchToPage(page: SkyPage) {
      const s = sceneRef.current;
      if (!s) return;
      s.introActive = false;
      s.followShipUntil = 0;
      s.shipBoostUntil = performance.now() / 1000 + 2.8;
      const local = mapEntryToGalaxy3D(page.x, page.y, pageSeed(page));
      const localVec = new THREE.Vector3(local.x, local.y, local.z);
      s.spawnLaunchTrail(localVec, page.color);

      _worldPos.copy(localVec);
      s.galaxyGroup.localToWorld(_worldPos);
      _lookGoal.copy(_worldPos);
      const dir = _worldPos.clone().normalize();
      if (dir.lengthSq() < 0.01) dir.set(0, 0.3, 1);
      _camGoal.copy(_worldPos).addScaledVector(dir, 11.5);
      _camGoal.y += 4.2;
      s.cameraAnimating = true;
    },
  }));

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const isMobile =
      /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.innerWidth < 768;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.8;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x010206);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      52,
      (container.clientWidth || window.innerWidth) /
        (container.clientHeight || window.innerHeight),
      0.1,
      720,
    );
    camera.position.set(-46, 52, 138);
    _camGoal.set(0, 25, 58);
    _lookGoal.set(0, 0, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.055;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.65;
    controls.minDistance = 8.5;
    controls.maxDistance = 195;
    controls.target.set(0, 0, 0);
    controls.enabled = interactiveRef.current;

    controls.addEventListener('start', () => {
      if (sceneRef.current) {
        sceneRef.current.cameraAnimating = false;
        sceneRef.current.introActive = false;
        sceneRef.current.followShipUntil = 0;
        sceneRef.current.lastUserInteract = performance.now() / 1000;
      }
    });

    // Lighting
    const hemiLight = new THREE.HemisphereLight(0xa5b4fc, 0x1e1b4b, 0.85);
    scene.add(hemiLight);

    const sunPos = new THREE.Vector3(-42, 12, -48);
    const sunLight = new THREE.PointLight(0xffdfb0, 4.2, 240, 1.0);
    sunLight.position.copy(sunPos);
    scene.add(sunLight);

    const corePointLight = new THREE.PointLight(0xfff1d0, 2.4, 110, 1.2);
    corePointLight.position.set(0, 0, 0);
    scene.add(corePointLight);

    const shipPointLight = new THREE.PointLight(0x7dd3fc, 2.2, 32, 1.4);
    scene.add(shipPointLight);

    // Post-processing (Bloom + Chromatic Aberration + Vignette + Film Grain on desktop hardware GPU)
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let cinematicPass: ShaderPass | null = null;
    if (!isSoftwareGl && !isMobile) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(
          container.clientWidth || window.innerWidth,
          container.clientHeight || window.innerHeight,
        ),
        0.34,
        0.4,
        0.85,
      );
      composer.addPass(bloomPass);

      cinematicPass = new ShaderPass(CinematicPostShader);
      composer.addPass(cinematicPass);
      composer.addPass(new OutputPass());
    }

    const softGlowTex = createSoftGlowTexture('#FFFFFF', '#FFFFFF');
    const diskGlowTex = createDiskGlowTexture();
    const sparkleTex = createSparkleTexture();

    // =========================================================================
    // 1. RICHER SPIRAL GALAXY
    // =========================================================================
    const galaxyGroup = new THREE.Group();
    galaxyGroup.rotation.x = 0.23;
    galaxyGroup.rotation.z = -0.09;
    scene.add(galaxyGroup);

    const particleCount = isMobile ? 15000 : 40000;
    const armCount = 4;
    const galaxyRadius = 54;
    const galPositions = new Float32Array(particleCount * 3);
    const galColors = new Float32Array(particleCount * 3);
    const galSizes = new Float32Array(particleCount);
    const galRadii = new Float32Array(particleCount);
    const galPhases = new Float32Array(particleCount);

    const cCore = new THREE.Color('#fff2cc');
    const cOrange = new THREE.Color('#ff8e3c');
    const cPink = new THREE.Color('#ec4899');
    const cPurple = new THREE.Color('#8b5cf6');
    const cBlue = new THREE.Color('#1d4ed8');
    const cYoungStar = new THREE.Color('#cceeff');
    const tmpColor = new THREE.Color();

    for (let i = 0; i < particleCount; i++) {
      const i3 = i * 3;
      const rNorm = Math.pow(Math.random(), 1.68);
      const r = rNorm * galaxyRadius;
      const armAngle = ((i % armCount) / armCount) * Math.PI * 2;
      const spinAngle = r * 0.175;

      const armWidth = 0.45 + 1.9 * (1 - rNorm) + rNorm * 2.2;
      const gauss = () => Math.random() + Math.random() - 1;
      const rx = gauss() * armWidth;
      const ry = gauss() * (2.8 * (1 - rNorm * 0.72) + 0.35);
      const rz = gauss() * armWidth;

      const px = Math.cos(armAngle + spinAngle) * r + rx;
      const pz = Math.sin(armAngle + spinAngle) * r + rz;
      galPositions[i3] = px;
      galPositions[i3 + 1] = ry;
      galPositions[i3 + 2] = pz;
      galRadii[i] = Math.hypot(px, pz);
      galPhases[i] = Math.random() * Math.PI * 2;

      const isYoungHotStar = rNorm > 0.18 && Math.random() < 0.055;
      if (isYoungHotStar) {
        tmpColor.copy(cYoungStar);
        galSizes[i] = 1.65 + Math.random() * 1.35;
      } else {
        if (rNorm < 0.14) {
          tmpColor.copy(cCore).lerp(cOrange, rNorm / 0.14);
        } else if (rNorm < 0.36) {
          tmpColor.copy(cOrange).lerp(cPink, (rNorm - 0.14) / 0.22);
        } else if (rNorm < 0.68) {
          tmpColor.copy(cPink).lerp(cPurple, (rNorm - 0.36) / 0.32);
        } else {
          tmpColor.copy(cPurple).lerp(cBlue, (rNorm - 0.68) / 0.32);
        }
        galSizes[i] = (0.85 + Math.random() * 0.95) * (1.15 - rNorm * 0.35);
      }

      galColors[i3] = tmpColor.r;
      galColors[i3 + 1] = tmpColor.g;
      galColors[i3 + 2] = tmpColor.b;
    }

    const galGeo = new THREE.BufferGeometry();
    galGeo.setAttribute('position', new THREE.BufferAttribute(galPositions, 3));
    galGeo.setAttribute('aColor', new THREE.BufferAttribute(galColors, 3));
    galGeo.setAttribute('aSize', new THREE.BufferAttribute(galSizes, 1));
    galGeo.setAttribute('aRadius', new THREE.BufferAttribute(galRadii, 1));
    galGeo.setAttribute('aPhase', new THREE.BufferAttribute(galPhases, 1));

    const galShaderMat = createSpiralGalaxyShaderMaterial(renderer.getPixelRatio(), false);
    const galaxyPoints = new THREE.Points(galGeo, galShaderMat);
    galaxyGroup.add(galaxyPoints);

    // Dust lanes
    const dustLaneCount = isMobile ? 2200 : 6200;
    const lanePos = new Float32Array(dustLaneCount * 3);
    const laneCol = new Float32Array(dustLaneCount * 3);
    const laneSize = new Float32Array(dustLaneCount);
    const laneRad = new Float32Array(dustLaneCount);
    const lanePhase = new Float32Array(dustLaneCount);
    const cDustA = new THREE.Color('#3b1e28');
    const cDustB = new THREE.Color('#241225');

    for (let i = 0; i < dustLaneCount; i++) {
      const i3 = i * 3;
      const rNorm = 0.08 + Math.pow(Math.random(), 1.3) * 0.84;
      const r = rNorm * galaxyRadius;
      const armAngle = ((i % armCount) / armCount) * Math.PI * 2 - 0.14;
      const spinAngle = r * 0.175;
      const spread = 0.4 + rNorm * 1.4;
      const px = Math.cos(armAngle + spinAngle) * r + (Math.random() - 0.5) * spread;
      const py = (Math.random() - 0.5) * 0.9;
      const pz = Math.sin(armAngle + spinAngle) * r + (Math.random() - 0.5) * spread;

      lanePos[i3] = px;
      lanePos[i3 + 1] = py;
      lanePos[i3 + 2] = pz;
      laneRad[i] = Math.hypot(px, pz);
      lanePhase[i] = Math.random() * Math.PI * 2;
      laneSize[i] = 3.2 + Math.random() * 2.5;

      tmpColor.copy(cDustA).lerp(cDustB, rNorm);
      laneCol[i3] = tmpColor.r;
      laneCol[i3 + 1] = tmpColor.g;
      laneCol[i3 + 2] = tmpColor.b;
    }

    const laneGeo = new THREE.BufferGeometry();
    laneGeo.setAttribute('position', new THREE.BufferAttribute(lanePos, 3));
    laneGeo.setAttribute('aColor', new THREE.BufferAttribute(laneCol, 3));
    laneGeo.setAttribute('aSize', new THREE.BufferAttribute(laneSize, 1));
    laneGeo.setAttribute('aRadius', new THREE.BufferAttribute(laneRad, 1));
    laneGeo.setAttribute('aPhase', new THREE.BufferAttribute(lanePhase, 1));

    const laneMat = createSpiralGalaxyShaderMaterial(renderer.getPixelRatio(), true);
    const dustLanePoints = new THREE.Points(laneGeo, laneMat);
    galaxyGroup.add(dustLanePoints);

    // Flattened glowing disk + warm core
    const diskGeo = new THREE.CircleGeometry(28, 64);
    diskGeo.rotateX(-Math.PI / 2);
    const diskMat = new THREE.MeshBasicMaterial({
      map: diskGlowTex,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    const glowingDisk = new THREE.Mesh(diskGeo, diskMat);
    galaxyGroup.add(glowingDisk);

    const coreSprites: Array<{ sprite: THREE.Sprite; baseW: number; baseH: number; baseOp: number }> = [];
    const coreConfigs = [
      { color: '#fff4d2', w: 4.4, h: 3.4, opacity: 0.68 },
      { color: '#ffd07a', w: 9.2, h: 6.8, opacity: 0.26 },
      { color: '#ff9466', w: 14.5, h: 10.2, opacity: 0.08 },
    ];
    coreConfigs.forEach((cfg) => {
      const spMat = new THREE.SpriteMaterial({
        map: softGlowTex,
        color: new THREE.Color(cfg.color),
        transparent: true,
        opacity: cfg.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sp = new THREE.Sprite(spMat);
      sp.scale.set(cfg.w, cfg.h, 1);
      galaxyGroup.add(sp);
      coreSprites.push({ sprite: sp, baseW: cfg.w, baseH: cfg.h, baseOp: cfg.opacity });
    });

    // =========================================================================
    // 2. SWIRLING NEBULAE
    // =========================================================================
    const nebulaGroup = new THREE.Group();
    scene.add(nebulaGroup);

    const nebulaClusters = [
      { center: new THREE.Vector3(-75, 22, -108), colA: '#8b5cf6', colB: '#ec4899' },
      { center: new THREE.Vector3(82, -18, -112), colA: '#06b6d4', colB: '#6366f1' },
      { center: new THREE.Vector3(-18, -32, -124), colA: '#f97316', colB: '#db2777' },
      { center: new THREE.Vector3(44, 34, -102), colA: '#a855f7', colB: '#2dd4bf' },
    ];

    const nebulaSprites: Array<{
      sprite: THREE.Sprite;
      basePos: THREE.Vector3;
      colA: THREE.Color;
      colB: THREE.Color;
      baseOp: number;
      speed: number;
      phase: number;
      clusterIdx: number;
    }> = [];

    const spritesPerCluster = isMobile ? 6 : 14;
    nebulaClusters.forEach((cl, cIdx) => {
      const colA = new THREE.Color(cl.colA);
      const colB = new THREE.Color(cl.colB);
      for (let i = 0; i < spritesPerCluster; i++) {
        const spMat = new THREE.SpriteMaterial({
          map: softGlowTex,
          color: colA.clone(),
          transparent: true,
          opacity: 0.045,
          depthWrite: false,
          blending: THREE.NormalBlending,
        });
        const sp = new THREE.Sprite(spMat);
        const bx = cl.center.x + (Math.random() - 0.5) * 34;
        const by = cl.center.y + (Math.random() - 0.5) * 20;
        const bz = cl.center.z + (Math.random() - 0.5) * 24;
        sp.position.set(bx, by, bz);
        const sc = 26 + Math.random() * 28;
        sp.scale.set(sc * 1.25, sc * 0.8, 1);
        spMat.rotation = Math.random() * Math.PI * 2;
        nebulaGroup.add(sp);
        nebulaSprites.push({
          sprite: sp,
          basePos: new THREE.Vector3(bx, by, bz),
          colA,
          colB,
          baseOp: 0.032 + Math.random() * 0.035,
          speed: (Math.random() > 0.5 ? 1 : -1) * (0.04 + Math.random() * 0.06),
          phase: Math.random() * Math.PI * 2,
          clusterIdx: cIdx,
        });
      }
    });

    // =========================================================================
    // 3. STARFIELD + SPACE DUST
    // =========================================================================
    const bgCount = isMobile ? 2000 : 4800;
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgPhase = new Float32Array(bgCount);
    const bgSize = new Float32Array(bgCount);
    const starPalette = ['#ffffff', '#dbeafe', '#fef3c7', '#fbcfe8', '#ddd6fe', '#fed7aa'];

    for (let i = 0; i < bgCount; i++) {
      const dist = 105 + Math.random() * 290;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      bgPos[i * 3] = dist * Math.sin(phi) * Math.cos(theta);
      bgPos[i * 3 + 1] = dist * Math.sin(phi) * Math.sin(theta);
      bgPos[i * 3 + 2] = dist * Math.cos(phi);

      tmpColor.set(starPalette[i % starPalette.length]);
      bgCol[i * 3] = tmpColor.r;
      bgCol[i * 3 + 1] = tmpColor.g;
      bgCol[i * 3 + 2] = tmpColor.b;
      bgPhase[i] = Math.random() * Math.PI * 2;
      bgSize[i] = 1.4 + Math.random() * 3.4;
    }

    const bgGeo = new THREE.BufferGeometry();
    bgGeo.setAttribute('position', new THREE.BufferAttribute(bgPos, 3));
    bgGeo.setAttribute('aColor', new THREE.BufferAttribute(bgCol, 3));
    bgGeo.setAttribute('aPhase', new THREE.BufferAttribute(bgPhase, 1));
    bgGeo.setAttribute('aSize', new THREE.BufferAttribute(bgSize, 1));

    const bgShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: renderer.getPixelRatio() },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = 0.42 + 0.58 * sin(uTime * 1.9 + aPhase);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (185.0 / max(1.0, -mvPosition.z));
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = distance(gl_PointCoord, vec2(0.5));
          if (d > 0.5) discard;
          float glow = pow(1.0 - d * 2.0, 2.0);
          gl_FragColor = vec4(vColor, glow * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const bgStars = new THREE.Points(bgGeo, bgShaderMat);
    scene.add(bgStars);

    const dustCount = isMobile ? 700 : 1800;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 155;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 58;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 155;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.24,
      map: softGlowTex,
      color: 0xb8a4e3,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const spaceDust = new THREE.Points(dustGeo, dustMat);
    scene.add(spaceDust);

    // =========================================================================
    // 4. SOLAR SYSTEM
    // =========================================================================
    const solarSystemGroup = new THREE.Group();
    scene.add(solarSystemGroup);

    const planetSphereGeo = new THREE.SphereGeometry(1, isMobile ? 24 : 34, isMobile ? 24 : 34);
    const planetMaterials: THREE.ShaderMaterial[] = [];

    const sunMat = createPlanetShaderMaterial('sun', sunPos);
    planetMaterials.push(sunMat);
    const sunGroup = new THREE.Group();
    sunGroup.position.copy(sunPos);
    const sunMesh = new THREE.Mesh(planetSphereGeo, sunMat);
    sunMesh.scale.setScalar(4.4);
    sunGroup.add(sunMesh);

    const sunCoronaA = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softGlowTex,
        color: 0xffb347,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    sunCoronaA.scale.setScalar(18);
    sunGroup.add(sunCoronaA);

    const sunCoronaB = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sparkleTex,
        color: 0xffe8a3,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    sunCoronaB.scale.setScalar(22);
    sunGroup.add(sunCoronaB);
    solarSystemGroup.add(sunGroup);

    interface OrbitingPlanet {
      group: THREE.Group;
      mesh: THREE.Mesh;
      orbitCenter: THREE.Vector3;
      orbitRadius: number;
      orbitSpeed: number;
      orbitPhase: number;
      orbitTilt: number;
      verticalAmp: number;
      spinSpeed: number;
      mat: THREE.ShaderMaterial;
    }

    const orbitingPlanets: OrbitingPlanet[] = [];
    const planetConfigs: Array<{
      variant: PlanetVariant;
      radius: number;
      orbitRadius: number;
      orbitSpeed: number;
      orbitPhase: number;
      orbitTilt: number;
      verticalAmp: number;
      spinSpeed: number;
      center?: THREE.Vector3;
    }> = [
      { variant: 'lava', radius: 2.1, orbitRadius: 24, orbitSpeed: 0.045, orbitPhase: 0.4, orbitTilt: 0.14, verticalAmp: 4, spinSpeed: 0.22 },
      { variant: 'desert', radius: 2.4, orbitRadius: 38, orbitSpeed: 0.032, orbitPhase: 1.9, orbitTilt: -0.1, verticalAmp: 7, spinSpeed: 0.25 },
      { variant: 'ocean', radius: 2.8, orbitRadius: 56, orbitSpeed: 0.025, orbitPhase: 3.1, orbitTilt: 0.08, verticalAmp: 9, spinSpeed: 0.3 },
      { variant: 'city', radius: 2.6, orbitRadius: 68, orbitSpeed: 0.02, orbitPhase: 4.5, orbitTilt: -0.12, verticalAmp: 12, spinSpeed: 0.28 },
      { variant: 'banded', radius: 4.5, orbitRadius: 84, orbitSpeed: 0.016, orbitPhase: 0.85, orbitTilt: 0.06, verticalAmp: 10, spinSpeed: 0.4 },
      { variant: 'ringed', radius: 3.8, orbitRadius: 96, orbitSpeed: 0.013, orbitPhase: 2.4, orbitTilt: -0.15, verticalAmp: 14, spinSpeed: 0.34 },
      { variant: 'icy', radius: 2.7, orbitRadius: 112, orbitSpeed: 0.01, orbitPhase: 5.2, orbitTilt: 0.18, verticalAmp: 16, spinSpeed: 0.18 },
      { variant: 'banded', radius: 3.1, orbitRadius: 128, orbitSpeed: 0.008, orbitPhase: 3.9, orbitTilt: -0.07, verticalAmp: 18, spinSpeed: 0.26 },
    ];

    let oceanPlanetGroup: THREE.Group | null = null;
    let desertPlanetGroup: THREE.Group | null = null;
    const ringGeos: THREE.BufferGeometry[] = [];
    const ringMats: THREE.Material[] = [];

    planetConfigs.forEach((cfg) => {
      const mat = createPlanetShaderMaterial(cfg.variant, sunPos);
      planetMaterials.push(mat);

      const grp = new THREE.Group();
      const mesh = new THREE.Mesh(planetSphereGeo, mat);
      mesh.scale.setScalar(cfg.radius);
      mesh.rotation.z = cfg.orbitTilt;
      grp.add(mesh);

      if (cfg.variant === 'ocean') oceanPlanetGroup = grp;
      if (cfg.variant === 'desert') desertPlanetGroup = grp;

      if (cfg.variant === 'ringed') {
        const ringCount = isMobile ? 1100 : 3200;
        const ringPos = new Float32Array(ringCount * 3);
        const ringCol = new Float32Array(ringCount * 3);
        const ringA = new THREE.Color('#fae6be');
        const ringB = new THREE.Color('#b89468');
        const ringC = new THREE.Color('#d8c29c');

        for (let i = 0; i < ringCount; i++) {
          const band = Math.random();
          const r =
            band < 0.45
              ? cfg.radius * (1.42 + Math.random() * 0.45)
              : cfg.radius * (1.98 + Math.random() * 0.62);
          const ang = Math.random() * Math.PI * 2;
          ringPos[i * 3] = Math.cos(ang) * r;
          ringPos[i * 3 + 1] = (Math.random() - 0.5) * 0.14;
          ringPos[i * 3 + 2] = Math.sin(ang) * r;

          tmpColor
            .copy(band < 0.3 ? ringB : band < 0.7 ? ringA : ringC)
            .offsetHSL(0, 0, (Math.random() - 0.5) * 0.08);
          ringCol[i * 3] = tmpColor.r;
          ringCol[i * 3 + 1] = tmpColor.g;
          ringCol[i * 3 + 2] = tmpColor.b;
        }
        const ringGeo = new THREE.BufferGeometry();
        ringGeo.setAttribute('position', new THREE.BufferAttribute(ringPos, 3));
        ringGeo.setAttribute('color', new THREE.BufferAttribute(ringCol, 3));
        const ringMat = new THREE.PointsMaterial({
          size: isMobile ? 0.28 : 0.24,
          map: softGlowTex,
          vertexColors: true,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        });
        ringGeos.push(ringGeo);
        ringMats.push(ringMat);
        const ringPts = new THREE.Points(ringGeo, ringMat);
        ringPts.rotation.x = 0.42;
        ringPts.rotation.z = -0.28;
        grp.add(ringPts);
      }

      solarSystemGroup.add(grp);
      orbitingPlanets.push({
        group: grp,
        mesh,
        orbitCenter: cfg.center || sunPos,
        orbitRadius: cfg.orbitRadius,
        orbitSpeed: cfg.orbitSpeed,
        orbitPhase: cfg.orbitPhase,
        orbitTilt: cfg.orbitTilt,
        verticalAmp: cfg.verticalAmp,
        spinSpeed: cfg.spinSpeed,
        mat,
      });
    });

    // Moon orbiting the Ocean planet
    const moonMat = createPlanetShaderMaterial('moon', sunPos);
    planetMaterials.push(moonMat);
    const moonMesh = new THREE.Mesh(planetSphereGeo, moonMat);
    moonMesh.scale.setScalar(0.68);
    if (oceanPlanetGroup) {
      (oceanPlanetGroup as THREE.Group).add(moonMesh);
    }

    // Asteroid belt around the Desert planet
    const asteroidCount = isMobile ? 65 : 160;
    const asteroidGeo = new THREE.DodecahedronGeometry(0.18, 0);
    const asteroidMat = new THREE.MeshStandardMaterial({
      color: 0xa89282,
      roughness: 0.88,
      metalness: 0.12,
    });
    const asteroidBelt = new THREE.InstancedMesh(asteroidGeo, asteroidMat, asteroidCount);
    asteroidBelt.frustumCulled = false;
    asteroidBelt.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const asteroidData: Array<{
      radius: number;
      angle: number;
      speed: number;
      yOff: number;
      scale: number;
      rotSpeed: number;
    }> = [];
    for (let i = 0; i < asteroidCount; i++) {
      asteroidData.push({
        radius: 4.1 + Math.random() * 1.9,
        angle: Math.random() * Math.PI * 2,
        speed: 0.18 + Math.random() * 0.24,
        yOff: (Math.random() - 0.5) * 0.55,
        scale: 0.65 + Math.random() * 1.15,
        rotSpeed: (Math.random() - 0.5) * 2.2,
      });
    }
    if (desertPlanetGroup) {
      asteroidBelt.rotation.x = 0.35;
      asteroidBelt.rotation.z = -0.2;
      (desertPlanetGroup as THREE.Group).add(asteroidBelt);
    }

    // =========================================================================
    // 5. HERO SPACESHIP + BACKGROUND SHIPS
    // =========================================================================
    const shipCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-42, 16, 48),
        new THREE.Vector3(12, 10, 38),
        new THREE.Vector3(44, 6, 6),
        new THREE.Vector3(26, -6, -34),
        new THREE.Vector3(-22, 12, -26),
        new THREE.Vector3(-56, 20, 14),
      ],
      true,
      'catmullrom',
      0.5,
    );

    const heroShipGroup = new THREE.Group();
    scene.add(heroShipGroup);

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.72,
      roughness: 0.26,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.65,
      roughness: 0.35,
    });
    const cockpitMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
      metalness: 0.9,
      roughness: 0.1,
    });
    const thrusterMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });

    const fuselage = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.2, 12), hullMat);
    fuselage.rotation.x = Math.PI / 2;
    heroShipGroup.add(fuselage);

    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), cockpitMat);
    canopy.scale.set(0.85, 0.58, 1.5);
    canopy.position.set(0, 0.22, 0.2);
    heroShipGroup.add(canopy);

    const wingGeo = new THREE.BoxGeometry(2.3, 0.06, 0.85);
    const wings = new THREE.Mesh(wingGeo, wingMat);
    wings.position.set(0, -0.04, -0.35);
    heroShipGroup.add(wings);

    const finGeo = new THREE.BoxGeometry(0.06, 0.55, 0.55);
    const tailFin = new THREE.Mesh(finGeo, wingMat);
    tailFin.position.set(0, 0.28, -0.75);
    heroShipGroup.add(tailFin);

    const nacelleGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.9, 10);
    nacelleGeo.rotateX(Math.PI / 2);
    const leftNacelle = new THREE.Mesh(nacelleGeo, hullMat);
    leftNacelle.position.set(-0.55, -0.04, -0.6);
    const rightNacelle = new THREE.Mesh(nacelleGeo, hullMat);
    rightNacelle.position.set(0.55, -0.04, -0.6);
    heroShipGroup.add(leftNacelle, rightNacelle);

    const flameGeo = new THREE.ConeGeometry(0.14, 0.75, 10);
    flameGeo.rotateX(-Math.PI / 2);
    const leftFlame = new THREE.Mesh(flameGeo, thrusterMat);
    leftFlame.position.set(-0.55, -0.04, -1.32);
    const rightFlame = new THREE.Mesh(flameGeo, thrusterMat);
    rightFlame.position.set(0.55, -0.04, -1.32);
    heroShipGroup.add(leftFlame, rightFlame);

    const portLightMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    const starboardLightMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
    const navGeo = new THREE.SphereGeometry(0.075, 8, 8);
    const portNav = new THREE.Mesh(navGeo, portLightMat);
    portNav.position.set(-1.14, -0.02, -0.45);
    const starboardNav = new THREE.Mesh(navGeo, starboardLightMat);
    starboardNav.position.set(1.14, -0.02, -0.45);
    heroShipGroup.add(portNav, starboardNav);

    const shipHitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.9, 10, 10),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    shipHitMesh.userData.isShip = true;
    heroShipGroup.add(shipHitMesh);

    const trailCount = isMobile ? 36 : 75;
    const trailPositions = new Float32Array(trailCount * 3);
    const trailHistory: THREE.Vector3[] = [];
    for (let i = 0; i < trailCount; i++) {
      trailHistory.push(new THREE.Vector3(-42, 16, 48));
    }
    const shipTrailGeo = new THREE.BufferGeometry();
    shipTrailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const shipTrailMat = new THREE.PointsMaterial({
      size: 0.9,
      map: softGlowTex,
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shipTrailPoints = new THREE.Points(shipTrailGeo, shipTrailMat);
    shipTrailPoints.frustumCulled = false;
    scene.add(shipTrailPoints);

    const bgShips: Array<{
      group: THREE.Group;
      radius: number;
      height: number;
      speed: number;
      phase: number;
    }> = [];
    const bgShipGeo = new THREE.BoxGeometry(0.45, 0.16, 0.9);
    const bgShipBodyMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
    const bgShipBeaconMats: THREE.SpriteMaterial[] = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bgShipGeo, bgShipBodyMat);
      const beaconMat = new THREE.SpriteMaterial({
        map: softGlowTex,
        color: i === 0 ? 0x38bdf8 : i === 1 ? 0xfbbf24 : 0xf472b6,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      bgShipBeaconMats.push(beaconMat);
      const beacon = new THREE.Sprite(beaconMat);
      beacon.scale.setScalar(1.3);
      g.add(body, beacon);
      scene.add(g);
      bgShips.push({
        group: g,
        radius: 74 + i * 24,
        height: (i - 1) * 18,
        speed: 0.035 + i * 0.012,
        phase: i * 2.1,
      });
    }

    // =========================================================================
    // 6. COMET + SHOOTING STARS + LAUNCH FX + RARE EVENTS
    // =========================================================================
    const fxGroup = new THREE.Group();
    scene.add(fxGroup);

    const cometGroup = new THREE.Group();
    const cometHeadGeo = new THREE.SphereGeometry(0.55, 16, 16);
    const cometHeadMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    const cometHead = new THREE.Mesh(cometHeadGeo, cometHeadMat);
    const cometComaMat = new THREE.SpriteMaterial({
      map: softGlowTex,
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cometComa = new THREE.Sprite(cometComaMat);
    cometComa.scale.setScalar(4.4);
    cometGroup.add(cometHead, cometComa);

    const cometTailCount = isMobile ? 28 : 60;
    const cometTailPos = new Float32Array(cometTailCount * 3);
    for (let i = 0; i < cometTailCount; i++) {
      const u = i / cometTailCount;
      cometTailPos[i * 3] = -u * 11 + (Math.random() - 0.5) * u * 1.4;
      cometTailPos[i * 3 + 1] = u * u * 2.6 + (Math.random() - 0.5) * u * 0.9;
      cometTailPos[i * 3 + 2] = (Math.random() - 0.5) * u * 1.2;
    }
    const cometTailGeo = new THREE.BufferGeometry();
    cometTailGeo.setAttribute('position', new THREE.BufferAttribute(cometTailPos, 3));
    const cometTailMat = new THREE.PointsMaterial({
      size: 0.85,
      map: softGlowTex,
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cometTailPts = new THREE.Points(cometTailGeo, cometTailMat);
    cometGroup.add(cometTailPts);
    scene.add(cometGroup);

    const activeBursts: Array<{
      points: THREE.Points;
      velocities: Float32Array;
      age: number;
      life: number;
    }> = [];

    const activeShockwaves: Array<{
      mesh: THREE.Mesh;
      startScale: number;
      endScale: number;
      maxOpacity: number;
      age: number;
      life: number;
      billboard: boolean;
    }> = [];

    const spawnShockwave = (
      worldPos: THREE.Vector3,
      colorHex: string,
      startScale = 0.5,
      endScale = 5.2,
      life = 0.95,
      maxOpacity = 0.75,
      orientation?: THREE.Quaternion,
    ) => {
      const geo = new THREE.RingGeometry(0.76, 1.0, 40);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: maxOpacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(worldPos);
      mesh.scale.setScalar(startScale);
      if (orientation) {
        mesh.quaternion.copy(orientation);
      }
      fxGroup.add(mesh);
      activeShockwaves.push({
        mesh,
        startScale,
        endScale,
        maxOpacity,
        age: 0,
        life,
        billboard: !orientation,
      });
    };

    const activeTrails: Array<{
      line: THREE.Line;
      head: THREE.Sprite;
      segments: number;
      start: THREE.Vector3;
      end: THREE.Vector3;
      age: number;
      duration: number;
      colorHex: string;
      burstDone: boolean;
    }> = [];

    const shootingStars: Array<{
      line: THREE.Line;
      pos: THREE.Vector3;
      vel: THREE.Vector3;
      age: number;
      life: number;
    }> = [];

    const spawnShootingStar = () => {
      const start = new THREE.Vector3(
        (Math.random() - 0.5) * 160,
        24 + Math.random() * 38,
        -60 - Math.random() * 80,
      );
      const vel = new THREE.Vector3(
        (Math.random() > 0.5 ? 1 : -1) * (42 + Math.random() * 28),
        -14 - Math.random() * 14,
        16 + Math.random() * 22,
      );
      const positions = new Float32Array(6);
      positions[0] = start.x;
      positions[1] = start.y;
      positions[2] = start.z;
      positions[3] = start.x;
      positions[4] = start.y;
      positions[5] = start.z;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xfff6dc,
        transparent: true,
        opacity: 0.95,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      fxGroup.add(line);
      shootingStars.push({ line, pos: start, vel, age: 0, life: 1.15 });
    };

    const spawnParticleBurst = (worldCenter: THREE.Vector3, colorHex: string) => {
      const count = isMobile ? 36 : 64;
      const pos = new Float32Array(count * 3);
      const vel = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        pos[i * 3] = worldCenter.x;
        pos[i * 3 + 1] = worldCenter.y;
        pos[i * 3 + 2] = worldCenter.z;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 4.5 + Math.random() * 9.5;
        vel[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
        vel[i * 3 + 1] = Math.sin(phi) * Math.sin(theta) * speed;
        vel[i * 3 + 2] = Math.cos(phi) * speed;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.85,
        map: softGlowTex,
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      fxGroup.add(points);
      activeBursts.push({ points, velocities: vel, age: 0, life: 1.2 });
    };

    const spawnLaunchTrail = (targetLocal: THREE.Vector3, colorHex: string) => {
      _trailEnd.copy(targetLocal);
      galaxyGroup.localToWorld(_trailEnd);
      _trailStart.copy(camera.position).add(new THREE.Vector3(0, -4, -6));

      const segments = 20;
      const positions = new Float32Array((segments + 1) * 3);
      for (let i = 0; i <= segments; i++) {
        positions[i * 3] = _trailStart.x;
        positions[i * 3 + 1] = _trailStart.y;
        positions[i * 3 + 2] = _trailStart.z;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: 0.95,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;

      const head = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: sparkleTex,
          color: new THREE.Color(colorHex),
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      head.position.copy(_trailStart);
      head.scale.setScalar(2.4);

      fxGroup.add(line, head);
      activeTrails.push({
        line,
        head,
        segments,
        start: _trailStart.clone(),
        end: _trailEnd.clone(),
        age: 0,
        duration: 0.9,
        colorHex,
        burstDone: false,
      });
    };

    const activeRareEvents: Array<{
      kind: 'supernova' | 'aurora' | 'wormhole';
      group: THREE.Group;
      age: number;
      life: number;
    }> = [];

    const spawnRareEvent = (typeIndex: number) => {
      const grp = new THREE.Group();
      const kind = typeIndex % 3 === 0 ? 'supernova' : typeIndex % 3 === 1 ? 'aurora' : 'wormhole';

      if (kind === 'supernova') {
        grp.position.set((Math.random() - 0.5) * 90, 12 + Math.random() * 24, -68 - Math.random() * 30);
        const flash = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: sparkleTex,
            color: 0xfff5d6,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        flash.scale.setScalar(18);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.2, 1.8, 48),
          new THREE.MeshBasicMaterial({
            color: 0x93c5fd,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        grp.add(flash, ring);
        fxGroup.add(grp);
        activeRareEvents.push({ kind, group: grp, age: 0, life: 4.5 });
      } else if (kind === 'aurora') {
        const cl = nebulaClusters[typeIndex % nebulaClusters.length];
        grp.position.copy(cl.center).add(new THREE.Vector3(0, 6, 8));
        for (let k = 0; k < 5; k++) {
          const sp = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: softGlowTex,
              color: k % 2 === 0 ? 0x2dd4bf : 0xc084fc,
              transparent: true,
              opacity: 0,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          sp.position.set((k - 2) * 9, Math.sin(k) * 4, 0);
          sp.scale.set(18, 36, 1);
          grp.add(sp);
        }
        fxGroup.add(grp);
        activeRareEvents.push({ kind, group: grp, age: 0, life: 7.0 });
      } else {
        grp.position.set((Math.random() - 0.5) * 65, 16 + Math.random() * 14, -48);
        const outerRing = new THREE.Mesh(
          new THREE.TorusGeometry(3.6, 0.24, 12, 48),
          new THREE.MeshBasicMaterial({
            color: 0xa855f7,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        const innerCore = new THREE.Mesh(
          new THREE.CircleGeometry(3.2, 32),
          new THREE.MeshBasicMaterial({
            color: 0x050214,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.92,
          }),
        );
        const swirl = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: softGlowTex,
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.7,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        swirl.scale.setScalar(11);
        grp.add(innerCore, outerRing, swirl);
        fxGroup.add(grp);
        activeRareEvents.push({ kind, group: grp, age: 0, life: 6.5 });
      }
    };

    // =========================================================================
    // 7. DIARY ENTRIES & CONSTELLATIONS INSIDE ROTATING GALAXY
    // =========================================================================
    const entriesGroup = new THREE.Group();
    const constellationGroup = new THREE.Group();
    galaxyGroup.add(constellationGroup, entriesGroup);

    const introCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-48, 50, 136),
      new THREE.Vector3(24, 32, 92),
      new THREE.Vector3(0, 25, 58),
    ]);

    // Dedicated textures for diary entries (kept alive until unmount)
    const entryGlowTex = createSoftGlowTexture('#FFFFFF', '#FFFFFF');
    const entrySparkleTex = createSparkleTexture();

    sceneRef.current = {
      renderer,
      composer,
      scene,
      camera,
      controls,
      galaxyGroup,
      entriesGroup,
      constellationGroup,
      clickables: [],
      shipHitMesh,
      animatedEntries: [],
      cameraAnimating: false,
      introActive: true,
      followShipUntil: 0,
      shipBoostUntil: 0,
      lastUserInteract: 0,
      maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
      glowTex: entryGlowTex,
      sparkleTex: entrySparkleTex,
      spawnLaunchTrail,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting (entries + spaceship)
    const raycaster = new THREE.Raycaster();
    let downPos = { x: 0, y: 0 };
    let lastHover = 0;

    const handlePointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!interactiveRef.current || !sceneRef.current) return;
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) return;

      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(_pointer, camera);
      const targets = [sceneRef.current.shipHitMesh, ...sceneRef.current.clickables];
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        if (hitObj.userData.isShip) {
          sceneRef.current.introActive = false;
          sceneRef.current.cameraAnimating = false;
          sceneRef.current.followShipUntil = performance.now() / 1000 + 5.5;
          sceneRef.current.lastUserInteract = performance.now() / 1000;
          return;
        }
        const page = hitObj.userData.page as SkyPage | undefined;
        if (page) {
          sceneRef.current.introActive = false;
          sceneRef.current.followShipUntil = 0;
          const local = mapEntryToGalaxy3D(page.x, page.y, pageSeed(page));
          _worldPos.set(local.x, local.y, local.z);
          sceneRef.current.galaxyGroup.localToWorld(_worldPos);
          _lookGoal.copy(_worldPos);
          const dir = _worldPos.clone().normalize();
          if (dir.lengthSq() < 0.01) dir.set(0, 0.3, 1);
          _camGoal.copy(_worldPos).addScaledVector(dir, 10.5);
          _camGoal.y += 3.2;
          sceneRef.current.cameraAnimating = true;
          onSelectRef.current(page);
        }
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!interactiveRef.current || !sceneRef.current) return;
      const now = performance.now();
      if (now - lastHover < 60) return;
      lastHover = now;

      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointer, camera);
      const targets = [sceneRef.current.shipHitMesh, ...sceneRef.current.clickables];
      const hits = raycaster.intersectObjects(targets, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);

    let lost = false;
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      setContextLost(true);
    };
    const handleContextRestored = () => {
      lost = false;
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
      bloomPass?.resolution.set(w, h);
    };
    window.addEventListener('resize', handleResize);

    let paused = document.hidden;
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();
    let simTime = 0;
    let shipU = 0;
    let shipRingTimer = 0.35;
    let shootingTimer = 1.6;
    let rareEventTimer = 7;
    let rareEventIdx = 0;

    const handleVisibility = () => {
      paused = document.hidden;
      if (!paused) {
        clock.getDelta();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;

      if (paused) {
        if (!isSoftwareGl) {
          frameId = requestAnimationFrame(tick);
        } else {
          frameId = window.setTimeout(tick, 250);
        }
        return;
      }

      // Don't render while the GL context is gone; just keep polling
      if (lost) {
        if (!isSoftwareGl) {
          frameId = requestAnimationFrame(tick);
        } else {
          frameId = window.setTimeout(tick, 250);
        }
        return;
      }

      const delta = Math.min(clock.getDelta(), 0.08);
      simTime += delta;
      const nowSec = performance.now() / 1000;
      const s = sceneRef.current;

      if (s) {
        // 1. Galactic rotation, breathing core, bloom
        galShaderMat.uniforms.uTime.value = simTime;
        laneMat.uniforms.uTime.value = simTime;
        bgShaderMat.uniforms.uTime.value = simTime;
        if (cinematicPass) {
          cinematicPass.uniforms.uTime.value = simTime;
        }

        galaxyGroup.rotation.y += delta * 0.018;
        spaceDust.rotation.y -= delta * 0.008;

        const breath = 1 + Math.sin(simTime * 1.15) * 0.09;
        for (let i = 0; i < coreSprites.length; i++) {
          const cs = coreSprites[i];
          cs.sprite.scale.set(cs.baseW * breath, cs.baseH * breath, 1);
          cs.sprite.material.opacity = cs.baseOp * (0.9 + 0.1 * Math.sin(simTime * 1.4 + i));
        }
        if (bloomPass) {
          bloomPass.strength = 0.32 + Math.sin(simTime * 1.15) * 0.04;
        }

        // 2. Nebulae
        for (let i = 0; i < nebulaSprites.length; i++) {
          const n = nebulaSprites[i];
          n.sprite.material.rotation += delta * n.speed;
          n.sprite.position.x = n.basePos.x + Math.sin(simTime * 0.08 + n.phase) * 3.5;
          n.sprite.position.y = n.basePos.y + Math.cos(simTime * 0.06 + n.phase) * 2.2;
          const colorBlend = 0.5 + 0.5 * Math.sin(simTime * 0.12 + n.phase);
          n.sprite.material.color.copy(n.colA).lerp(n.colB, colorBlend);
          n.sprite.material.opacity = n.baseOp * (0.78 + 0.22 * Math.sin(simTime * 0.25 + n.phase));
        }

        // 3. Hero spaceship
        const cycleBoost = simTime % 19 > 15.5 && simTime % 19 < 17.8;
        const isBoosting = cycleBoost || nowSec < s.shipBoostUntil;
        const shipSpeed = isBoosting ? 0.062 : 0.028;
        shipU = (shipU + delta * shipSpeed) % 1;

        shipCurve.getPointAt(shipU, heroShipGroup.position);
        shipCurve.getTangentAt(shipU, _shipTangent);
        _shipDummy.position.copy(heroShipGroup.position);
        _shipDummy.up.copy(_shipUp);
        _lookTmp.copy(heroShipGroup.position).add(_shipTangent);
        _shipDummy.lookAt(_lookTmp);
        heroShipGroup.quaternion.copy(_shipDummy.quaternion);

        const rollPhase = simTime % 14;
        if (rollPhase > 9.0 && rollPhase < 11.2) {
          const rollT = (rollPhase - 9.0) / 2.2;
          const smoothRoll = rollT * rollT * (3 - 2 * rollT);
          heroShipGroup.rotateZ(smoothRoll * Math.PI * 2);
        }

        const blink = Math.sin(simTime * 7.5) > 0.2 ? 1 : 0.15;
        portLightMat.color.setRGB(0.96 * blink, 0.25 * blink, 0.37 * blink);
        starboardLightMat.color.setRGB(0.2 * blink, 0.83 * blink, 0.6 * blink);
        const flameStretch = isBoosting
          ? 2.4 + Math.sin(simTime * 35) * 0.3
          : 1 + Math.sin(simTime * 22) * 0.15;
        leftFlame.scale.set(1, 1, flameStretch);
        rightFlame.scale.set(1, 1, flameStretch);
        shipPointLight.position.copy(heroShipGroup.position);
        shipPointLight.intensity = isBoosting ? 4.2 : 2.2;

        for (let i = trailCount - 1; i > 0; i--) {
          trailHistory[i].copy(trailHistory[i - 1]);
        }
        trailHistory[0].copy(heroShipGroup.position).addScaledVector(_shipTangent, -1.35);
        const shipTrailAttr = shipTrailGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < trailCount; i++) {
          shipTrailAttr.setXYZ(i, trailHistory[i].x, trailHistory[i].y, trailHistory[i].z);
        }
        shipTrailAttr.needsUpdate = true;
        shipTrailMat.size = isBoosting ? 1.35 : 0.85;

        if (isBoosting) {
          shipRingTimer -= delta;
          if (shipRingTimer <= 0) {
            _ringPos.copy(heroShipGroup.position).addScaledVector(_shipTangent, -1.4);
            spawnShockwave(_ringPos, '#38bdf8', 0.38, 2.7, 0.65, 0.42, heroShipGroup.quaternion);
            shipRingTimer = 0.34;
          }
        } else {
          shipRingTimer = 0.1;
        }

        for (let i = 0; i < bgShips.length; i++) {
          const bs = bgShips[i];
          const ang = simTime * bs.speed + bs.phase;
          bs.group.position.set(
            Math.cos(ang) * bs.radius,
            bs.height + Math.sin(ang * 2) * 4,
            Math.sin(ang) * bs.radius,
          );
          bs.group.rotation.y = -ang;
        }

        // 4. Planets, moon, asteroids
        for (let i = 0; i < orbitingPlanets.length; i++) {
          const p = orbitingPlanets[i];
          const ang = p.orbitPhase + simTime * p.orbitSpeed;
          p.group.position.set(
            p.orbitCenter.x + Math.cos(ang) * p.orbitRadius,
            p.orbitCenter.y + Math.sin(ang * 1.1) * p.verticalAmp,
            p.orbitCenter.z + Math.sin(ang) * p.orbitRadius,
          );
          p.mesh.rotation.y += delta * p.spinSpeed;
          p.mat.uniforms.uTime.value = simTime;
          p.mat.uniforms.uShipLightPos.value.copy(heroShipGroup.position);
          p.mat.uniforms.uShipLightStrength.value = isBoosting ? 2.6 : 1.4;
        }

        sunMat.uniforms.uTime.value = simTime;
        sunCoronaA.scale.setScalar(18 + Math.sin(simTime * 1.8) * 1.4);
        sunCoronaB.material.rotation += delta * 0.08;

        moonMat.uniforms.uTime.value = simTime;
        moonMat.uniforms.uShipLightPos.value.copy(heroShipGroup.position);
        moonMesh.position.set(
          Math.cos(simTime * 0.55) * 5.2,
          Math.sin(simTime * 0.55) * 1.4,
          Math.sin(simTime * 0.55) * 5.2,
        );
        moonMesh.rotation.y += delta * 0.35;

        for (let i = 0; i < asteroidCount; i++) {
          const ad = asteroidData[i];
          const ang = ad.angle + simTime * ad.speed;
          _asteroidPos.set(Math.cos(ang) * ad.radius, ad.yOff, Math.sin(ang) * ad.radius);
          _asteroidEuler.set(simTime * ad.rotSpeed, simTime * ad.rotSpeed * 0.7, 0);
          _asteroidQuat.setFromEuler(_asteroidEuler);
          _asteroidScale.setScalar(ad.scale);
          _asteroidMat4.compose(_asteroidPos, _asteroidQuat, _asteroidScale);
          asteroidBelt.setMatrixAt(i, _asteroidMat4);
        }
        asteroidBelt.instanceMatrix.needsUpdate = true;

        // 5. Comet
        const cometAng = simTime * 0.04 + 0.9;
        cometGroup.position.set(
          Math.cos(cometAng) * 96,
          24 + Math.sin(cometAng * 2) * 12,
          Math.sin(cometAng) * 86 - 20,
        );
        cometGroup.rotation.y = -cometAng + Math.PI / 2;

        // 6. Shooting stars
        shootingTimer -= delta;
        if (shootingTimer <= 0) {
          spawnShootingStar();
          shootingTimer = 2.4 + Math.random() * 3.4;
        }
        for (let i = shootingStars.length - 1; i >= 0; i--) {
          const st = shootingStars[i];
          st.age += delta;
          st.pos.addScaledVector(st.vel, delta);
          const posAttr = st.line.geometry.getAttribute('position') as THREE.BufferAttribute;
          posAttr.setXYZ(0, st.pos.x, st.pos.y, st.pos.z);
          posAttr.setXYZ(
            1,
            st.pos.x - st.vel.x * 0.24,
            st.pos.y - st.vel.y * 0.24,
            st.pos.z - st.vel.z * 0.24,
          );
          posAttr.needsUpdate = true;
          (st.line.material as THREE.LineBasicMaterial).opacity = Math.max(
            0,
            1 - st.age / st.life,
          );
          if (st.age >= st.life) {
            fxGroup.remove(st.line);
            st.line.geometry.dispose();
            (st.line.material as THREE.Material).dispose();
            shootingStars.splice(i, 1);
          }
        }

        // 7. Rare events
        rareEventTimer -= delta;
        if (rareEventTimer <= 0) {
          spawnRareEvent(rareEventIdx++);
          rareEventTimer = 24 + Math.random() * 22;
        }
        for (let i = activeRareEvents.length - 1; i >= 0; i--) {
          const ev = activeRareEvents[i];
          ev.age += delta;
          const p = Math.min(1, ev.age / ev.life);
          if (ev.kind === 'supernova') {
            const flash = ev.group.children[0] as THREE.Sprite;
            const ring = ev.group.children[1] as THREE.Mesh;
            flash.scale.setScalar(18 * (1 - p * 0.5));
            flash.material.opacity = Math.sin(p * Math.PI);
            ring.scale.setScalar(1 + p * 16);
            (ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - p);
          } else if (ev.kind === 'aurora') {
            const env = Math.sin(p * Math.PI);
            ev.group.children.forEach((child, idx) => {
              const sp = child as THREE.Sprite;
              sp.position.y = Math.sin(simTime * 1.4 + idx) * 4;
              sp.material.opacity = env * 0.24;
            });
          } else {
            const env = Math.sin(p * Math.PI);
            ev.group.scale.setScalar(Math.max(0.0001, env));
            ev.group.rotation.z += delta * 1.8;
          }
          if (ev.age >= ev.life) {
            fxGroup.remove(ev.group);
            ev.group.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (m.geometry) m.geometry.dispose();
              if (m.material) {
                if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
                else m.material.dispose();
              }
            });
            activeRareEvents.splice(i, 1);
          }
        }

        // 8. Launch trails, shockwaves, bursts
        for (let i = activeTrails.length - 1; i >= 0; i--) {
          const tr = activeTrails[i];
          tr.age += delta;
          const p = Math.min(1, tr.age / tr.duration);
          const easedP = 1 - Math.pow(1 - p, 2);
          const tailP = Math.max(0, easedP - 0.34);

          const posAttr = tr.line.geometry.getAttribute('position') as THREE.BufferAttribute;
          for (let k = 0; k <= tr.segments; k++) {
            const segT = THREE.MathUtils.lerp(tailP, easedP, k / tr.segments);
            const px = THREE.MathUtils.lerp(tr.start.x, tr.end.x, segT);
            const py =
              THREE.MathUtils.lerp(tr.start.y, tr.end.y, segT) + Math.sin(segT * Math.PI) * 7.5;
            const pz = THREE.MathUtils.lerp(tr.start.z, tr.end.z, segT);
            posAttr.setXYZ(k, px, py, pz);
            if (k === tr.segments) {
              tr.head.position.set(px, py, pz);
              tr.head.scale.setScalar(2.4 + Math.sin(p * Math.PI) * 1.1);
            }
          }
          posAttr.needsUpdate = true;

          if (p >= 1) {
            if (!tr.burstDone) {
              tr.burstDone = true;
              spawnParticleBurst(tr.end, tr.colorHex);
              spawnShockwave(tr.end, tr.colorHex, 0.55, 5.4, 0.95, 0.72);
            }
            fxGroup.remove(tr.line, tr.head);
            tr.line.geometry.dispose();
            (tr.line.material as THREE.Material).dispose();
            tr.head.material.dispose();
            activeTrails.splice(i, 1);
          }
        }

        for (let i = activeShockwaves.length - 1; i >= 0; i--) {
          const sw = activeShockwaves[i];
          sw.age += delta;
          const p = Math.min(1, sw.age / sw.life);
          const eased = 1 - Math.pow(1 - p, 2);
          sw.mesh.scale.setScalar(THREE.MathUtils.lerp(sw.startScale, sw.endScale, eased));
          if (sw.billboard) {
            sw.mesh.quaternion.copy(camera.quaternion);
          }
          (sw.mesh.material as THREE.MeshBasicMaterial).opacity =
            sw.maxOpacity * Math.pow(1 - p, 1.5);
          if (sw.age >= sw.life) {
            fxGroup.remove(sw.mesh);
            sw.mesh.geometry.dispose();
            (sw.mesh.material as THREE.Material).dispose();
            activeShockwaves.splice(i, 1);
          }
        }

        for (let i = activeBursts.length - 1; i >= 0; i--) {
          const b = activeBursts[i];
          b.age += delta;
          const attr = b.points.geometry.getAttribute('position') as THREE.BufferAttribute;
          for (let k = 0; k < attr.count; k++) {
            attr.setXYZ(
              k,
              attr.getX(k) + b.velocities[k * 3] * delta,
              attr.getY(k) + b.velocities[k * 3 + 1] * delta,
              attr.getZ(k) + b.velocities[k * 3 + 2] * delta,
            );
          }
          attr.needsUpdate = true;
          (b.points.material as THREE.PointsMaterial).opacity = Math.max(
            0,
            1 - b.age / b.life,
          );
          if (b.age >= b.life) {
            fxGroup.remove(b.points);
            b.points.geometry.dispose();
            (b.points.material as THREE.Material).dispose();
            activeBursts.splice(i, 1);
          }
        }

        // 9. Camera choreography
        if (s.introActive) {
          const introP = Math.min(1, simTime / 4.2);
          const eased = 1 - Math.pow(1 - introP, 3);
          introCurve.getPointAt(eased, _camGoal);
          camera.position.lerp(_camGoal, Math.min(1, delta * 4.5));
          controls.target.lerp(_lookGoal.set(0, 0, 0), Math.min(1, delta * 4.5));
          if (introP >= 1) {
            s.introActive = false;
          }
        } else if (nowSec < s.followShipUntil) {
          _followCam.copy(heroShipGroup.position).addScaledVector(_shipTangent, -7.5);
          _followCam.x += 2.4;
          _followCam.y += 2.2;
          camera.position.lerp(_followCam, Math.min(1, delta * 4.5));
          controls.target.lerp(heroShipGroup.position, Math.min(1, delta * 5.5));
          if (nowSec + delta >= s.followShipUntil) {
            _camGoal.set(0, 25, 58);
            _lookGoal.set(0, 0, 0);
            s.cameraAnimating = true;
          }
        } else if (s.cameraAnimating) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 3.8, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 3.8, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 3.8, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _lookGoal.x, 3.8, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _lookGoal.y, 3.8, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _lookGoal.z, 3.8, delta);

          if (
            camera.position.distanceTo(_camGoal) < 0.14 &&
            controls.target.distanceTo(_lookGoal) < 0.14
          ) {
            s.cameraAnimating = false;
          }
        } else if (interactiveRef.current && nowSec - s.lastUserInteract > 3.5) {
          _idleOffset.copy(camera.position).sub(controls.target);
          _idleOffset.applyAxisAngle(_shipUp, delta * 0.028);
          camera.position.copy(controls.target).add(_idleOffset);
        }

        // 10. Per-entry animation
        for (let i = 0; i < s.animatedEntries.length; i++) {
          const item = s.animatedEntries[i];
          const t = simTime + (pageSeed(item.page) % 10);

          // `born` may come from performance.now() or Date.now(); handle both and clamp
          const bornMs = item.page.born > 0 ? item.page.born : 0;
          let birthProgress = 1;
          if (bornMs > 0) {
            const nowMs = bornMs > 1e12 ? Date.now() : performance.now();
            birthProgress = THREE.MathUtils.clamp((nowMs - bornMs) / 900, 0, 1);
          }
          const birthEase = 1 - Math.pow(1 - birthProgress, 3);

          let pulse = 1;
          if (item.page.mood === 'sad' || item.page.color === '#7ab8ff') {
            pulse = 1 + Math.sin(t * 1.15) * 0.13;
          } else if (item.page.mood === 'happy' || item.page.color === '#ffd98a') {
            pulse = 1 + Math.sin(t * 3.1) * 0.09;
          } else {
            pulse = 1 + Math.sin(t * 1.9) * 0.06;
          }
          item.group.scale.setScalar(Math.max(0.0001, item.baseScale * pulse * birthEase));

          if (item.page.kind === 'galaxy' || item.page.kind === 'blackhole') {
            item.group.rotation.y += delta * 0.55;
          } else {
            item.group.rotation.y += delta * 0.18;
          }

          if (item.sparks) {
            for (let k = 0; k < item.sparks.length; k++) {
              const sp = item.sparks[k];
              const ang = t * 3.3 + k * ((Math.PI * 2) / item.sparks.length);
              const rad = 1.15 + Math.sin(t * 4.5 + k) * 0.14;
              sp.position.set(
                Math.cos(ang) * rad,
                Math.sin(ang * 1.5) * 0.4,
                Math.sin(ang) * rad,
              );
            }
          }
          if (item.nebulaSprites) {
            for (let k = 0; k < item.nebulaSprites.length; k++) {
              item.nebulaSprites[k].material.rotation += delta * (k % 2 === 0 ? 0.14 : -0.11);
            }
          }
        }

        controls.update();
        if (composer) {
          composer.render();
        } else {
          renderer.render(scene, camera);
        }
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (rebuildEntriesRef.current) {
      rebuildEntriesRef.current();
    }
    tick();

    const photoCache = photoTexCache.current;

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();

      disposeGroup(entriesGroup);
      disposeGroup(constellationGroup);
      photoCache.forEach((e) => e.tex.dispose());
      photoCache.clear();
      entryGlowTex.dispose();
      entrySparkleTex.dispose();

      galGeo.dispose();
      galShaderMat.dispose();
      laneGeo.dispose();
      laneMat.dispose();
      diskGeo.dispose();
      diskMat.dispose();
      bgGeo.dispose();
      bgShaderMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      planetSphereGeo.dispose();
      planetMaterials.forEach((m) => m.dispose());
      ringGeos.forEach((g) => g.dispose());
      ringMats.forEach((m) => m.dispose());
      asteroidGeo.dispose();
      asteroidMat.dispose();
      shipTrailGeo.dispose();
      shipTrailMat.dispose();
      cometTailGeo.dispose();
      cometTailMat.dispose();
      cometHeadGeo.dispose();
      cometHeadMat.dispose();
      cometComaMat.dispose();
      bgShipGeo.dispose();
      bgShipBodyMat.dispose();
      bgShipBeaconMats.forEach((m) => m.dispose());
      hullMat.dispose();
      wingMat.dispose();
      cockpitMat.dispose();
      thrusterMat.dispose();
      portLightMat.dispose();
      starboardLightMat.dispose();
      wingGeo.dispose();
      finGeo.dispose();
      nacelleGeo.dispose();
      flameGeo.dispose();
      navGeo.dispose();
      sunCoronaA.material.dispose();
      sunCoronaB.material.dispose();
      softGlowTex.dispose();
      diskGlowTex.dispose();
      sparkleTex.dispose();
      coreSprites.forEach((cs) => cs.sprite.material.dispose());
      nebulaSprites.forEach((n) => n.sprite.material.dispose());
      activeTrails.forEach((tr) => {
        tr.line.geometry.dispose();
        (tr.line.material as THREE.Material).dispose();
        tr.head.material.dispose();
      });
      activeShockwaves.forEach((sw) => {
        sw.mesh.geometry.dispose();
        (sw.mesh.material as THREE.Material).dispose();
      });
      activeBursts.forEach((b) => {
        b.points.geometry.dispose();
        (b.points.material as THREE.Material).dispose();
      });
      shootingStars.forEach((st) => {
        st.line.geometry.dispose();
        (st.line.material as THREE.Material).dispose();
      });

      envRT.dispose();
      scene.environment = null;
      bloomPass?.dispose();
      composer?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      sceneRef.current = null;
    };
  }, []);

  // Keep orbit controls in sync with `interactive` (disabled while modals are open)
  useEffect(() => {
    if (sceneRef.current) sceneRef.current.controls.enabled = interactive;
  }, [interactive]);

  // Sync saved entries into the 3D galaxy whenever pages or currentUserId updates
  useEffect(() => {
    const rebuild = () => {
      const s = sceneRef.current;
      if (!s) return;

      disposeGroup(s.entriesGroup);
      disposeGroup(s.constellationGroup);
      s.clickables = [];
      s.animatedEntries = [];

      const glowTex = s.glowTex;
      const sparkleTex = s.sparkleTex;
      const texLoader = new THREE.TextureLoader();
      const cache = photoTexCache.current;

      const tagGroups = new Map<string, Array<{ x: number; y: number; z: number }>>();

      pages.forEach((page) => {
        const seed = pageSeed(page);
        const pos = mapEntryToGalaxy3D(page.x, page.y, seed);
        const group = new THREE.Group();
        group.position.set(pos.x, pos.y, pos.z);

        const col = new THREE.Color(page.color || '#ffd98a');
        const isLong = (page.text || '').trim().length >= 120;
        const baseScale = page.photoDataUrl ? 1.48 : isLong ? 1.4 : 1.05;
        const sparks: THREE.Mesh[] = [];
        const nebulaSprites: THREE.Sprite[] = [];

        if (page.kind === 'planet' || page.photoDataUrl) {
          const sphereGeo = new THREE.SphereGeometry(0.7, 26, 26);
          const planetMat = new THREE.MeshStandardMaterial({
            color: page.photoDataUrl ? 0xffffff : col,
            roughness: 0.42,
            metalness: 0.12,
            emissive: col,
            emissiveIntensity: page.photoDataUrl ? 0.22 : 0.42,
          });
          if (page.photoDataUrl) {
            let entry = cache.get(page.id);
            if (!entry || entry.url !== page.photoDataUrl) {
              entry?.tex.dispose();
              const tex = texLoader.load(page.photoDataUrl);
              tex.colorSpace = THREE.SRGBColorSpace;
              tex.anisotropy = s.maxAnisotropy;
              entry = { url: page.photoDataUrl, tex };
              cache.set(page.id, entry);
            }
            planetMat.map = entry.tex;
          }
          group.add(new THREE.Mesh(sphereGeo, planetMat));

          const atmoMesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.84, 20, 20),
            new THREE.MeshBasicMaterial({
              color: col,
              transparent: true,
              opacity: 0.26,
              depthWrite: false,
            }),
          );
          group.add(atmoMesh);

          const ringMesh = new THREE.Mesh(
            new THREE.TorusGeometry(1.12, 0.04, 8, 40),
            new THREE.MeshStandardMaterial({
              color: col,
              emissive: col,
              emissiveIntensity: 0.6,
              roughness: 0.25,
              metalness: 0.7,
            }),
          );
          ringMesh.rotation.x = Math.PI / 2.6;
          ringMesh.rotation.y = 0.35;
          group.add(ringMesh);
        } else if (page.kind === 'nebula') {
          const core = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.4, 1),
            new THREE.MeshStandardMaterial({
              color: 0xffffff,
              emissive: col,
              emissiveIntensity: 1.65,
              roughness: 0.25,
            }),
          );
          group.add(core);

          for (let n = 0; n < 3; n++) {
            const sp = new THREE.Sprite(
              new THREE.SpriteMaterial({
                map: glowTex,
                color: col,
                transparent: true,
                opacity: 0.56 - n * 0.08,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              }),
            );
            sp.scale.set(3.1 + n * 0.9, 2.2 + n * 0.65, 1);
            sp.position.set((n - 1) * 0.22, (n % 2 === 0 ? 1 : -1) * 0.14, 0);
            group.add(sp);
            nebulaSprites.push(sp);
          }
        } else if (page.kind === 'blackhole') {
          const horizon = new THREE.Mesh(
            new THREE.SphereGeometry(0.45, 24, 24),
            new THREE.MeshBasicMaterial({ color: 0x000000 }),
          );
          group.add(horizon);

          const disk = new THREE.Mesh(
            new THREE.TorusGeometry(0.88, 0.095, 10, 44),
            new THREE.MeshBasicMaterial({
              color: col,
              transparent: true,
              opacity: 0.92,
            }),
          );
          disk.rotation.x = Math.PI / 2.3;
          group.add(disk);

          const halo = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: glowTex,
              color: col,
              transparent: true,
              opacity: 0.62,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          halo.scale.set(3.1, 3.1, 1);
          group.add(halo);
        } else if (page.kind === 'galaxy') {
          const miniCount = 120;
          const miniPos = new Float32Array(miniCount * 3);
          for (let i = 0; i < miniCount; i++) {
            const arm = i % 2;
            const u = i / miniCount;
            const ang = u * 5.2 + arm * Math.PI;
            const r = 0.22 + u * 1.15;
            miniPos[i * 3] = Math.cos(ang) * r;
            miniPos[i * 3 + 1] = ((i % 5) - 2) * 0.04;
            miniPos[i * 3 + 2] = Math.sin(ang) * r;
          }
          const miniGeo = new THREE.BufferGeometry();
          miniGeo.setAttribute('position', new THREE.BufferAttribute(miniPos, 3));
          const miniPts = new THREE.Points(
            miniGeo,
            new THREE.PointsMaterial({
              size: 0.28,
              map: glowTex,
              color: col,
              transparent: true,
              opacity: 0.95,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          group.add(miniPts);

          const coreGlow = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: glowTex,
              color: new THREE.Color('#fff5dc'),
              transparent: true,
              opacity: 0.95,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          coreGlow.scale.set(1.85, 1.85, 1);
          group.add(coreGlow);
        } else if (page.kind === 'comet') {
          const head = new THREE.Mesh(
            new THREE.SphereGeometry(0.35, 16, 16),
            new THREE.MeshBasicMaterial({ color: 0xffffff }),
          );
          group.add(head);

          const tail = new THREE.Mesh(
            new THREE.ConeGeometry(0.28, 1.95, 14, 1, true),
            new THREE.MeshBasicMaterial({
              color: col,
              transparent: true,
              opacity: 0.65,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
          tail.position.set(0.75, 0.45, 0);
          tail.rotation.z = -Math.PI / 3;
          group.add(tail);

          const halo = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: glowTex,
              color: col,
              transparent: true,
              opacity: 0.88,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          halo.scale.set(2.4, 2.4, 1);
          group.add(halo);
        } else {
          const starCore = new THREE.Mesh(
            new THREE.OctahedronGeometry(isLong ? 0.48 : 0.34, 1),
            new THREE.MeshStandardMaterial({
              color: 0xffffff,
              emissive: col,
              emissiveIntensity: 1.95,
              roughness: 0.18,
            }),
          );
          group.add(starCore);

          const flare = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: sparkleTex,
              color: col,
              transparent: true,
              opacity: 1,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          flare.scale.setScalar(isLong ? 3.2 : 2.4);
          group.add(flare);
        }

        // Warm orange-pink sparks for angry entries
        if (page.mood === 'angry' || page.color === '#ff7aa8') {
          const spGeo = new THREE.TetrahedronGeometry(0.1, 0);
          const spMat = new THREE.MeshBasicMaterial({ color: 0xff9f68 });
          for (let k = 0; k < 3; k++) {
            const sp = new THREE.Mesh(spGeo, spMat);
            group.add(sp);
            sparks.push(sp);
          }
        }

        // Subtle owner orbit ring
        const isOwnEntry =
          typeof page.isOwner === 'boolean'
            ? page.isOwner
            : Boolean(currentUserId && page.userId === currentUserId);
        if (isOwnEntry) {
          const ownRing = new THREE.Mesh(
            new THREE.RingGeometry(1.25, 1.33, 32),
            new THREE.MeshBasicMaterial({
              color: 0xf3ead8,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.5,
            }),
          );
          ownRing.rotation.x = Math.PI / 2;
          group.add(ownRing);
        }

        // Generous invisible hitbox
        const hitMesh = new THREE.Mesh(
          new THREE.SphereGeometry(1.6, 10, 10),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitMesh.userData.page = page;
        group.add(hitMesh);
        s.clickables.push(hitMesh);

        group.scale.setScalar(baseScale);
        s.entriesGroup.add(group);
        s.animatedEntries.push({
          group,
          page,
          baseScale,
          sparks: sparks.length > 0 ? sparks : undefined,
          nebulaSprites: nebulaSprites.length > 0 ? nebulaSprites : undefined,
        });

        extractHashtags(page.text, page.tags).forEach((tag) => {
          const arr = tagGroups.get(tag) || [];
          arr.push(pos);
          tagGroups.set(tag, arr);
        });
      });

      // Constellation lines linking entries with matching tags
      const lineCoords: number[] = [];
      tagGroups.forEach((pts) => {
        if (pts.length < 2) return;
        for (let i = 0; i < pts.length - 1; i++) {
          lineCoords.push(
            pts[i].x,
            pts[i].y,
            pts[i].z,
            pts[i + 1].x,
            pts[i + 1].y,
            pts[i + 1].z,
          );
        }
      });
      if (lineCoords.length > 0) {
        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineCoords, 3));
        const lineMat = new THREE.LineBasicMaterial({
          color: 0xfde68a,
          transparent: true,
          opacity: 0.42,
        });
        s.constellationGroup.add(new THREE.LineSegments(lineGeo, lineMat));
      }

      // Drop cached photo textures for pages that no longer exist
      const live = new Set(pages.map((p) => p.id));
      cache.forEach((entry, id) => {
        if (!live.has(id)) {
          entry.tex.dispose();
          cache.delete(id);
        }
      });
    };

    rebuildEntriesRef.current = rebuild;
    rebuild();
  }, [pages, currentUserId]);

  return (
    <>
      <div
        ref={mountRef}
        aria-label="3D Rant Galaxy sky"
        className="fixed inset-0 z-0 w-full h-full touch-none"
      />
      {contextLost && (
        <div className="fixed inset-0 z-[1] flex items-center justify-center bg-[#02030a]/90 text-[#f3ead8]/80 text-sm pointer-events-none">
          restoring galaxy...
        </div>
      )}
    </>
  );
});
