/**
 * Single source of truth for everything factual on the site.
 *
 * Every number below is copied from a real pipeline run. Nothing here is estimated, rounded
 * for effect, or invented. If a number changes, change it here and it changes everywhere.
 *
 * Run:    stage_a / run_A_tex + recon_A_tex
 * Date:   2026-12-06
 * Commit: 3950542 (roomscan-recon)
 * Source: run_A_tex/phase{1,2,3,5}/meta.json, run_A_tex/spatial_map/quality.json,
 *         recon_A_tex/manifest.json, recon_A_tex/eval/metrics.json
 */

export const site = {
  name: 'Video to Space',
  tagline: 'Mobile video, reconstructed as measured 3D space.',
  description:
    'An OpenCV and photogrammetry pipeline that turns a phone walkthrough into a metric, ' +
    'gravity-aligned 3D model of a room: point cloud, mesh and floor plan. No LiDAR.',
  year: 2026,
  /** Set before publishing. Nothing on the site prints a personal address. */
  contact: null as string | null,
} as const;

/** The demo scan shown in the hero and the viewer. */
export const demoScan = {
  id: 'run_A_tex',
  date: '2026-12-06',
  commit: '3950542',
  /** IMPORTANT: this run used a synthetic test room, not a real phone capture. Say so. */
  inputKind: 'synthetic test room (tier A), colour-checker texture',
  device: 'CPU only — Intel Core Ultra 200V, no CUDA',
  frames: 24,
  resolution: '640 x 480',
  depthSource: 'sensor',
} as const;

/** Headline stats. Keep to three in the hero — more reads as noise. */
export const heroStats = [
  { value: '24', label: 'frames in', note: 'phase 1 ingest' },
  { value: '167,404', label: 'points out', note: 'fused cloud' },
  { value: '65 s', label: 'end to end', note: 'CPU, no GPU' },
] as const;

/** The pipeline. Each step maps to a real stage in the codebase. */
export const pipeline = [
  {
    n: '01',
    title: 'Capture mobile video',
    tag: 'phone',
    body:
      'A handheld walkthrough. Phone camera only — no LiDAR, no rig, no turntable. Tracking ' +
      'comes from the phone\'s own AR session, which gives a rough pose for every frame.',
    detail:
      'Output is a Scan Bundle: keyframes, per-frame poses and intrinsics, sensor depth where ' +
      'available, every file hashed and the manifest written last so a truncated upload is ' +
      'detectable rather than silently wrong.',
  },
  {
    n: '02',
    title: 'Frame extraction',
    tag: 'opencv',
    body:
      'Frames are undistorted and scored. Blurry, over-exposed and near-duplicate frames cost ' +
      'time and hurt the result, so they are dropped before anything expensive runs.',
    detail:
      'Keyframe selection balances image quality against novelty: a sharp frame that shows ' +
      'nothing new is worth less than a slightly soft frame covering an unseen corner.',
  },
  {
    n: '03',
    title: 'Feature matching',
    tag: 'opencv',
    body:
      'Features are detected in every frame and matched across the sequence. Matches that ' +
      'survive across three or more views become candidate 3D points.',
    detail:
      'On the demo scan: 2,197 three-dimensional points, mean track length 2.92 views.',
  },
  {
    n: '04',
    title: 'Camera pose estimation',
    tag: 'colmap',
    body:
      'Structure-from-motion refines every camera pose. The phone\'s own poses are used as a ' +
      'prior, not as truth — they are good enough to initialise and far too drifty to trust.',
    detail:
      'Demo scan: 24 of 24 frames registered, mean reprojection error 0.47 px. The result is ' +
      'then put into metric scale and aligned to gravity, so a metre in the model is a metre.',
  },
  {
    n: '05',
    title: 'Depth and point cloud',
    tag: 'fusion',
    body:
      'Per-frame depth is aligned to the sparse points, filtered for edge bleed and grazing ' +
      'angles, checked for cross-view consistency, then fused into one cloud.',
    detail:
      'Demo scan: 167,404 points after cleaning, fused at 14.7 frames per second on CPU. ' +
      'About half of each depth map survives filtering — that is normal and intentional.',
  },
  {
    n: '06',
    title: 'Meshing and texturing',
    tag: 'openmvs',
    body:
      'A dense cloud is reconstructed into a surface, then textured from the source frames. ' +
      'Planes are fitted separately to recover the room itself: floor, ceiling and walls.',
    detail:
      'Demo scan: 36,444 dense points, 12,384 mesh vertices, 24,674 faces. Ten planes fitted ' +
      '— one floor, one ceiling, four walls — covering 97.8 % of the cloud.',
  },
] as const;

