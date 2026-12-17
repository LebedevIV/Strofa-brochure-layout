import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  RotateCcw,
} from 'lucide-react';
import type { BookletSettings, ChapbookPage } from '../types/chapbook';
import { computePrintGeometry, getBookletSpreads } from '../utils/imposition';
import {
  loadIllustrationImage,
  renderChapbookPageToCanvas,
} from '../utils/pageRenderer';

interface Booklet3DViewerProps {
  pages: ChapbookPage[];
  settings: BookletSettings;
  initialPageNumber: number;
  isDarkTheme: boolean;
  onOpenPageInEditor?: (pageNumber: number) => void;
}

type CameraPreset = 'reading' | 'isometric' | 'spine' | 'cover';

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  reading: { pos: [0, 3.65, 2.85], target: [0, -0.06, 0.18], label: 'Чтение' },
  isometric: { pos: [2.65, 2.8, 3.05], target: [0, 0.04, 0.12], label: 'Изометрия' },
  spine: { pos: [-2.2, 1.45, -2.35], target: [0, 0.05, 0], label: 'Корешок' },
  cover: { pos: [0.55, 2.95, 2.65], target: [0.25, 0.02, 0.14], label: 'Обложка' },
};

const _scratchPos = new THREE.Vector3();
const _scratchTarget = new THREE.Vector3();

