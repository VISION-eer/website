/**
 * Interactive viewer for the reconstructed room.
 *
 * Renders the real pipeline output: a 89,674-point fused cloud (decimated from 167,404) and the
 * textured OpenMVS mesh. three.js is imported dynamically so it only downloads when a viewer
 * actually scrolls into view.
 *
 * Geometry is Z-up as produced by the pipeline (gravity_world = [0,0,-1]); the root group is
 * rotated -90 degrees about X to put it into three.js's Y-up world.
 */

export type ViewMode = 'points' | 'mesh' | 'textured' | 'depth';
export type CameraMode = 'orbit' | 'walkthrough' | 'handheld';

export interface ViewerOptions {
  canvas: HTMLCanvasElement;
  cloudUrl: string;
  meshUrl: string;
  /** 'light' = ink points on the paper page. 'dark' = paper points on a black stage. */
  theme: 'light' | 'dark';
  /** Hero mode: auto-rotate, no interaction, no mesh. */
  hero?: boolean;
  mode?: ViewMode;
  /** Initial near-side cutaway, 0..1. A room seen from outside is an opaque box without one. */
  cut?: number;
  /** Initial fraction of points drawn, 0..1. */
  density?: number;
  /**
   * Play the frame-to-room morph on load: every point starts on a flat image plane and flies
   * into its true position in the room. It animates the thesis of the whole project, so the
   * two shapes are a video frame and the real reconstruction, not abstract primitives.
   */
  morph?: boolean;
  onReady?: () => void;
  onAngle?: (deg: number) => void;
  onError?: (message: string) => void;
}

export interface ViewerHandle {
  setMode(mode: ViewMode): void;
  setCameraMode(mode: CameraMode): void;
  setDensity(fraction: number): void;
  setCut(fraction: number): void;
  setSmoothing(fraction: number): void;
  dispose(): void;
}

const INK = 0x191919;
const PAPER = 0xf8f7f5;
const ACCENT = 0xf44637;

/** Deterministic PRNG, so the shuffled draw order is the same on every load. */
function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface CloudData {
  positions: Float32Array;
  colors: Float32Array;
  count: number;
  bbox: { min: [number, number, number]; max: [number, number, number] };
  /** Offset already subtracted from every point. mesh.glb still carries it. */
  centroid: [number, number, number];
}

async function loadCloud(url: string): Promise<CloudData> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`cloud ${res.status}`);
  const buf = await res.arrayBuffer();
  const view = new DataView(buf);

  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== 'V23C') throw new Error('bad cloud magic');
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error(`unsupported cloud version ${version}`);
  const count = view.getUint32(8, true);
  const bboxVals: number[] = [];
  for (let i = 0; i < 6; i++) bboxVals.push(view.getFloat32(16 + i * 4, true));
  const centroid: [number, number, number] = [
    view.getFloat32(40, true),
    view.getFloat32(44, true),
    view.getFloat32(48, true),
  ];

  const HEADER = 52;
  const rawPos = new Float32Array(buf, HEADER, count * 3);
  const rawCol = new Uint8Array(buf, HEADER + count * 12, count * 3);

  // Shuffle so that drawing the first N points is a uniform subsample of the whole room.
  // Without this, the density slider would slice the room in half geometrically.
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[i] = i;
  const rand = mulberry32(0x5eed);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = order[i]!;
    order[i] = order[j]!;
    order[j] = t;
  }

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let k = 0; k < count; k++) {
    const i = order[k]!;
    positions[k * 3] = rawPos[i * 3]!;
    positions[k * 3 + 1] = rawPos[i * 3 + 1]!;
    positions[k * 3 + 2] = rawPos[i * 3 + 2]!;
    // Store luminance in all three channels: the demo scan's real colours are a garish
    // colour-checker test pattern. Geometry is real; the grey is a presentation choice.
    const r = rawCol[i * 3]! / 255;
    const g = rawCol[i * 3 + 1]! / 255;
    const b = rawCol[i * 3 + 2]! / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    colors[k * 3] = colors[k * 3 + 1] = colors[k * 3 + 2] = lum;
  }

  return {
    positions,
    colors,
    count,
    centroid,
    bbox: {
      min: [bboxVals[0]!, bboxVals[1]!, bboxVals[2]!],
      max: [bboxVals[3]!, bboxVals[4]!, bboxVals[5]!],
    },
  };
}