/** Result cards. One large thin number, one small caption. */
export const results = [
  { value: '24/24', caption: 'frames registered', note: 'reg ratio 1.0' },
  { value: '0.47', caption: 'px mean reprojection error', note: 'bundle adjustment' },
  { value: '167,404', caption: 'points in the fused cloud', note: 'after cleaning' },
  { value: '8.08', caption: 'm² floor area recovered', note: 'from the fitted floor plane' },
  { value: '2.60', caption: 'm ceiling height', note: 'floor-to-ceiling, measured' },
  { value: '97.8', caption: '% of points assigned to a plane', note: '10 planes, 4 walls' },
] as const;

/** Viewer modes. */
export const viewModes = [
  { id: 'points', label: 'Point cloud' },
  { id: 'mesh', label: 'Mesh' },
  { id: 'textured', label: 'Textured' },
  { id: 'depth', label: 'Depth map' },
] as const;

export type ViewModeId = (typeof viewModes)[number]['id'];

/**
 * What did not work. This section stays on the site.
 * Source: run_A_tex/spatial_map/quality.json warnings, phase5 notes, recon eval/metrics.json.
 */
export const limitations = [
  {
    title: 'The floor outline fell back to a convex hull',
    body:
      'The wall loop did not close, so the floor polygon came from a hull of the floor points ' +
      'instead of the intersection of the wall planes. It gives the right area and the wrong ' +
      'corners — 18 of them, for a room with four walls.',
  },
  {
    title: 'Gravity was off by 2.7°',
    body:
      'The recovered floor normal sits 2.7° from vertical. The run records the correction ' +
      'rather than silently applying it, because a wrong gravity estimate that looks right is ' +
      'worse than one that is flagged.',
  },
  {
    title: 'Texture quality on held-out views is poor',
    body:
      'Re-rendering the textured mesh from three held-out camera positions scores 6.1 dB PSNR ' +
      'at 64 % coverage. The geometry is sound; the texturing is not yet. Published because ' +
      'the alternative is quietly not measuring it.',
  },
  {
    title: 'Gaussian splatting has never run',
    body:
      'The splat worker is written and its CPU paths are tested, but training needs CUDA and ' +
      'there is no NVIDIA GPU on this machine. The pipeline records it as skipped rather than ' +
      'reporting a result it does not have.',
  },
] as const;

/** GuideFlight — the autonomous drone project. Future work, clearly labelled. */
export const droneRoadmap = [
  {
    phase: 'D0',
    title: 'Simulation',
    status: 'next',
    body:
      'The existing planner flies a simulated quadrotor through a virtual room and produces a ' +
      'bundle the real backend can reconstruct. No hardware, and it proves the whole premise.',
    acceptance: 'Bundle validates; reconstruction matches the hand-walked version of the same room.',
  },
  {
    phase: 'D1',
    title: 'Ground rover',
    status: 'planned',
    body:
      'A phone on a gimbal on a wheeled base. Removes flight risk and battery pressure while ' +
      'keeping almost all of the autonomy problem.',
    acceptance: 'Coverage at finish beats the best human walk, with zero spoken instructions.',
  },
  {
    phase: 'D2',
    title: 'Tethered hover',
    status: 'planned',
    body:
      'A real drone, in a net or on a tether, one room, stop-and-stare capture: hover, settle, ' +
      'shoot. Motion blur is the enemy, so the drone holds still to take the picture.',
    acceptance: 'Ten consecutive missions with no contact; keyframe sharpness at or above handheld.',
  },
  {
    phase: 'D3',
    title: 'Free flight',
    status: 'planned',
    body: 'One room, autonomous from takeoff to landing, with a human holding a kill switch.',
    acceptance: 'Reconstruction passes the quality gate; lands with battery reserve.',
  },
  {
    phase: 'D4',
    title: 'Multiple rooms',
    status: 'planned',
    body: 'Doorway traversal, one bundle per room, merged into a single model of the building.',
    acceptance: 'Doorways crossed autonomously; room shells aligned to each other.',
  },
] as const;