function createDeskSurfaceTexture(isDark: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 360);
    if (isDark) {
      grad.addColorStop(0, '#1D1D24');
      grad.addColorStop(0.65, '#131318');
      grad.addColorStop(1, '#0D0D11');
    } else {
      grad.addColorStop(0, '#ECE8DF');
      grad.addColorStop(0.65, '#E2DDD2');
      grad.addColorStop(1, '#D5CFC2');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0,0,0,0.48)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPageEdgeTexture(paperHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = paperHex;
    ctx.fillRect(0, 0, 64, 128);
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    for (let y = 0; y < 128; y += 4) {
      ctx.fillRect(0, y, 64, 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Applies a realistic open-book arched curvature to a subdivided page PlaneGeometry
 * anchored at the spine (x=0).
 */
function createArchedPageGeometry(
  pageW: number,
  pageH: number,
  side: 'left' | 'right',
  segX = 20
): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(pageW, pageH, segX, 2);
  // Rotate plane to lie flat on XZ plane facing +Y
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const rawX = pos.getX(i); // -pageW/2 .. +pageW/2
    // Shift so inner spine edge is at x=0
    const u = (rawX + pageW / 2) / pageW; // 0 .. 1
    let x: number;
    let distFromSpine: number;
    if (side === 'right') {
      x = u * pageW; // 0 .. +pageW
      distFromSpine = u;
    } else {
      x = (u - 1) * pageW; // -pageW .. 0
      distFromSpine = 1 - u;
    }
    // Natural paper bulge near spine crease
    const archY = Math.sin(distFromSpine * Math.PI) * 0.065 * (1 - distFromSpine * 0.35);
    pos.setX(i, x);
    pos.setY(i, archY);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

/**
 * Updates vertices of a turning leaf geometry for turnProgress in [0, 1]
 * (0 = resting on right side, 0.5 = arched vertically above spine, 1 = resting on left side).
 */
function deformTurningLeaf(
  geom: THREE.BufferGeometry,
  baseU: Float32Array,
  pageW: number,
  turnProgress: number,
  baseY: number,
  normalOffset = 0
) {
  const pos = geom.attributes.position;
  const angle = turnProgress * Math.PI; // 0 (right) -> PI (left)
  const curlStrength = Math.sin(angle) * 0.24;

  for (let i = 0; i < pos.count; i += 1) {
    const u = baseU[i]; // 0 at spine .. 1 at fore-edge (identical for front & back faces)
    const dist = u * pageW;
    // Slight lag near outer edge produces authentic flexible paper bend
    const localAngle = Math.max(
      0,
      Math.min(Math.PI, angle - Math.sin(angle) * 0.34 * u * u)
    );
    const nx = -Math.sin(localAngle);
    const ny = Math.cos(localAngle);
    const x = Math.cos(localAngle) * dist + nx * normalOffset;
    const y =
      baseY +
      Math.sin(localAngle) * dist +
      Math.sin(u * Math.PI) * (0.065 + curlStrength) +
      ny * normalOffset;
    pos.setX(i, x);
    pos.setY(i, y);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
}

export const Booklet3DViewer: React.FC<Booklet3DViewerProps> = ({
  pages,
  settings,
  initialPageNumber,
  isDarkTheme,
  onOpenPageInEditor,
}) => {
  const spreads = useMemo(() => getBookletSpreads(pages.length), [pages.length]);
  const initialSpread = useMemo(() => {
    const idx = spreads.findIndex(
      (s) => s.leftPage === initialPageNumber || s.rightPage === initialPageNumber
    );
    return idx >= 0 ? idx : 0;
  }, [spreads, initialPageNumber]);

  const [spreadIndex, setSpreadIndex] = useState<number>(initialSpread);
  const [dockExpanded, setDockExpanded] = useState<boolean>(true);
  const [activePreset, setActivePreset] = useState<CameraPreset>('reading');
  const [webglFailed, setWebglFailed] = useState<boolean>(false);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const pagesRef = useRef(pages);
  const settingsRef = useRef(settings);
  const spreadsRef = useRef(spreads);
  const isDarkRef = useRef(isDarkTheme);
  const didMountThemeRef = useRef(false);
  const didMountContentRef = useRef(false);

  pagesRef.current = pages;
  settingsRef.current = settings;
  spreadsRef.current = spreads;
  isDarkRef.current = isDarkTheme;

  // Imperative scene API ref so React UI updates never tear down WebGL
  const sceneApiRef = useRef<{
    goToSpread: (targetIdx: number) => void;
    setCameraPreset: (preset: CameraPreset) => void;
    refreshContent: () => void;
    updateTheme: (dark: boolean) => void;
  } | null>(null);

  // Clamp spread index if sheet count shrinks
  useEffect(() => {
    if (spreadIndex >= spreads.length) {
      setSpreadIndex(spreads.length - 1);
    }
  }, [spreadIndex, spreads.length]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL (SwiftShader / llvmpipe) per Three.js skill
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(container.clientWidth, 320);
    const initH = Math.max(container.clientHeight, 320);
    renderer.setSize(initW, initH);

    const canvasEl = renderer.domElement;
    canvasEl.style.display = 'block';
    canvasEl.style.width = '100%';
    canvasEl.style.height = '100%';
    container.appendChild(canvasEl);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    const handleContextRestored = () => {
      setWebglFailed(false);
    };
    canvasEl.addEventListener('webglcontextlost', handleContextLost);
    canvasEl.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const bgHex = isDarkRef.current ? 0x101014 : 0xe9e5dc;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.085);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.1, 40);
    camera.position.set(...CAMERA_PRESETS.reading.pos);

    const controls = new OrbitControls(camera, canvasEl);
    controls.target.set(...CAMERA_PRESETS.reading.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 1.6;
    controls.maxDistance = 7.5;
    controls.update();

    // 3-point warm/cool studio lighting rig calibrated for crisp paper & deep ink contrast
    const hemiLight = new THREE.HemisphereLight(0xe4ecff, 0x2c2824, 0.56);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e4, 1.15);
    keyLight.position.set(2.8, 5.4, 2.6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -3.2;
    keyLight.shadow.camera.right = 3.2;
    keyLight.shadow.camera.top = 3.2;
    keyLight.shadow.camera.bottom = -3.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xc2d6ff, 0.42);
    rimLight.position.set(-3.2, 2.4, -2.8);
    scene.add(rimLight);

    // Studio tabletop surface
    let deskTex = createDeskSurfaceTexture(isDarkRef.current);
    const deskMat = new THREE.MeshStandardMaterial({
      map: deskTex,
      roughness: 0.88,
      metalness: 0.04,
      color: 0xffffff,
    });
    const deskMesh = new THREE.Mesh(new THREE.CircleGeometry(9, 48), deskMat);
    deskMesh.rotation.x = -Math.PI / 2;
    deskMesh.position.y = -0.05;
    deskMesh.receiveShadow = true;
    scene.add(deskMesh);

    // Grounded contact shadow disc
    const shadowTex = createContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 3.1),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.025;
    scene.add(shadowPlane);

    // --- Composite 3D Booklet Group ---
    const bookGroup = new THREE.Group();
    scene.add(bookGroup);

    const geomMeta = computePrintGeometry(settingsRef.current);
    const aspect = geomMeta.pageWidthMm / Math.max(geomMeta.pageHeightMm, 1);
    const pageH = 1.95;
    const pageW = Math.min(1.65, Math.max(0.95, pageH * aspect));
    const maxStackH = Math.min(0.18, Math.max(0.035, settingsRef.current.sheetCount * 0.011));

    const edgeTex = createPageEdgeTexture(settingsRef.current.paperTint);
    const blockMat = new THREE.MeshStandardMaterial({
      map: edgeTex,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.02,
    });

    // Left & Right page block stacks (gives physical volume proportional to sheet count)
    const leftStackGeo = new THREE.BoxGeometry(pageW, 1, pageH);
    const rightStackGeo = new THREE.BoxGeometry(pageW, 1, pageH);
    const leftStackMesh = new THREE.Mesh(leftStackGeo, blockMat);
    const rightStackMesh = new THREE.Mesh(rightStackGeo, blockMat);
    leftStackMesh.castShadow = true;
    leftStackMesh.receiveShadow = true;
    rightStackMesh.castShadow = true;
    rightStackMesh.receiveShadow = true;
    bookGroup.add(leftStackMesh, rightStackMesh);

    // Center saddle-stitch spine crease rod
    const spineMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(settingsRef.current.paperTint).multiplyScalar(0.84),
      roughness: 0.78,
      metalness: 0.04,
    });
    const spineMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, pageH + 0.008, 16),
      spineMat
    );
    spineMesh.rotation.x = Math.PI / 2;
    spineMesh.position.set(0, 0.012, 0);
    bookGroup.add(spineMesh);

    // 2 Brushed Steel Saddle-Stitch Staples on Spine (high metalness -> reflects RoomEnvironment!)
    const stapleMat = new THREE.MeshStandardMaterial({
      color: 0xd9dde2,
      metalness: 0.92,
      roughness: 0.22,
    });
    const stapleGeo = new THREE.CapsuleGeometry(0.008, 0.14, 6, 10);
    const stapleTop = new THREE.Mesh(stapleGeo, stapleMat);
    stapleTop.rotation.x = Math.PI / 2;
    stapleTop.position.set(0, 0.026, -pageH * 0.24);
    const stapleBottom = new THREE.Mesh(stapleGeo, stapleMat);
    stapleBottom.rotation.x = Math.PI / 2;
    stapleBottom.position.set(0, 0.026, pageH * 0.24);
    bookGroup.add(stapleTop, stapleBottom);

    // Resting Left & Right arched open pages (low envMapIntensity keeps paper matte and ink deep black)
    const leftPageGeo = createArchedPageGeometry(pageW, pageH, 'left', 18);
    const rightPageGeo = createArchedPageGeometry(pageW, pageH, 'right', 18);
    const leftPageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.14,
    });
    const rightPageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.14,
    });
    const leftPageMesh = new THREE.Mesh(leftPageGeo, leftPageMat);
    const rightPageMesh = new THREE.Mesh(rightPageGeo, rightPageMat);
    leftPageMesh.receiveShadow = true;
    rightPageMesh.receiveShadow = true;
    bookGroup.add(leftPageMesh, rightPageMesh);

    // Animated Turning Leaf (Front + Back meshes sharing identical spatial baseU deformation)
    const turnFrontGeo = new THREE.PlaneGeometry(pageW, pageH, 24, 2);
    turnFrontGeo.rotateX(-Math.PI / 2);
    const turnBackGeo = new THREE.PlaneGeometry(pageW, pageH, 24, 2);
    turnBackGeo.rotateX(-Math.PI / 2);

    // Capture unflipped spatial U (0 at spine -> 1 at fore-edge) before flipping back-face UV
    const frontUv = turnFrontGeo.attributes.uv;
    const turningLeafBaseU = new Float32Array(frontUv.count);
    for (let i = 0; i < frontUv.count; i += 1) {
      turningLeafBaseU[i] = frontUv.getX(i);
    }

    // Flip back-face UV horizontally so the verso reads left-to-right once turned
    const backUv = turnBackGeo.attributes.uv;
    for (let i = 0; i < backUv.count; i += 1) {
      backUv.setX(i, 1 - backUv.getX(i));
    }
    backUv.needsUpdate = true;

    const turnFrontMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.14,
      side: THREE.FrontSide,
    });
    const turnBackMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.14,
      side: THREE.BackSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });

    const turnFrontMesh = new THREE.Mesh(turnFrontGeo, turnFrontMat);
    const turnBackMesh = new THREE.Mesh(turnBackGeo, turnBackMat);
    turnFrontMesh.visible = false;
    turnBackMesh.visible = false;
    turnFrontMesh.castShadow = true;
    bookGroup.add(turnFrontMesh, turnBackMesh);

    // Texture cache for rendered pages
    const textureCache = new Map<string, THREE.CanvasTexture>();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const getPageTexture = (pageNumber: number | null, side: 'left' | 'right') => {
      if (!pageNumber) return null;
      const key = `${pageNumber}_${side}`;
      const cached = textureCache.get(key);
      if (cached) return cached;

      const pageObj =
        pagesRef.current.find((p) => p.pageNumber === pageNumber) || pagesRef.current[0];
      if (!pageObj) return null;

      const canvas = renderChapbookPageToCanvas(pageObj, settingsRef.current, {
        pxPerMm: isSoftwareGl ? 5.2 : 7.0,
        side,
        bleedMm: 0,
        addPaperGrain: true,
        addSpineShading: true,
      });

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      tex.needsUpdate = true;
      textureCache.set(key, tex);

      if (pageObj.illustration?.dataUrl) {
        const expectedDataUrl = pageObj.illustration.dataUrl;
        void loadIllustrationImage(expectedDataUrl).then((img) => {
          if (!img || textureCache.get(key) !== tex) return;
          const updatedCanvas = renderChapbookPageToCanvas(pageObj, settingsRef.current, {
            pxPerMm: isSoftwareGl ? 5.2 : 7.0,
            side,
            bleedMm: 0,
            addPaperGrain: true,
            addSpineShading: true,
            loadedIllustration: img,
          });
          tex.image = updatedCanvas;
          tex.needsUpdate = true;
        });
      }

      return tex;
    };

    const clearTextureCache = () => {
      textureCache.forEach((tex) => tex.dispose());
      textureCache.clear();
    };

    // Spread & Page-Turn Animation State
    let displayedSpreadIdx = initialSpread;
    let targetSpreadIdx = initialSpread;
    let isTurning = false;
    let turnDir: 1 | -1 = 1; // 1 = next spread (right->left), -1 = prev spread (left->right)
    let turnProgress = 0;

    // Camera transition state
    let camAnimating = false;
    const camGoalPos = new THREE.Vector3(...CAMERA_PRESETS.reading.pos);
    const camGoalTarget = new THREE.Vector3(...CAMERA_PRESETS.reading.target);

    controls.addEventListener('start', () => {
      camAnimating = false;
    });

    const applySpreadVisuals = (idx: number) => {
      const list = spreadsRef.current;
      const sp = list[Math.max(0, Math.min(list.length - 1, idx))];
      if (!sp) return;

      const frac = list.length > 1 ? idx / (list.length - 1) : 0.5;
      const leftH = sp.leftPage ? Math.max(0.012, maxStackH * frac) : 0.001;
      const rightH = sp.rightPage ? Math.max(0.012, maxStackH * (1 - frac)) : 0.001;

      leftStackMesh.visible = sp.leftPage !== null;
      leftStackMesh.scale.y = leftH;
      leftStackMesh.position.set(-pageW / 2, leftH / 2, 0);

      rightStackMesh.visible = sp.rightPage !== null;
      rightStackMesh.scale.y = rightH;
      rightStackMesh.position.set(pageW / 2, rightH / 2, 0);

      leftPageMesh.visible = sp.leftPage !== null;
      leftPageMesh.position.y = leftH + 0.004;
      if (sp.leftPage !== null) {
        leftPageMat.map = getPageTexture(sp.leftPage, 'left');
        leftPageMat.needsUpdate = true;
      }

      rightPageMesh.visible = sp.rightPage !== null;
      rightPageMesh.position.y = rightH + 0.004;
      if (sp.rightPage !== null) {
        rightPageMat.map = getPageTexture(sp.rightPage, 'right');
        rightPageMat.needsUpdate = true;
      }

      // Show staples prominently on centerfold or closed cover
      const isClosedCover = sp.leftPage === null || sp.rightPage === null;
      const isCenter = idx === Math.floor(list.length / 2);
      stapleTop.visible = isClosedCover || isCenter;
      stapleBottom.visible = isClosedCover || isCenter;

      // Recenter booklet smoothly when showing single cover
      bookGroup.position.x =
        sp.leftPage === null ? -pageW * 0.45 : sp.rightPage === null ? pageW * 0.45 : 0;
    };

    // On-demand render scheduler with bounded afterDraw() pacing for software WebGL
    let rafId = 0;
    let timeoutId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        timeoutId = window.setTimeout(cb, 32);
        return;
      }
      let polls = 0;
      const maxPolls = 20;
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        polls += 1;
        const waitStatus = gl.clientWaitSync
          ? gl.clientWaitSync(sync, 0, 0)
          : gl.getSyncParameter(sync, gl.SYNC_STATUS);
        const signaled =
          waitStatus === gl.ALREADY_SIGNALED ||
          waitStatus === gl.CONDITION_SATISFIED ||
          waitStatus === gl.SIGNALED;
        if (!signaled && polls < maxPolls) {
          timeoutId = window.setTimeout(poll, 8);
        } else {
          gl.deleteSync(sync);
          timeoutId = window.setTimeout(cb, 32);
        }
      };
      timeoutId = window.setTimeout(poll, 8);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      rafId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        const now = performance.now();
        const dt = Math.min(0.28, Math.max(0.012, (now - lastTime) / 1000));
        lastTime = now;

        let needsMoreFrames = false;

        // Smooth page turning animation
        if (isTurning) {
          const speed = isSoftwareGl ? 3.2 : 2.35;
          turnProgress += dt * speed;
          if (turnProgress >= 1) {
            isTurning = false;
            turnProgress = 0;
            turnFrontMesh.visible = false;
            turnBackMesh.visible = false;
            displayedSpreadIdx = targetSpreadIdx;
            applySpreadVisuals(displayedSpreadIdx);
          } else {
            const eased =
              turnProgress < 0.5
                ? 2 * turnProgress * turnProgress
                : 1 - Math.pow(-2 * turnProgress + 2, 2) / 2;
            const visualT = turnDir === 1 ? eased : 1 - eased;
            const baseY = maxStackH + 0.01;
            deformTurningLeaf(turnFrontGeo, turningLeafBaseU, pageW, visualT, baseY, 0.0012);
            deformTurningLeaf(turnBackGeo, turningLeafBaseU, pageW, visualT, baseY, -0.0012);
            needsMoreFrames = true;
          }
        }

        // Smooth camera preset damping
        if (camAnimating) {
          const alpha = 1 - Math.exp(-7 * dt);
          camera.position.lerp(camGoalPos, alpha);
          controls.target.lerp(camGoalTarget, alpha);
          if (
            camera.position.distanceTo(camGoalPos) < 0.01 &&
            controls.target.distanceTo(camGoalTarget) < 0.01
          ) {
            camera.position.copy(camGoalPos);
            controls.target.copy(camGoalTarget);
            camAnimating = false;
          } else {
            needsMoreFrames = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (disposed) return;
          if (renderDirty || needsMoreFrames) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    controls.addEventListener('change', requestRender);

    const startTurnToSpread = (nextIdx: number) => {
      const list = spreadsRef.current;
      const clamped = Math.max(0, Math.min(list.length - 1, nextIdx));

      // Finalize any in-flight page turn cleanly before starting a new one
      if (isTurning) {
        isTurning = false;
        turnProgress = 0;
        turnFrontMesh.visible = false;
        turnBackMesh.visible = false;
        displayedSpreadIdx = targetSpreadIdx;
        applySpreadVisuals(displayedSpreadIdx);
      }

      if (clamped === displayedSpreadIdx) return;

      const currSp = list[displayedSpreadIdx];
      const nextSp = list[clamped];
      if (!currSp || !nextSp) return;

      targetSpreadIdx = clamped;
      if (Math.abs(clamped - displayedSpreadIdx) > 1) {
        displayedSpreadIdx = clamped;
        applySpreadVisuals(clamped);
        requestRender();
        return;
      }

      turnDir = clamped > displayedSpreadIdx ? 1 : -1;
      turnProgress = 0;
      isTurning = true;

      if (turnDir === 1) {
        // Flipping forward: turning leaf shows current rightPage on front, next leftPage on back
        turnFrontMat.map = getPageTexture(currSp.rightPage, 'right');
        turnBackMat.map = getPageTexture(nextSp.leftPage, 'left');
        // Underneath on right side, immediately reveal next rightPage!
        rightPageMesh.visible = nextSp.rightPage !== null;
        if (nextSp.rightPage !== null) {
          rightPageMat.map = getPageTexture(nextSp.rightPage, 'right');
          rightPageMat.needsUpdate = true;
        }
      } else {
        // Flipping backward: turning leaf shows prev rightPage on front, current leftPage on back
        turnFrontMat.map = getPageTexture(nextSp.rightPage, 'right');
        turnBackMat.map = getPageTexture(currSp.leftPage, 'left');
        // Underneath on left side, immediately reveal prev leftPage!
        leftPageMesh.visible = nextSp.leftPage !== null;
        if (nextSp.leftPage !== null) {
          leftPageMat.map = getPageTexture(nextSp.leftPage, 'left');
          leftPageMat.needsUpdate = true;
        }
      }
      turnFrontMat.needsUpdate = true;
      turnBackMat.needsUpdate = true;
      turnFrontMesh.visible = true;
      turnBackMesh.visible = true;
      const startT = turnDir === 1 ? 0 : 1;
      deformTurningLeaf(turnFrontGeo, turningLeafBaseU, pageW, startT, maxStackH + 0.01, 0.0012);
      deformTurningLeaf(turnBackGeo, turningLeafBaseU, pageW, startT, maxStackH + 0.01, -0.0012);
      lastTime = performance.now();
      requestRender();
    };

    sceneApiRef.current = {
      goToSpread: startTurnToSpread,
      setCameraPreset: (preset) => {
        const cfg = CAMERA_PRESETS[preset];
        _scratchPos.set(...cfg.pos);
        _scratchTarget.set(...cfg.target);
        camGoalPos.copy(_scratchPos);
        camGoalTarget.copy(_scratchTarget);
        camAnimating = true;
        lastTime = performance.now();
        requestRender();
      },
      refreshContent: () => {
        clearTextureCache();
        applySpreadVisuals(displayedSpreadIdx);
        requestRender();
      },
      updateTheme: (dark) => {
        const hex = dark ? 0x101014 : 0xe9e5dc;
        scene.background = new THREE.Color(hex);
        scene.fog = new THREE.FogExp2(hex, 0.085);
        deskTex.dispose();
        deskTex = createDeskSurfaceTexture(dark);
        deskMat.map = deskTex;
        deskMat.needsUpdate = true;
        requestRender();
      },
    };

    applySpreadVisuals(displayedSpreadIdx);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      const w = Math.max(container.clientWidth, 280);
      const h = Math.max(container.clientHeight, 260);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      resizeObserver.disconnect();
      controls.dispose();
      canvasEl.removeEventListener('webglcontextlost', handleContextLost);
      canvasEl.removeEventListener('webglcontextrestored', handleContextRestored);
      clearTextureCache();
      deskTex.dispose();
      shadowTex.dispose();
      edgeTex.dispose();
      envTex.dispose();
      leftStackGeo.dispose();
      rightStackGeo.dispose();
      leftPageGeo.dispose();
      rightPageGeo.dispose();
      turnFrontGeo.dispose();
      turnBackGeo.dispose();
      stapleGeo.dispose();
      deskMat.dispose();
      blockMat.dispose();
      spineMat.dispose();
      stapleMat.dispose();
      leftPageMat.dispose();
      rightPageMat.dispose();
      turnFrontMat.dispose();
      turnBackMat.dispose();
      renderer.dispose();
      if (canvasEl.parentNode === container) {
        container.removeChild(canvasEl);
      }
      sceneApiRef.current = null;
    };
  }, []);

  // Sync theme changes without recreating WebGL renderer (skip initial mount)
  useEffect(() => {
    if (!didMountThemeRef.current) {
      didMountThemeRef.current = true;
      return;
    }
    sceneApiRef.current?.updateTheme(isDarkTheme);
  }, [isDarkTheme]);

  // Refresh page textures if pages/settings edited (skip initial mount)
  useEffect(() => {
    if (!didMountContentRef.current) {
      didMountContentRef.current = true;
      return;
    }
    sceneApiRef.current?.refreshContent();
  }, [pages, settings]);

  // Keyboard arrow navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight') {
        setSpreadIndex((prev) => {
          const next = Math.min(spreads.length - 1, prev + 1);
          sceneApiRef.current?.goToSpread(next);
          return next;
        });
      } else if (e.key === 'ArrowLeft') {
        setSpreadIndex((prev) => {
          const next = Math.max(0, prev - 1);
          sceneApiRef.current?.goToSpread(next);
          return next;
        });
      } else if (e.key.toLowerCase() === 'h') {
        setDockExpanded((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [spreads.length]);

  const handleNavigateSpread = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(spreads.length - 1, nextIdx));
    setSpreadIndex(clamped);
    sceneApiRef.current?.goToSpread(clamped);
  };

  const handlePresetClick = (preset: CameraPreset) => {
    setActivePreset(preset);
    sceneApiRef.current?.setCameraPreset(preset);
  };

  const currentSpread = spreads[spreadIndex] || spreads[0];
  const geom = computePrintGeometry(settings);

  return (
    <div
      className="relative flex-1 w-full h-full overflow-hidden bg-[#E9E5DC] dark:bg-[#101014]"
      data-testid="booklet-3d-viewport"
      data-spread-index={spreadIndex}
    >
      {/* Dedicated empty mount div for WebGL canvas */}
      <div
        ref={mountRef}
        data-testid="booklet-3d-canvas"
        className="w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Graceful fallback if WebGL unavailable */}
      {webglFailed && (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-[#E9E5DC] dark:bg-[#101014]">
          <div className="max-w-sm text-center space-y-3 p-6 rounded-xl border border-[#DDD9CE] dark:border-[#27272E] bg-white dark:bg-[#16161B]">
            <h2 className="font-editorial text-xl font-semibold">3D-рендеринг недоступен</h2>
            <p className="text-xs text-[#6B6760] dark:text-[#9A9AA6]">
              В текущем браузере отключён WebGL. Вы можете продолжить работу в редакторе разворотов и экспортировать готовый PDF.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Unobtrusive Spec Caption (no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 px-3.5 py-2 rounded-lg bg-[#FAF9F6]/90 dark:bg-[#16161C]/90 border border-black/10 dark:border-white/10">
        <div className="text-xs font-semibold text-[#171717] dark:text-[#F4F4F2]">
          {currentSpread?.label}
        </div>
        <div className="text-[11px] font-mono-tabular text-[#5C5952] dark:text-[#9A9AA6] mt-0.5">
          {geom.pageWidthMm}×{geom.pageHeightMm} мм · {settings.sheetCount} лист. · перетащите для вращения
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock (NO backdrop-blur over WebGL) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(780px,94vw)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockExpanded((v) => !v)}
          className="mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium rounded-md bg-[#FAF9F6]/95 dark:bg-[#18181F]/95 border border-black/12 dark:border-white/12 text-[#3C3A35] dark:text-[#D4D4DC] hover:border-[#C85A32] transition-colors cursor-pointer"
        >
          {dockExpanded ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Скрыть панель</span>
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Управление 3D</span>
            </>
          )}
        </button>

        {dockExpanded && (
          <div className="w-full px-4 py-3 rounded-xl bg-[#FAF9F6]/95 dark:bg-[#16161D]/95 border border-black/12 dark:border-white/12 shadow-xl space-y-2.5">
            {/* Row 1: Page Flipping Controls + Scrubber */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleNavigateSpread(spreadIndex - 1)}
                disabled={spreadIndex <= 0}
                aria-label="Предыдущий разворот в 3D"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] bg-white dark:bg-[#1E1E26] disabled:opacity-35 hover:border-[#C85A32] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Назад</span>
              </button>

              <div className="flex-1 flex items-center gap-3 min-w-0">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, spreads.length - 1)}
                  step={1}
                  value={spreadIndex}
                  onChange={(e) => handleNavigateSpread(Number(e.target.value))}
                  aria-label="Выбор разворота 3D буклета"
                  className="w-full accent-[#C85A32]"
                />
                <span className="text-xs font-mono-tabular text-[#4A4741] dark:text-[#C5C5CE] whitespace-nowrap shrink-0">
                  {spreadIndex + 1} / {spreads.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleNavigateSpread(spreadIndex + 1)}
                disabled={spreadIndex >= spreads.length - 1}
                aria-label="Следующий разворот в 3D"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#C85A32] text-white disabled:opacity-35 hover:bg-[#B24B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="hidden sm:inline">Листать</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Row 2: Camera Presets + Quick Edit Current Page */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E6E3DA] dark:border-[#252530]">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handlePresetClick(key)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      activePreset === key
                        ? 'bg-[#C85A32]/15 text-[#C85A32] dark:text-[#F08860]'
                        : 'text-[#5C5952] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white'
                    }`}
                  >
                    {CAMERA_PRESETS[key].label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {onOpenPageInEditor && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPageInEditor(currentSpread.rightPage ?? currentSpread.leftPage ?? 1)
                    }
                    className="text-[11px] font-medium text-[#5C5952] dark:text-[#A1A1AA] hover:text-[#C85A32] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Править этот разворот →
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handlePresetClick('reading')}
                  aria-label="Сбросить ракурс камеры"
                  className="p-1.5 rounded-md text-[#5C5952] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