const POINT_VERT = /* glsl */ `
  attribute float lum;
  attribute vec3 aPositionTarget;   // the flat image plane
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uMorph;             // 1 = flat frame, 0 = reconstructed room
  varying float vLum;
  varying float vDepth;
  varying float vFly;               // 0 at rest, 1 at the midpoint of the flight

  void main() {
    vLum = lum;

    vec3 pos = position;
    if (uMorph > 0.0) {
      // Stagger each point so the cloud peels apart and reforms instead of sliding as a slab.
      float delay = fract(sin(dot(position.xy, vec2(12.9898, 78.233))) * 43758.5453) * 0.45;
      float duration = 0.55;
      float p = smoothstep(delay, delay + duration, uMorph);
      pos = mix(position, aPositionTarget, p);
      vFly = 4.0 * p * (1.0 - p);   // peaks mid-flight
    } else {
      vFly = 0.0;
    }

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPixelRatio * (12.0 / max(vDepth, 0.1));
  }
`;

const POINT_FRAG = /* glsl */ `
  precision mediump float;
  uniform vec3 uBase;      // base ink / paper colour
  uniform vec3 uAccent;    // orange, used only in depth mode
  uniform float uMode;     // 0 = grayscale, 1 = depth ramp
  uniform float uCut;      // discard anything nearer than this (cutaway)
  uniform float uNear;
  uniform float uFar;
  uniform float uFeather;  // 0 = hard dot, 1 = soft dot
  uniform float uOpacity;
  varying float vLum;
  varying float vDepth;
  varying float vFly;

  void main() {
    if (vDepth < uCut) discard;

    vec2 d = gl_PointCoord - vec2(0.5);
    float r = length(d) * 2.0;
    if (r > 1.0) discard;
    float alpha = mix(step(r, 1.0), smoothstep(1.0, 0.25, r), uFeather);

    vec3 col;
    if (uMode > 0.5) {
      float t = clamp((vDepth - uNear) / max(uFar - uNear, 0.001), 0.0, 1.0);
      // near = accent, far = base
      col = mix(uAccent, uBase, t);
    } else {
      // Map luminance across a narrow band around the base colour so the cloud reads as
      // one material rather than a photograph.
      col = uBase * (0.55 + 0.75 * vLum);
    }
    // Points in flight warm toward the accent, then settle back to ink.
    // No additive blending: on a near-white page it washes out instead of glowing.
    col = mix(col, uAccent, vFly * 0.8);
    gl_FragColor = vec4(col, alpha * uOpacity);
  }
`;