/** What the drone reuses from the handheld app — the core argument of the roadmap page. */
export const droneReuse = [
  ['Coverage map', 'per-cell view count, angle spread and sharpness', 'the objective: what is still unseen'],
  ['Room-shell hypothesis', 'expected surfaces the camera has not actually observed', 'the list of places to fly to'],
  ['Next-best-view scoring', 'coverage gain minus travel, rotation and risk', 'the waypoint chooser, already written'],
  ['Navigation grid', 'floor occupancy: free space, obstacles', 'collision-free paths, promoted to 3D'],
  ['Planner stage machine', 'sweep, detail pass, revisit gaps, close the loop', 'the flight mission, unchanged'],
  ['Scan Bundle writer', 'hashing, validation, resumable upload', 'unchanged — the backend cannot tell the difference'],
] as const;

export const droneAdditions = [
  ['Indoor state estimation', 'No GPS and no phone AR session. Needs on-board visual-inertial odometry.'],
  ['Volumetric obstacle avoidance', 'A floor grid is not enough. Lamps, shelves, glass and ceiling fans are all hazards.'],
  ['Trajectory generation', 'Knowing where to look is not knowing how to fly there smoothly and safely.'],
  ['Flight control and failsafes', 'Kill switch, geofence, land on link loss. A crash indoors is a real injury risk.'],
  ['Motion blur', 'A moving camera is worse than a hand-held one. Hence stop-and-stare capture.'],
  ['Flight-time budget', 'Eight to twenty minutes of battery against a room that may need revisits.'],
] as const;

export const nav = [
  { href: '/#how', label: 'How it works' },
  { href: '/outputs', label: 'Outputs' },
  { href: '/#demo', label: 'Demo' },
  { href: '/roadmap', label: 'Drone' },
  { href: '/about', label: 'About' },
] as const;

/* ------------------------------------------------------------------ the three parts */

/**
 * The program is built in parts that talk only through the Scan Bundle format.
 * Sources: 2D-3D/docs/program-spec/, roomscan-recon/docs/02-ARCHITECTURE.md, both PROGRESS.md.
 */
export const systemParts = [
  {
    id: 'capturekit',
    n: '01',
    title: 'CaptureKit',
    sub: 'Intelligent room capture · iOS + Android',
    disciplines: ['C++20 core', 'Kotlin / ARCore', 'Swift / ARKit', 'On-device ML'],
    status: 'Device-tested, guidance off by default',
    body:
      'Native iOS and Android over one shared C++ core. It builds a live map of the room while ' +
      'you scan, works out which surfaces it has genuinely seen, and guides you to the gaps. ' +
      'Ends by sealing everything into a hashed, validated Scan Bundle.',
    bullets: [
      'Phone camera only — no LiDAR required',
      'Plane, surface, opening and object detection on-device',
      'Deterministic planner; no language model in the real-time loop',
      'Resumable upload, server-side verification',
    ],
    honest:
      'Phases 0–8 complete, 9–11 mostly, Android only. iOS compiles in CI and has never run on a ' +
      'device. The first real guided walk failed, so spoken guidance ships off by default.',
  },
  {
    id: 'recon',
    n: '02',
    title: 'RoomScan Recon',
    sub: 'Spatial understanding & reconstruction · backend',
    disciplines: ['Python', 'COLMAP', 'OpenMVS', 'Open3D', 'gsplat'],
    status: 'Phases 0–10 implemented, CPU-verified',
    body:
      'Two independent halves. Spatial understanding turns a capture into a metric, ' +
      'gravity-aligned SpatialMap: refined poses, depth, a fused cloud, planes and the room ' +
      'shell. Reconstruction turns that into a dense cloud, a textured mesh and a splat.',
    bullets: [
      'COLMAP pose refinement with phone poses as a prior, not truth',
      'Sensor, multi-view-stereo or monocular depth, then TSDF fusion',
      'Plane fitting to recover floor, ceiling and walls',
      'A quality gate that emits anchored rescan regions',
    ],
    honest:
      'Everything runs on CPU except splat training, which needs CUDA and has never executed on ' +
      'the development machine. Texture quality on held-out views is poor.',
  },
  {
    id: 'guideflight',
    n: '03',
    // Working name — derived from GuideMind, the planner it would inherit. Change it here.
    title: 'GuideFlight',
    sub: 'Autonomous capture · research',
    disciplines: ['Visual-inertial odometry', 'Path planning', 'PX4 / MAVLink', 'Simulation'],
    status: 'Not built — design only',
    body:
      'The planner inside CaptureKit already decides where the camera should go next. Replace ' +
      'the step that says it out loud to a person with a flight controller, and the scan flies ' +
      'itself. The backend cannot tell the difference.',
    bullets: [
      'Reuses the coverage map, next-best-view scoring and navigation grid',
      'Adds on-board odometry, 3D obstacle avoidance and flight control',
      'Stop-and-stare capture: hover, settle, shoot',
      'Starts in simulation, then a wheeled rover — no drone needed for either',
    ],
    honest:
      'No hardware, no flight code, no simulation yet. Everything on the roadmap page is a ' +
      'design, not a product.',
    href: '/roadmap',
  },
] as const;