export async function createViewer(opts: ViewerOptions): Promise<ViewerHandle> {
  const THREE = await import('three');
  const { canvas, theme, hero = false } = opts;

  const baseColor = theme === 'dark' ? PAPER : INK;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let cloud: CloudData;
  try {
    cloud = await loadCloud(opts.cloudUrl);
  } catch (err) {
    opts.onError?.(err instanceof Error ? err.message : 'failed to load the point cloud');
    throw err;
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'low-power',
  });
  renderer.setClearColor(0x000000, 0);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelRatio);
  // The cutaway is a discard in the point shader, but meshes need a real clipping plane.
  renderer.localClippingEnabled = true;

  /** Camera-facing plane that removes near geometry. Updated every frame. */
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e6);
  const clipPlanes: import('three').Plane[] = [clipPlane];

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 200);

  // Root holds the model; rotate Z-up data into three.js Y-up.
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;
  scene.add(root);

  // ---- point cloud -------------------------------------------------------------------
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3));
  const lum = new Float32Array(cloud.count);
  for (let i = 0; i < cloud.count; i++) lum[i] = cloud.colors[i * 3]!;
  geom.setAttribute('lum', new THREE.BufferAttribute(lum, 1));

  const size = new THREE.Vector3(
    cloud.bbox.max[0] - cloud.bbox.min[0],
    cloud.bbox.max[1] - cloud.bbox.min[1],
    cloud.bbox.max[2] - cloud.bbox.min[2]
  );
  const radius = Math.max(size.x, size.y, size.z) * 0.5;
  const dist = radius * 2.9;

  // ---- morph target: a flat 4:3 image plane, one slot per point --------------------
  // Data is Z-up and the root is rotated -90 deg about X, so data X and Z become world
  // X and Y. Varying x and z (and holding y) therefore gives a plane standing upright
  // and facing the camera — a video frame hanging in space.
  const target = new Float32Array(cloud.count * 3);
  {
    const cols = Math.max(1, Math.round(Math.sqrt((cloud.count * 4) / 3)));
    const rows = Math.ceil(cloud.count / cols);
    const planeW = size.x * 1.25;
    const planeH = (planeW * 3) / 4;
    const cx = (cloud.bbox.min[0] + cloud.bbox.max[0]) / 2;
    const cz = (cloud.bbox.min[2] + cloud.bbox.max[2]) / 2;
    const cy = (cloud.bbox.min[1] + cloud.bbox.max[1]) / 2;
    for (let i = 0; i < cloud.count; i++) {
      const r = Math.floor(i / cols);
      const c = i - r * cols;
      target[i * 3] = cx + (c / (cols - 1) - 0.5) * planeW;
      target[i * 3 + 1] = cy;
      target[i * 3 + 2] = cz + (0.5 - r / Math.max(rows - 1, 1)) * planeH;
    }
  }
  geom.setAttribute('aPositionTarget', new THREE.BufferAttribute(target, 3));

  const pointUniforms = {
    uSize: { value: hero ? 1.5 : 1.8 },
    uPixelRatio: { value: pixelRatio },
    uBase: { value: new THREE.Color(baseColor) },
    uAccent: { value: new THREE.Color(ACCENT) },
    uMode: { value: 0 },
    uCut: { value: 0 },
    uNear: { value: Math.max(dist - radius, 0.1) },
    uFar: { value: dist + radius },
    uFeather: { value: 0.45 },
    uOpacity: { value: theme === 'dark' ? 0.85 : 0.7 },
    uMorph: { value: 0 },
  };

  const pointMat = new THREE.ShaderMaterial({
    uniforms: pointUniforms,
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: true,
  });

  const points = new THREE.Points(geom, pointMat);
  root.add(points);

  // Centre the model on the origin so orbiting feels right.
  const centre = new THREE.Vector3(
    (cloud.bbox.min[0] + cloud.bbox.max[0]) / 2,
    (cloud.bbox.min[1] + cloud.bbox.max[1]) / 2,
    (cloud.bbox.min[2] + cloud.bbox.max[2]) / 2
  );
  points.position.sub(centre);

  // ---- mesh (lazy) -------------------------------------------------------------------
  let meshGroup: import('three').Group | null = null;
  let meshLoading: Promise<void> | null = null;
  let meshFailed = false;

  async function ensureMesh(): Promise<boolean> {
    if (meshGroup) return true;
    if (meshFailed) return false;
    if (!meshLoading) {
      meshLoading = (async () => {
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(opts.meshUrl);
        const g = gltf.scene;
        // The GLB keeps the pipeline's original coordinates; the points were written
        // centroid-relative. Undo both offsets so the two line up exactly.
        g.position.set(
          -cloud.centroid[0] - centre.x,
          -cloud.centroid[1] - centre.y,
          -cloud.centroid[2] - centre.z
        );
        g.visible = false;
        g.traverse((child) => {
          const m = child as import('three').Mesh;
          if (!m.isMesh) return;
          const original = m.material as import('three').MeshStandardMaterial;
          original.side = THREE.DoubleSide;
          original.clippingPlanes = clipPlanes;
          original.needsUpdate = true;
          m.userData.originalMaterial = original;
          m.userData.matteMaterial = new THREE.MeshStandardMaterial({
            color: theme === 'dark' ? 0x9a9aa2 : 0xc9c7c2,
            roughness: 0.85,
            metalness: 0.0,
            flatShading: false,
            side: THREE.DoubleSide,
            clippingPlanes: clipPlanes,
          });
        });
        root.add(g);
        meshGroup = g;

        const key = new THREE.DirectionalLight(0xffffff, 2.4);
        key.position.set(3, 6, 4);
        const fill = new THREE.DirectionalLight(0xffffff, 1.0);
        fill.position.set(-4, 2, -3);
        scene.add(key, fill, new THREE.AmbientLight(0xffffff, theme === 'dark' ? 1.1 : 1.4));
      })().catch((err) => {
        meshFailed = true;
        opts.onError?.(err instanceof Error ? err.message : 'failed to load the mesh');
      });
    }
    await meshLoading;
    return !!meshGroup;
  }

  // ---- ground ring and axes ----------------------------------------------------------
  const decor = new THREE.Group();
  scene.add(decor);

  if (!hero) {
    const ringGeo = new THREE.RingGeometry(radius * 1.35, radius * 1.355, 128);
    const ringMat = new THREE.MeshBasicMaterial({
      color: baseColor,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -size.z / 2;
    decor.add(ring);

    // XYZ axis under the model: X and Z in the base colour, Y (up) in the accent.
    const axisLen = radius * 0.55;
    const mk = (to: [number, number, number], colour: number, opacity: number) => {
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(...to),
      ]);
      return new THREE.Line(
        g,
        new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity })
      );
    };
    const axes = new THREE.Group();
    axes.add(mk([axisLen, 0, 0], baseColor, 0.4));
    axes.add(mk([0, axisLen * 0.8, 0], ACCENT, 0.85));
    axes.add(mk([0, 0, axisLen], baseColor, 0.4));
    axes.position.y = -size.z / 2;
    decor.add(axes);
  }

  // ---- camera control ----------------------------------------------------------------
  let azimuth = hero ? -0.6 : -0.9;
  let polar = hero ? 0.98 : 1.02;
  /** Near-side cutaway as a fraction; applied per frame so it tracks zoom. */
  let cutFraction = opts.cut ?? 0;
  let targetAzimuth = azimuth;
  let targetPolar = polar;
  let zoom = 1;
  let targetZoom = 1;
  let cameraMode: CameraMode = 'orbit';
  let dragging = false;
  let userActiveUntil = 0;
  let lastX = 0;
  let lastY = 0;

  const MIN_POLAR = 0.25;
  const MAX_POLAR = Math.PI - 0.25;

  if (!hero) {
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      targetAzimuth -= (e.clientX - lastX) * 0.006;
      targetPolar = Math.min(MAX_POLAR, Math.max(MIN_POLAR, targetPolar - (e.clientY - lastY) * 0.006));
      lastX = e.clientX;
      lastY = e.clientY;
      userActiveUntil = performance.now() + 2500;
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      canvas.style.cursor = 'grab';
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetZoom = Math.min(1.8, Math.max(0.45, targetZoom * (1 + Math.sign(e.deltaY) * 0.1)));
      userActiveUntil = performance.now() + 2500;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'pan-y';

    // Keyboard orbit, so the viewer is usable without a pointer.
    canvas.tabIndex = 0;
    canvas.addEventListener('keydown', (e) => {
      const step = 0.12;
      if (e.key === 'ArrowLeft') targetAzimuth -= step;
      else if (e.key === 'ArrowRight') targetAzimuth += step;
      else if (e.key === 'ArrowUp') targetPolar = Math.max(MIN_POLAR, targetPolar - step);
      else if (e.key === 'ArrowDown') targetPolar = Math.min(MAX_POLAR, targetPolar + step);
      else return;
      e.preventDefault();
      userActiveUntil = performance.now() + 2500;
    });
  }

  // ---- resize ------------------------------------------------------------------------
  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // ---- render loop -------------------------------------------------------------------
  let raf = 0;
  let running = true;
  let lastAngleEmit = -999;
  const clock = new THREE.Clock();
  const forward = new THREE.Vector3();

  // ---- morph driver ------------------------------------------------------------------
  // uMorph runs 1 -> 0: the cloud starts as a flat frame and resolves into the room.
  const MORPH_HOLD = 0.45; // seconds on the flat frame before it breaks apart
  const MORPH_DUR = 2.6;
  let morphT = 0;
  let morphing = !!opts.morph && !reduceMotion;
  if (morphing) pointUniforms.uMorph.value = 1;

  function tick() {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);
    const now = performance.now();
    const idle = now > userActiveUntil && !dragging;

    if (morphing) {
      morphT += dt;
      const t = Math.min(1, Math.max(0, (morphT - MORPH_HOLD) / MORPH_DUR));
      // ease-out cubic: points leave quickly and decelerate into place
      pointUniforms.uMorph.value = Math.pow(1 - t, 3);
      if (t >= 1) {
        morphing = false;
        pointUniforms.uMorph.value = 0;
      }
    }

    if (idle && !reduceMotion) {
      if (cameraMode === 'orbit' || hero) targetAzimuth += dt * 0.16;
      else if (cameraMode === 'walkthrough') targetAzimuth += dt * 0.28;
      else if (cameraMode === 'handheld') targetAzimuth += dt * 0.1;
    }

    // Damping.
    azimuth += (targetAzimuth - azimuth) * Math.min(1, dt * 6);
    polar += (targetPolar - polar) * Math.min(1, dt * 6);
    zoom += (targetZoom - zoom) * Math.min(1, dt * 6);

    let r = dist * zoom;
    let ty = 0;
    let jitterX = 0;
    let jitterY = 0;

    if (!hero && cameraMode === 'walkthrough') {
      // Move the camera inside the room at roughly eye height.
      r = radius * 0.55 * zoom;
      ty = -size.z * 0.12;
    } else if (!hero && cameraMode === 'handheld' && !reduceMotion) {
      const t = now / 1000;
      jitterX = Math.sin(t * 1.7) * 0.035 + Math.sin(t * 3.1) * 0.015;
      jitterY = Math.cos(t * 1.3) * 0.03 + Math.cos(t * 2.7) * 0.012;
    }

    const sp = Math.sin(polar + jitterY);
    camera.position.set(
      r * sp * Math.sin(azimuth + jitterX),
      r * Math.cos(polar + jitterY) + ty,
      r * sp * Math.cos(azimuth + jitterX)
    );
    camera.lookAt(0, ty, 0);

    // Depth ramp and cutaway follow the camera so both stay correct at any zoom.
    pointUniforms.uNear.value = Math.max(r - radius, 0.1);
    pointUniforms.uFar.value = r + radius;
    // No cutaway while morphing: the flat frame sits at one depth and the cut plane would
    // erase all of it at once.
    const cutDist =
      cutFraction <= 0 || morphing
        ? 0
        : Math.max(r - radius, 0.1) + cutFraction * radius * 1.95;
    pointUniforms.uCut.value = cutDist;

    // Same cut for meshes: keep only what is further from the camera than cutDist.
    // Points p with (p - camPos)·forward > cutDist, written as normal·p + constant > 0.
    forward.set(0, ty, 0).sub(camera.position).normalize();
    clipPlane.normal.copy(forward);
    clipPlane.constant = -forward.dot(camera.position) - (cutDist > 0 ? cutDist : -1e6);

    const deg = ((((azimuth * 180) / Math.PI) % 360) + 360) % 360;
    if (Math.abs(deg - lastAngleEmit) > 0.5) {
      lastAngleEmit = deg;
      opts.onAngle?.(deg);
    }

    renderer.render(scene, camera);
  }

  // Pause when off screen: no point burning a GPU on an invisible canvas.
  const visObserver = new IntersectionObserver(
    (entries) => {
      const visible = entries.some((e) => e.isIntersecting);
      if (visible && !running) {
        running = true;
        clock.getDelta();
        tick();
      } else if (!visible && running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    },
    { threshold: 0 }
  );
  visObserver.observe(canvas);

  tick();
  opts.onReady?.();

  // ---- public API --------------------------------------------------------------------
  let densityFraction = 1;

  function applyDensity() {
    geom.setDrawRange(0, Math.max(1000, Math.floor(cloud.count * densityFraction)));
  }

  async function setMode(mode: ViewMode) {
    if (mode === 'points' || mode === 'depth') {
      points.visible = true;
      pointUniforms.uMode.value = mode === 'depth' ? 1 : 0;
      if (meshGroup) meshGroup.visible = false;
      return;
    }
    const ok = await ensureMesh();
    if (!ok || !meshGroup) {
      // Mesh unavailable: stay on points rather than showing an empty stage.
      points.visible = true;
      pointUniforms.uMode.value = 0;
      return;
    }
    points.visible = false;
    meshGroup.visible = true;
    meshGroup.traverse((child) => {
      const m = child as import('three').Mesh;
      if (!m.isMesh) return;
      m.material =
        mode === 'textured'
          ? (m.userData.originalMaterial as import('three').Material)
          : (m.userData.matteMaterial as import('three').Material);
    });
  }

  if (opts.mode) void setMode(opts.mode);
  if (opts.density !== undefined) densityFraction = Math.min(1, Math.max(0.02, opts.density));
  applyDensity();

  return {
    setMode(mode) {
      void setMode(mode);
    },
    setCameraMode(mode) {
      cameraMode = mode;
      targetZoom = 1;
      userActiveUntil = 0;
    },
    setDensity(fraction) {
      densityFraction = Math.min(1, Math.max(0.02, fraction));
      applyDensity();
    },
    setCut(fraction) {
      // 0 = show everything, 1 = cut away most of the near side. Applied in the render loop.
      cutFraction = Math.min(1, Math.max(0, fraction));
    },
    setSmoothing(fraction) {
      const f = Math.min(1, Math.max(0, fraction));
      pointUniforms.uFeather.value = f;
      pointUniforms.uSize.value = 1.2 + f * 1.8;
      if (meshGroup) {
        meshGroup.traverse((child) => {
          const m = child as import('three').Mesh;
          if (!m.isMesh) return;
          const matte = m.userData.matteMaterial as import('three').MeshStandardMaterial | undefined;
          if (matte) {
            matte.flatShading = f < 0.5;
            matte.needsUpdate = true;
          }
        });
      }
    },
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      visObserver.disconnect();
      geom.dispose();
      pointMat.dispose();
      renderer.dispose();
    },
  };
}