/* ------------------------------------------------------------------ problems / use cases */

/**
 * What the thing is actually good for. `built` separates shipped capability from intent —
 * the room pipeline is real; object and multi-room work is not.
 */
export const problemTypes = [
  {
    title: 'A single room',
    built: 'built',
    body:
      'The case everything is tuned for. One walkthrough gives a metric room: floor polygon, ' +
      'ceiling height, wall planes, area and volume, plus a cloud and a mesh.',
    outputs: 'All six outputs available',
  },
  {
    title: 'An object on a table',
    built: 'partial',
    body:
      'Geometry outputs work — a cloud, a mesh and a splat of an object are all just ' +
      'reconstruction. What does not apply is the room model: there is no floor polygon to fit, ' +
      'so floor plans, room measurements and the semantic shell are meaningless.',
    outputs: 'Point cloud, mesh, splat, preview. No floor plan or room measurements',
  },
  {
    title: 'Several connected rooms',
    built: 'not built',
    body:
      'Each room reconstructs on its own today, but nothing crosses a doorway or merges the ' +
      'results into one building. Traversal and inter-room alignment are GuideFlight phase D4.',
    outputs: 'One bundle per room, no merged model',
  },
  {
    title: 'A space a person should not walk through',
    built: 'not built',
    body:
      'Tall, unsafe or repetitive spaces are the strongest argument for the drone: stairwells, ' +
      'atriums, construction progress, post-incident survey, or the same space scanned ' +
      'identically every week.',
    outputs: 'The reason GuideFlight exists',
  },
] as const;

/* ------------------------------------------------------------------ the n-to-n matrix */

/** Capture tiers. Source: router/recipes.py TIERS. */
export const captureTiers = [
  {
    id: 'A',
    label: 'Tier A',
    what: 'LiDAR or ToF depth + device poses',
    speed: '0.6 s per frame',
    note: 'Fastest and most accurate. Depth comes from the sensor.',
  },
  {
    id: 'B',
    label: 'Tier B',
    what: 'Device poses, no depth sensor',
    speed: '3.5 s per frame',
    note: 'Depth is recovered by multi-view stereo instead. Slower, still metric.',
  },
  {
    id: 'C',
    label: 'Tier C',
    what: 'RGB video only',
    speed: '3.5 s per frame',
    note: 'No device poses and no gravity. The model has arbitrary scale — no measurements.',
  },
] as const;

/** Requestable outputs. Source: router/recipes.py OUTPUTS. */
export const outputKinds = [
  { id: 'preview', label: 'Preview', what: 'A fast look, capped at 30 frames' },
  { id: 'pointcloud', label: 'Point cloud', what: 'The fused cloud, exportable as LAZ' },
  { id: 'mesh', label: 'Mesh', what: 'Dense surface, textured, as GLB / OBJ / PLY' },
  { id: 'splat', label: 'Splat', what: '3D Gaussian splatting for photoreal views' },
  { id: 'floorplan', label: 'Floor plan', what: 'Dimensioned outline as SVG and DXF' },
  { id: 'semantic', label: 'Room model', what: 'Planes, room shell, measurements' },
] as const;

type Cell = { s: 'yes' | 'caveat' | 'no'; note?: string };

/**
 * tier -> output -> result. Derived directly from the rules in router/recipes.py `plan()`:
 * gravity and metric scale need device poses (A or B); sensor depth needs A;
 * splat needs CUDA wherever it runs.
 */
export const matrix: Record<string, Record<string, Cell>> = {
  A: {
    preview: { s: 'yes' },
    pointcloud: { s: 'yes' },
    mesh: { s: 'yes' },
    splat: { s: 'caveat', note: 'Needs CUDA — scheduled on a GPU worker' },
    floorplan: { s: 'yes' },
    semantic: { s: 'yes' },
  },
  B: {
    preview: { s: 'yes' },
    pointcloud: { s: 'caveat', note: 'Depth from multi-view stereo: ~6× slower' },
    mesh: { s: 'caveat', note: 'Depth from multi-view stereo: ~6× slower' },
    splat: { s: 'caveat', note: 'Needs CUDA — scheduled on a GPU worker' },
    floorplan: { s: 'yes' },
    semantic: { s: 'yes' },
  },
  C: {
    preview: { s: 'yes' },
    pointcloud: { s: 'caveat', note: 'Arbitrary scale — the cloud is not metric' },
    mesh: { s: 'caveat', note: 'Arbitrary scale — no measurements are possible' },
    splat: { s: 'caveat', note: 'Needs CUDA, and the result is not metric' },
    floorplan: { s: 'no', note: 'Needs a gravity-aligned frame. RGB-only capture has none' },
    semantic: { s: 'no', note: 'Needs a gravity-aligned frame. RGB-only capture has none' },
  },
};

/** Named plans the router produces. Source: router/recipes.py _recipe_name(). */
export const recipes = [
  ['preview', 'A quick look, nothing expensive'],
  ['geometry', 'Point cloud only'],
  ['standard', 'Mesh, textured'],
  ['photoreal', 'Splat'],
  ['photoreal+mesh', 'Both, from one run, neither derived from the other'],
  ['semantic', 'Floor plan and room model'],
] as const;

/* ------------------------------------------------------------------ converters / formats */

/** Files the export stage actually writes. Source: export/cli.py, floorplan.py, usd.py, pointcloud.py. */
export const exportFormats = [
  {
    group: 'CAD and plans',
    items: [
      {
        fmt: 'DXF',
        detail: 'R2010, units in metres. Layers: FLOOR_OUTLINE, WALLS, DIMENSIONS, NOTES',
        use: 'AutoCAD, QCAD, any drafting tool',
        status: 'built',
      },
      {
        fmt: 'SVG',
        detail: 'Floor outline with a dimension label on every edge, area and ceiling height',
        use: 'Drop straight into a document or a listing',
        status: 'built',
      },
      {
        fmt: 'JSON',
        detail: 'Area, perimeter, each wall length, ceiling height, volume, bounding box',
        use: 'Measurements, with the scale confidence and warnings attached',
        status: 'built',
      },
    ],
  },
  {
    group: '3D interchange',
    items: [
      { fmt: 'GLB', detail: 'Textured mesh, single file', use: 'Web viewers, engines', status: 'built' },
      { fmt: 'OBJ + MTL', detail: 'Textured mesh with its material and texture map', use: 'Blender, 3ds Max, Maya', status: 'built' },
      { fmt: 'PLY', detail: 'Mesh and point cloud, binary', use: 'MeshLab, CloudCompare, research tools', status: 'built' },
      { fmt: 'USDA', detail: 'Room shell as ASCII USD, +Z up, metres', use: 'OpenUSD pipelines', status: 'built' },
      { fmt: 'USDZ', detail: 'Needs usdzip over the USDA output', use: 'iOS Quick Look / AR', status: 'one step away' },
    ],
  },
  {
    group: 'Survey and point data',
    items: [
      { fmt: 'LAZ', detail: 'Compressed LAS, 1 mm resolution, 16-bit colour', use: 'Survey and GIS tools', status: 'built' },
      { fmt: 'E57', detail: 'No maintained pure-Python writer exists', use: 'Convert the LAZ with CloudCompare or PDAL', status: 'external step' },
    ],
  },
  {
    group: 'Radiance fields',
    items: [
      { fmt: 'Splat PLY', detail: 'Standard 3D Gaussian Splatting point format', use: 'Splat viewers', status: 'needs CUDA' },
    ],
  },
] as const;

/** Honest gaps in the converter story. */
export const formatGaps = [
  [
    'Solid CAD (STEP, IGES, BREP)',
    'The DXF export is a dimensioned 2D floor plan, not a solid model. Nothing here produces parametric or boundary-representation geometry, and a triangle mesh is not a substitute for one.',
  ],
  [
    'Watertight single-object CAD',
    'Reconstructed object meshes are open-surfaced and noisy. Turning one into a clean, watertight, manufacturable model is a different problem and is not attempted.',
  ],
  [
    'IFC / BIM',
    'The room model knows floor, ceiling and walls, but has no notion of building elements, storeys or materials, which is what a BIM export would need.',
  ],
] as const;
