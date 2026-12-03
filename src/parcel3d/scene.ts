/**
 * The parcel as a real object: a kraft box with a lid, wrapped in printed
 * paper with gold-foil ink, tied with a satin ribbon, lit by one warm lamp on
 * a felt table, with out-of-focus lights behind it and dust in the air.
 *
 * Plain three.js on purpose (no React renderer): the paper strip that curls
 * off under the finger is rebuilt every pointer move, and that is simplest
 * with direct access to the geometry.
 *
 * Units: the box is 1 wide (x), 1.2 deep (z), 0.4 tall (y). The table is y = 0.
 * Paper coordinates (u, v) are the tear engine's: [0, 1], origin at the far-left
 * corner of the top face, v growing towards the viewer.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  HANDOFF_PAUSE,
  ITEMS_DELAY,
  LID_SECONDS,
  PAPER_SECONDS,
  UNTIE_SECONDS,
  VIEWS,
  WRAPPED,
  easeInOut,
  easeOutBack,
  handoffSeconds,
  itemAt,
  itemsSeconds,
  lidAt,
  paperAt,
  ribbonAt,
  type CameraPose,
  type Pose,
  type View,
} from "./pose";

const W = 1;
const D = 1.2;
const H = 0.4;
const RIBBON_W = 0.13;
/** Where the ribbons cross, measured along z (38% of the way down the top). */
const BOW_Z = (0.38 - 0.5) * D;
/** The paper rounds over the top edges with this radius, then tucks under the top sheet. */
const CURL = 0.012;
/** The top sheet: inside the rounded edges, overlapping the tucked lips. */
const TOP_W = W - 0.012;
const TOP_D = D - 0.012;
const KRAFT = 0xb98b5e;
const CORE = 0xfbf7f0;

/** The tear front sits this far along the dragged path; the rest is the lifted strip. */
const FRONT_RATIO = 0.5;
const FEED_STEP = 0.012;
const MIN_MOVE = 0.006;
const FLAP_ROWS = 28;
const SPARKS = 90;
/** Rows of the top sheet, front to back, so it can bend as it comes away. */
const TOP_ROWS = 10;
/** Small bits of paper in the air at once while tearing. */
const BITS = 28;
/** Corners round each bit. */
const FLAKE = 6;
/**
 * The most pixels a small picture may be drawn with when it is drawn finer
 * than the screen. Low power: what the recipient's page draws on a phone
 * already (375 x 536 at 1.75 is 615 000).
 */
const PIXEL_BUDGET = { full: 1_600_000, lowPower: 650_000 };

/**
 * The charcoal table's swirl of gold: a loose, tilted ring of glitter going
 * round the parcel, each grain twinkling on its own beat. Every grain has four
 * random numbers (aSeed) and a size; where it is comes from those and the
 * time alone, worked out on the graphics card.
 */
const FX_VERTEX = /* glsl */ `
attribute vec4 aSeed;
attribute float aSize;
uniform float uTime;
uniform float uScale;
varying float vAlpha;
void main() {
  float t = uTime;
  float ang = aSeed.x * 6.2832 + t * (0.16 + aSeed.w * 0.07);
  float rad = 1.02 + (aSeed.z - 0.5) * 0.42 + sin(ang * 3.0 + aSeed.y * 6.0) * 0.05;
  float y = 0.3 + (aSeed.y - 0.5) * 0.2 + sin(ang + 1.1) * 0.24;
  vec3 p = vec3(cos(ang) * rad, y, sin(ang) * rad * 0.9);
  vAlpha = 0.5 + 0.5 * sin(t * (1.2 + aSeed.w * 2.2) + aSeed.y * 40.0);
  float size = 0.05 + aSize * 0.08;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = max(-mv.z, 0.1);
  // Never a big blur across the lens: capped in size, gone before they reach it.
  gl_PointSize = min(size * uScale / depth, uScale * 0.04);
  vAlpha *= clamp(1.5 - (depth - 3.0) * 0.18, 0.3, 1.0) * smoothstep(1.8, 3.2, depth);
  gl_Position = projectionMatrix * mv;
}
`;
const FX_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor, a * a * vAlpha * 0.9);
}
`;

export interface SceneCallbacks {
  /** The bow was pulled far enough (or tapped) to untie. */
  onBowPull(): void;
  /** The tear front advanced: new paper-space points for stroke `id`. */
  onTearFront(id: number, pts: number[]): void;
  onTearEnd(id: number): void;
  /** Finger speed in paper widths per second while tearing. */
  onTearSpeed(speed: number): void;
  /**
   * The browser took the drawing context away (the graphics card was reset,
   * or is too busy): nothing is drawn until `onContextRestored`.
   */
  onContextLost?(): void;
  /** The drawing context is back and the picture is drawn again. */
  onContextRestored?(): void;
}

/** What a parcel looks like on the outside; `setLook` changes any of it in place. */
export interface SceneLook {
  top: PaperFace;
  sides: SceneOptions["sides"];
  ribbonColor: string;
  tag: { to: string; from: string };
}

/** Printed paper for one face, with an optional foil map (G = roughness, B = metalness). */
export interface PaperFace {
  map: HTMLCanvasElement;
  foil: HTMLCanvasElement | null;
  /**
   * For the top: the same print, never torn. A strip lifting off shows the
   * print it had, which the torn `map` no longer holds.
   */
  whole?: HTMLCanvasElement;
}

/** One paper thing inside the box: its printed face and its size on the table. */
export interface BoxItem {
  face: HTMLCanvasElement;
  width: number;
  depth: number;
  /** Settles when the face has been drawn again with its fonts or picture; it is re-uploaded then. */
  ready?: Promise<unknown>;
}

export interface SceneOptions {
  container: HTMLElement;
  /** The tear engine's canvas: printed paper with transparent holes where torn. */
  top: PaperFace;
  sides: { front: PaperFace; back: PaperFace; left: PaperFace; right: PaperFace };
  items: BoxItem[];
  ribbonColor: string;
  tag: { to: string; from: string };
  /** Half-width of a torn strip in paper widths; must match the tear engine. */
  stripHalfWidth: number;
  reducedMotion: boolean;
  /** Phones and other modest GPUs: smaller shadow map, fewer extras. */
  lowPower: boolean;
  callbacks: SceneCallbacks;
}

export type PointerMode = "none" | "bow" | "paper";
export type { View };

interface Tween {
  start: number;
  duration: number;
  ease: (t: number) => number;
  step: (k: number) => void;
  resolve: () => void;
  /** Moves the camera, rather than the parcel. */
  camera?: boolean;
}

interface Scrap {
  mesh: THREE.Object3D;
  materials: THREE.Material[];
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}

interface Stroke {
  id: number;
  pointerId: number;
  /** Finger path in paper space, flat [u, v, ...]. */
  pts: number[];
  /** Cumulative length at each point, in paper widths. */
  lens: number[];
  /** How far along the path the engine has been fed. */
  fed: number;
  lastTime: number;
}


/**
 * A canvas as a texture. Printed paper is mipmapped: seen small (a phone) and
 * slowly drifting, an unfiltered print crawls and shimmers along its stripes.
 */
function texture(canvas: HTMLCanvasElement, color = true, mipmaps = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = mipmaps;
  t.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = mipmaps ? 8 : 4;
  return t;
}

/** A soft rounded rectangle of shade: where the box stands on the felt, the light cannot get in. */
function footprintTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const inset = size * 0.16;
  // Blur by shadow (every browser has it): the shape itself is drawn off the canvas.
  const soft = (blur: number, alpha: number, shrink: number) => {
    ctx.shadowColor = `rgba(0,0,0,${alpha})`;
    ctx.shadowBlur = blur;
    ctx.shadowOffsetX = size * 2;
    ctx.fillStyle = "#000";
    ctx.fillRect(inset + shrink - size * 2, inset + shrink, size - (inset + shrink) * 2, size - (inset + shrink) * 2);
  };
  soft(22, 0.85, 0);
  soft(6, 0.55, 3);
  return texture(canvas);
}

/**
 * Kraft card: warm mottle, darker fibres and a few pale flecks, tiling.
 * What shows through the torn paper, so it should look like card, not paint.
 */
function kraftTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = "#c79a6b";
  ctx.fillRect(0, 0, size, size);
  // Mottle: soft blotches, drawn three times over so they wrap round the edges.
  for (let i = 0; i < 30; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 24 + Math.random() * 50;
    const dark = Math.random() < 0.55;
    for (let ox = -size; ox <= size; ox += size) for (let oy = -size; oy <= size; oy += size) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, dark ? "rgba(120,78,40,0.075)" : "rgba(236,200,150,0.07)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  // Fibres: short, mostly along one direction, as card is rolled.
  ctx.lineCap = "round";
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = (Math.random() - 0.5) * 0.9;
    const len = 2 + Math.random() * 7;
    const pale = Math.random() < 0.25;
    ctx.strokeStyle = pale ? "rgba(245,226,196,0.35)" : `rgba(92,58,28,${0.12 + Math.random() * 0.16})`;
    ctx.lineWidth = pale ? 0.8 : 0.6 + Math.random() * 0.6;
    ctx.beginPath();
    for (let ox = -size; ox <= size; ox += size) for (let oy = -size; oy <= size; oy += size) {
      ctx.moveTo(x + ox, y + oy);
      ctx.lineTo(x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len);
    }
    ctx.stroke();
  }
  const t = texture(canvas, true, true);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Where a side of the wrapping parted from the top: solid paper, then a
 * ragged edge in its last few percent (texture v near 1), used as an alpha
 * map. While wrapped that end is tucked under the top sheet; it shows when
 * the sides fall open.
 */
function raggedEndTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  // Canvas top is v = 1 (textures are flipped on upload).
  let y = h * 0.03;
  for (let x = 0; x <= w; x += 2) {
    y += (Math.random() - 0.5) * 2.2;
    y = Math.min(h * 0.05, Math.max(h * 0.006, y));
    ctx.lineTo(x, y + (Math.random() < 0.18 ? Math.random() * 2.2 : 0));
  }
  ctx.lineTo(w, 0);
  ctx.closePath();
  ctx.fill();
  const t = new THREE.CanvasTexture(canvas);
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

/**
 * Shade a ribbon band throws on the paper around it, across its width: none
 * at the outer edge, deepening to the band's own edge, flat beneath it.
 */
function bandShadeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 4);
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.2, "rgba(0,0,0,0.42)");
  g.addColorStop(0.8, "rgba(0,0,0,0.42)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 4);
  return texture(canvas);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is unavailable");
  return [canvas, ctx];
}

/** Fine fibre noise used as a bump map so paper and card catch the light unevenly. */
function grainTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = 118 + Math.random() * 20;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

/** A soft round gradient: light pools, contact shadows, blurred lights, dust. */
function radialTexture(stops: Array<[number, string]>): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return texture(canvas);
}

/**
 * A ribbon: a band following `path`, `width(k)` wide across `across`, gently
 * cupped so it catches a highlight down its middle like satin under tension.
 * `notch` cuts a V into the far end.
 */
/**
 * A sheet that stands up in its own x–y plane, facing +z, then rounds over
 * backwards (towards -z) with radius `r` and runs on flat for `flat`: paper
 * or ribbon turning over the top edge of the box. The texture runs on round
 * the bend.
 */
function curlGeometry(width: number, straight: number, r: number, flat: number, segments = 7): THREE.BufferGeometry {
  const rows: Array<[number, number]> = [
    [0, 0],
    [straight, 0],
  ];
  for (let i = 1; i <= segments; i++) {
    const a = (i / segments) * (Math.PI / 2);
    rows.push([straight + r * Math.sin(a), -r + r * Math.cos(a)]);
  }
  if (flat > 0) rows.push([straight + r, -r - flat]);
  const lengths = [0];
  for (let i = 1; i < rows.length; i++) {
    const [y0, z0] = rows[i - 1] as [number, number];
    const [y1, z1] = rows[i] as [number, number];
    lengths.push((lengths[i - 1] as number) + Math.hypot(y1 - y0, z1 - z0));
  }
  const total = lengths[lengths.length - 1] as number;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  rows.forEach(([y, z], i) => {
    const v = (lengths[i] as number) / total;
    positions.push(-width / 2, y, z, width / 2, y, z);
    uvs.push(0, v, 1, v);
    if (i < rows.length - 1) {
      const a = i * 2;
      index.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * Woven satin: a smooth face (the sheen comes from the material, not from
 * ridges painted in), a woven selvedge at both edges. `along` says which
 * texture axis runs down the ribbon.
 */
function satinTexture(along: "u" | "v"): THREE.CanvasTexture {
  const across = 128;
  const length = 8;
  const [canvas, ctx] = along === "u" ? makeCanvas(length, across) : makeCanvas(across, length);
  for (let i = 0; i < across; i++) {
    const t = i / (across - 1);
    const edge = Math.min(t, 1 - t);
    let shade = 242;
    if (edge < 0.022) shade -= 40;
    else if (edge < 0.04) shade += 6;
    else if (edge < 0.05) shade -= 10;
    const c = Math.max(0, Math.min(255, Math.round(shade)));
    ctx.fillStyle = `rgb(${c},${c},${c})`;
    if (along === "u") ctx.fillRect(0, i, length, 1);
    else ctx.fillRect(i, 0, 1, length);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * A handful of colours from a printed paper, to tint the bits torn off it:
 * pixels picked across it, plus the paper's white core (a bit lands either
 * way up). Falls back to the core alone when the canvas cannot be read.
 */
function sampleColors(canvas: HTMLCanvasElement): THREE.Color[] {
  const core = new THREE.Color(CORE);
  const colors = [core, core];
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.width || !canvas.height) return colors;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 14; i++) {
      const x = Math.floor((0.1 + 0.8 * Math.random()) * canvas.width);
      const y = Math.floor((0.1 + 0.8 * Math.random()) * canvas.height);
      const o = (y * canvas.width + x) * 4;
      if ((data[o + 3] ?? 0) < 200) continue;
      colors.push(new THREE.Color().setRGB((data[o] ?? 0) / 255, (data[o + 1] ?? 0) / 255, (data[o + 2] ?? 0) / 255, THREE.SRGBColorSpace));
    }
  } catch {
    // A canvas that cannot be read back: white bits only.
  }
  return colors;
}

function ribbonGeometry(
  path: THREE.Vector3[],
  across: THREE.Vector3,
  width: (k: number) => number,
  cup = 0.012,
  notch = 0,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const last = path.length - 1;
  const tangent = new THREE.Vector3();
  const outward = new THREE.Vector3();
  path.forEach((p, i) => {
    const k = i / last;
    const half = width(k) / 2;
    const next = path[Math.min(last, i + 1)] ?? p;
    const prev = path[Math.max(0, i - 1)] ?? p;
    tangent.subVectors(next, prev).normalize();
    outward.crossVectors(across, tangent).normalize();
    const bulge = cup * (width(k) / RIBBON_W);
    const pull = i === last ? notch : 0;
    positions.push(p.x + across.x * half, p.y + across.y * half, p.z + across.z * half);
    positions.push(
      p.x + outward.x * bulge - tangent.x * pull,
      p.y + outward.y * bulge - tangent.y * pull,
      p.z + outward.z * bulge - tangent.z * pull,
    );
    positions.push(p.x - across.x * half, p.y - across.y * half, p.z - across.z * half);
    uvs.push(k, 0, k, 0.5, k, 1);
    if (i < last) {
      const a = i * 3;
      index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export class ParcelScene {
  private readonly options: SceneOptions;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
  private readonly raycaster = new THREE.Raycaster();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly observer: ResizeObserver;

  private paperTexture: THREE.CanvasTexture;
  /** The untorn print, for the lifted strip's underside (the paper texture itself when there is none). */
  private wholeMap: THREE.Texture;
  private readonly paperTop: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  /** Wrapping paper as a material; set in the constructor, used again by `setLook`. */
  private readonly makePaperMaterial: (face: PaperFace, map: THREE.Texture) => THREE.MeshStandardMaterial;
  private readonly edgeShadeMaterials: THREE.MeshBasicMaterial[] = [];
  /** The printed outside of each side, front, back, right, left. */
  private readonly sideOuters: Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = [];
  private readonly satins: THREE.MeshPhysicalMaterial[] = [];
  private tagText: { to: string; from: string };
  private readonly paintTag: () => void;
  /** The top sheet's vertex positions lying flat, to bend from. */
  private readonly topFlat: Float32Array;
  private readonly edgeShade: THREE.Group;
  private readonly tagString: THREE.Mesh;
  private readonly backdropWatch: MutationObserver;
  private stringKey = "";
  /** A picture taller than it is wide (a phone held upright): the dropped tag goes in front of the box. */
  private narrow = false;
  /** A pointer pressed beside the parcel while tearing: its stroke starts when it reaches the paper. */
  private reaching: number | null = null;
  /** Small torn bits, one mesh; their state is position, velocity, spin, age (-1 = free). */
  private readonly bits: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** The outline every bit is cut to, flat in x–z, unit size. */
  private readonly flakeShape: number[] = [0, 0, 0];
  private readonly bitState = new Float32Array(BITS * 10);
  private bitsLive = 0;
  private nextBit = 0;
  /** Torn length still to go before the tear flicks up another bit. */
  private untilBit = 0.02;
  /** Colours a bit can be: the paper's own, sampled from its print, and the white of its core. */
  private bitColors: THREE.Color[] = [];
  private readonly sideHinges: THREE.Group[] = [];
  private readonly lid = new THREE.Group();
  private readonly ribbon = new THREE.Group();
  private readonly bow = new THREE.Group();
  private readonly ribbonParts: Array<{ mesh: THREE.Object3D; axis: "x" | "y" }> = [];
  private readonly tagMesh: THREE.Mesh;
  private readonly tissue: THREE.Group[] = [];
  private readonly items: THREE.Mesh[] = [];
  private readonly glow = new THREE.PointLight(0xffd7a1, 0, 3.2, 1.5);
  private readonly glowSprite: THREE.Sprite;
  private readonly lights: Array<{ sprite: THREE.Sprite; base: number; rate: number; phase: number }> = [];
  private readonly dust: THREE.Points;
  /** The charcoal table's gold swirl (see FX_VERTEX). */
  private readonly fx: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly fxMaterial: THREE.ShaderMaterial;
  private readonly sparks: THREE.Points;
  private readonly sparkVelocity = new Float32Array(SPARKS * 3);
  private sparkAge = -1;
  private readonly flap = new THREE.Group();
  private readonly flapGeometry = new THREE.BufferGeometry();
  private readonly flapPositions = new Float32Array(FLAP_ROWS * 2 * 3);
  private readonly flapUvs = new Float32Array(FLAP_ROWS * 2 * 2);
  private readonly flapMaterials: THREE.MeshStandardMaterial[] = [];

  private tweens: Tween[] = [];
  private scraps: Scrap[] = [];
  private stroke: Stroke | null = null;
  private nextStrokeId = 1;
  private pull: { pointerId: number; x: number; y: number; moved: number } | null = null;
  private mode: PointerMode = "none";
  private frame = 0;
  private lastFrame = 0;
  private clock = 0;
  private paperDirtyFrames = 0;
  private contextLost = false;
  private swayAmount = 1;
  private elevation = THREE.MathUtils.degToRad(VIEWS.hero.elevation);
  private focusRadius = VIEWS.hero.radius;
  private target = new THREE.Vector3(...VIEWS.hero.target);
  private disposed = false;
  private pose: Pose = { ...WRAPPED };
  private frameShift: [number, number] = [0, 0];
  private viewZoom = 1;
  private onScreen = true;
  private readonly visibility: IntersectionObserver;

  constructor(options: SceneOptions) {
    this.options = options;
    const { container, lowPower } = options;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(this.pixelRatioFor(container.clientWidth, container.clientHeight));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    const canvas = this.renderer.domElement;
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none";
    canvas.setAttribute("aria-hidden", "true");
    container.appendChild(canvas);

    // Light: one warm lamp above-left, a cool rim from behind to lift the
    // edges off the dark table, soft sky fill, and room reflections for the
    // satin and the foil.
    this.reflectRoom();
    this.scene.environmentIntensity = 0.42;

    const lamp = new THREE.DirectionalLight(0xffe6c4, 2.15);
    lamp.position.set(-1.6, 3.4, 1.5);
    lamp.castShadow = true;
    const shadowSize = lowPower ? 1024 : 2048;
    lamp.shadow.mapSize.set(shadowSize, shadowSize);
    lamp.shadow.camera.left = -2.4;
    lamp.shadow.camera.right = 2.4;
    lamp.shadow.camera.top = 2.4;
    lamp.shadow.camera.bottom = -2.4;
    lamp.shadow.camera.near = 0.5;
    lamp.shadow.camera.far = 8;
    lamp.shadow.bias = -0.0004;
    lamp.shadow.normalBias = 0.012;
    lamp.shadow.radius = 9;
    lamp.shadow.blurSamples = lowPower ? 8 : 18;
    const rim = new THREE.DirectionalLight(0xa8c6ff, 0.55);
    rim.position.set(1.8, 1.6, -2.4);
    this.scene.add(lamp, rim, new THREE.HemisphereLight(0xcfe3dc, 0x17332d, 0.5));

    const grain = grainTexture();
    this.disposables.push(grain);

    /* ----- The table and the air above it ----- */

    // The felt itself is CSS behind the canvas; these planes add what light does to it.
    const table = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.34 }));
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.scene.add(table);

    const flat = (map: THREE.Texture, size: [number, number], opacity: number, additive: boolean) => {
      const material = new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), material);
      mesh.rotation.x = -Math.PI / 2;
      this.disposables.push(map, material);
      this.scene.add(mesh);
      return mesh;
    };
    // The lamp's pool of warm light on the felt.
    const pool = flat(
      radialTexture([
        [0, "rgba(255,214,150,0.55)"],
        [0.45, "rgba(255,190,120,0.16)"],
        [1, "rgba(255,180,110,0)"],
      ]),
      [4.4, 4.4],
      0.5,
      true,
    );
    pool.position.set(-0.25, 0.002, 0.15);
    // Warm lamplight added to a cold cloth turns grey: on a blue table the
    // pool is kept faint. Follows the page's backdrop as it changes.
    const poolMaterial = pool.material as THREE.MeshBasicMaterial;
    const tintPool = () => {
      const felt = getComputedStyle(container).getPropertyValue("--color-felt").trim();
      const hex = /^#([0-9a-f]{6})$/i.exec(felt)?.[1];
      const [r, , b] = hex ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) : [0, 0, 0];
      poolMaterial.opacity = (b ?? 0) > (r ?? 0) + 16 ? 0.2 : 0.5;
    };
    tintPool();
    this.backdropWatch = new MutationObserver(() => {
      tintPool();
      this.applyLook();
    });
    this.backdropWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-backdrop"] });
    // Where the box meets the table, the light cannot reach.
    const contact = flat(
      radialTexture([
        [0, "rgba(0,0,0,0.9)"],
        [0.55, "rgba(0,0,0,0.55)"],
        [1, "rgba(0,0,0,0)"],
      ]),
      [1.95, 2.2],
      0.6,
      false,
    );
    contact.position.set(0.04, 0.004, 0.03);
    // And right at its foot, a tight dark line: the box stands on the felt, it does not hover.
    const foot = flat(footprintTexture(), [(W + 0.02) / 0.68, (D + 0.02) / 0.68], 0.78, false);
    foot.position.set(0.006, 0.005, -0.004);

    // A string of lights lying on the table behind, far out of focus.
    const disc = radialTexture([
      [0, "rgba(255,255,255,1)"],
      [0.42, "rgba(255,255,255,0.85)"],
      [0.6, "rgba(255,255,255,0.28)"],
      [1, "rgba(255,255,255,0)"],
    ]);
    this.disposables.push(disc);
    const lightColors = [0xffc46b, 0xffe0a8, 0xff8f7a, 0xffd28a, 0xf6b3c1];
    const lightCount = lowPower ? 9 : 16;
    for (let i = 0; i < lightCount; i++) {
      const material = new THREE.SpriteMaterial({
        map: disc,
        color: lightColors[i % lightColors.length],
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.disposables.push(material);
      const sprite = new THREE.Sprite(material);
      const along = i / (lightCount - 1);
      const size = 0.24 + Math.random() * 0.3;
      sprite.scale.set(size, size, 1);
      sprite.position.set(
        -1.9 + along * 3.8 + (Math.random() - 0.5) * 0.3,
        0.08 + Math.random() * 0.1,
        -1.05 - Math.random() * 0.75 - Math.sin(along * Math.PI) * 0.35,
      );
      this.lights.push({ sprite, base: 0.2 + Math.random() * 0.26, rate: 0.5 + Math.random() * 0.9, phase: Math.random() * 6.3 });
      this.scene.add(sprite);
    }

    // Dust drifting through the lamp light.
    const dustCount = lowPower ? 40 : 80;
    const dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 3.4;
      dustPositions[i * 3 + 1] = 0.15 + Math.random() * 1.7;
      dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 3;
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
    const dustMaterial = new THREE.PointsMaterial({
      map: disc,
      color: 0xffe2b8,
      size: 0.016,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(dustGeometry, dustMaterial);
    this.disposables.push(dustMaterial);
    this.scene.add(this.dust);

    // The charcoal table's swirl of gold: where each grain is is worked out on
    // the graphics card from the time, so nothing is moved here.
    const fxCount = lowPower ? 120 : 200;
    const seeds = new Float32Array(fxCount * 4);
    const sizes = new Float32Array(fxCount);
    for (let i = 0; i < fxCount; i++) {
      for (let k = 0; k < 4; k++) seeds[i * 4 + k] = Math.random();
      sizes[i] = Math.random();
    }
    const fxGeometry = new THREE.BufferGeometry();
    // Positions are made in the shader; this only gives three.js a count and bounds.
    fxGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(fxCount * 3), 3));
    fxGeometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    fxGeometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    this.fxMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 400 },
        uColor: { value: new THREE.Color(0xffd38f) },
      },
      vertexShader: FX_VERTEX,
      fragmentShader: FX_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fx = new THREE.Points(fxGeometry, this.fxMaterial);
    this.fx.frustumCulled = false;
    this.fx.visible = false;
    this.disposables.push(this.fxMaterial);
    this.scene.add(this.fx);
    this.applyLook();

    // Gold sparks for the moment the lid comes off.
    const sparkGeometry = new THREE.BufferGeometry();
    sparkGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    const sparkMaterial = new THREE.PointsMaterial({
      map: disc,
      color: 0xffd27a,
      size: 0.034,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparks = new THREE.Points(sparkGeometry, sparkMaterial);
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    this.disposables.push(sparkMaterial);
    this.scene.add(this.sparks);

    /* ----- The box ----- */

    const card = kraftTexture();
    card.repeat.set(2, 2);
    const kraft = new THREE.MeshStandardMaterial({ color: 0xffffff, map: card, roughness: 0.9, bumpMap: grain, bumpScale: 0.7 });
    const kraftInside = new THREE.MeshStandardMaterial({ color: 0xb08a66, map: card, roughness: 0.96, bumpMap: grain, bumpScale: 0.7 });
    this.disposables.push(card, kraft, kraftInside);

    const wall = 0.018;
    const bodyH = H - 0.03;
    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    const bw = W - 0.012;
    const bd = D - 0.012;
    addBox(bw, wall, bd, 0, wall / 2, 0, kraftInside);
    addBox(bw, bodyH, wall, 0, bodyH / 2, bd / 2 - wall / 2, kraft);
    addBox(bw, bodyH, wall, 0, bodyH / 2, -bd / 2 + wall / 2, kraft);
    addBox(wall, bodyH, bd, bw / 2 - wall / 2, bodyH / 2, 0, kraft);
    addBox(wall, bodyH, bd, -bw / 2 + wall / 2, bodyH / 2, 0, kraft);

    const skirt = 0.085;
    const lidTop = new THREE.Mesh(new RoundedBoxGeometry(W - 0.004, 0.02, D - 0.004, 2, 0.006), kraft);
    lidTop.position.y = H - 0.01;
    lidTop.castShadow = lidTop.receiveShadow = true;
    this.lid.add(lidTop);
    const addSkirt = (w: number, d: number, x: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, skirt, d), kraft);
      mesh.position.set(x, H - 0.02 - skirt / 2, z);
      mesh.castShadow = true;
      this.lid.add(mesh);
    };
    addSkirt(W - 0.004, 0.012, 0, (D - 0.004) / 2 - 0.006);
    addSkirt(W - 0.004, 0.012, 0, -(D - 0.004) / 2 + 0.006);
    addSkirt(0.012, D - 0.004, (W - 0.004) / 2 - 0.006, 0);
    addSkirt(0.012, D - 0.004, -(W - 0.004) / 2 + 0.006, 0);
    this.scene.add(this.lid);

    // What is inside: paper things lying in the box, tissue over them, a warm glow.
    const edge = new THREE.MeshStandardMaterial({ color: 0xe9dfce, roughness: 0.95, transparent: true });
    this.disposables.push(edge);
    const places: Array<[number, number, number]> = [
      [-0.13, -0.17, -0.18],
      [0.17, 0.22, 0.24],
      [0.27, -0.2, 0.1],
      [-0.2, 0.26, -0.3],
      [0.04, -0.02, 0.42],
      [-0.26, -0.04, 0.22],
    ];
    options.items.forEach((item, i) => {
      const map = texture(item.face);
      void item.ready?.then(() => {
        if (!this.disposed) map.needsUpdate = true;
      });
      const face = new THREE.MeshStandardMaterial({ map, roughness: 0.9, bumpMap: grain, bumpScale: 0.35, transparent: true });
      this.disposables.push(map, face);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(item.width, 0.007, item.depth), [edge, edge, face, edge, edge, edge]);
      const [x, z, yaw] = places[i % places.length] ?? [0, 0, 0];
      mesh.position.set(x, 0.05 + i * 0.012, z);
      mesh.rotation.y = yaw;
      mesh.castShadow = true;
      mesh.userData.home = mesh.position.clone();
      mesh.userData.yaw = yaw;
      this.items.push(mesh);
      this.scene.add(mesh);
    });
    this.glow.position.set(0, 0.22, 0);
    this.scene.add(this.glow);
    const glowMap = radialTexture([
      [0, "rgba(255,226,170,0.9)"],
      [0.4, "rgba(255,200,130,0.35)"],
      [1, "rgba(255,190,120,0)"],
    ]);
    const glowMaterial = new THREE.SpriteMaterial({
      map: glowMap,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.disposables.push(glowMap, glowMaterial);
    this.glowSprite = new THREE.Sprite(glowMaterial);
    this.glowSprite.scale.set(2.3, 2.3, 1);
    this.glowSprite.position.set(0, 0.34, 0);
    this.scene.add(this.glowSprite);

    const tissueMaterial = new THREE.MeshStandardMaterial({
      color: CORE,
      roughness: 1,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    this.disposables.push(tissueMaterial);
    for (const side of [-1, 1] as const) {
      const sheet = new THREE.PlaneGeometry(W * 0.56, D - 0.06, 18, 22);
      const pos = sheet.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        // Crinkle: uneven little ridges, like tissue that has been scrunched once.
        const x = pos.getX(i);
        const y = pos.getY(i);
        pos.setZ(i, Math.sin(x * 31 + side) * 0.007 + Math.sin(y * 23 + x * 9) * 0.008 + (Math.random() - 0.5) * 0.006);
      }
      sheet.computeVertexNormals();
      sheet.rotateX(-Math.PI / 2);
      // Hinge along the outer long edge, so the sheet folds out over the box wall.
      sheet.translate((-side * W * 0.56) / 2, 0, 0);
      const mesh = new THREE.Mesh(sheet, tissueMaterial);
      mesh.receiveShadow = true;
      const hinge = new THREE.Group();
      hinge.position.set(side * (W / 2 - 0.03), bodyH - 0.05, 0);
      hinge.add(mesh);
      hinge.userData.side = side;
      this.tissue.push(hinge);
      this.scene.add(hinge);
    }

    /* ----- Wrapping paper ----- */

    // The sides' paper ends raggedly where it parted from the top (only seen once they fall open).
    const ragged = raggedEndTexture();
    const core = new THREE.MeshStandardMaterial({
      color: CORE,
      roughness: 0.95,
      side: THREE.BackSide,
      alphaMap: ragged,
      alphaTest: 0.5,
      bumpMap: grain,
      bumpScale: 0.35,
    });
    this.disposables.push(ragged, core);
    // Coated wrapping paper: a soft sheen that slides over it as the view drifts,
    // broken up by the fibres of the stock.
    const paperMaterial = (face: PaperFace, map: THREE.Texture) => {
      const material = new THREE.MeshStandardMaterial({ map, roughness: 0.52, bumpMap: grain, bumpScale: 0.55 });
      if (face.foil) {
        // Foil ink: metallic and smooth where the mask says so, plain paper elsewhere.
        const orm = texture(face.foil, false);
        material.roughnessMap = orm;
        material.metalnessMap = orm;
        material.roughness = 1;
        material.metalness = 1;
        material.envMapIntensity = 2.6;
        this.disposables.push(orm);
      }
      this.disposables.push(material);
      return material;
    };
    this.makePaperMaterial = paperMaterial;

    this.paperTexture = texture(options.top.map, true, true);
    this.disposables.push(this.paperTexture);
    const topMaterial = paperMaterial(options.top, this.paperTexture);
    // Torn edges antialiased by coverage (the canvas is multisampled), not cut at a hard threshold.
    topMaterial.alphaTest = 0.04;
    topMaterial.alphaToCoverage = true;
    this.paperTop = new THREE.Mesh(new THREE.PlaneGeometry(TOP_W, TOP_D, 1, TOP_ROWS), topMaterial);
    this.topFlat = Float32Array.from((this.paperTop.geometry.attributes.position as THREE.BufferAttribute).array);
    this.paperTop.rotation.x = -Math.PI / 2;
    this.paperTop.position.y = H + 0.003;
    this.paperTop.receiveShadow = true;
    this.scene.add(this.paperTop);

    // The paper's own thickness, as the shade its torn edge throws on the card
    // below: the same picture, black, shifted away from the lamp, in two
    // steps so it softens. Moves with the sheet; hidden once it comes away.
    this.edgeShade = new THREE.Group();
    for (const [shift, opacity] of [
      [0.0045, 0.34],
      [0.011, 0.16],
    ] as const) {
      const geometry = new THREE.PlaneGeometry(TOP_W, TOP_D);
      const uv = geometry.attributes.uv as THREE.BufferAttribute;
      // Towards the lamp is -x and +z (paper u down, v up): sample the paper from there.
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) - shift / TOP_W, uv.getY(i) - (shift * 0.8) / TOP_D);
      const material = new THREE.MeshBasicMaterial({
        color: 0x000000,
        map: this.paperTexture,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      this.disposables.push(material);
      this.edgeShadeMaterials.push(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.z = -0.0017;
      this.edgeShade.add(mesh);
    }
    this.paperTop.add(this.edgeShade);

    const sides: Array<[PaperFace, number, number, number, number]> = [
      [options.sides.front, W + 0.006, 0, 0, D / 2 + 0.003],
      [options.sides.back, W + 0.006, Math.PI, 0, -D / 2 - 0.003],
      [options.sides.right, D + 0.006, Math.PI / 2, W / 2 + 0.003, 0],
      [options.sides.left, D + 0.006, -Math.PI / 2, -W / 2 - 0.003, 0],
    ];
    for (const [face, width, yaw, x, z] of sides) {
      const map = texture(face.map, true, true);
      this.disposables.push(map);
      // Up the side, round the edge, and tucked under the top sheet.
      const geometry = curlGeometry(width, H - 0.004 - CURL, CURL, 0.022);
      const outerMaterial = paperMaterial(face, map);
      outerMaterial.alphaMap = ragged;
      outerMaterial.alphaTest = 0.5;
      const outer = new THREE.Mesh(geometry, outerMaterial);
      outer.castShadow = outer.receiveShadow = true;
      this.sideOuters.push(outer);
      const inner = new THREE.Mesh(geometry, core);
      inner.receiveShadow = true;
      const hinge = new THREE.Group();
      hinge.add(outer, inner);
      const holder = new THREE.Group();
      holder.position.set(x, 0.006, z);
      holder.rotation.y = yaw;
      holder.add(hinge);
      this.sideHinges.push(hinge);
      this.scene.add(holder);
    }

    /* ----- Ribbon, bow and tag ----- */

    const ribbonColor = new THREE.Color(options.ribbonColor);
    // Satin: a long, soft highlight running down the ribbon (anisotropic),
    // woven selvedges, and a pale sheen at grazing angles.
    const satinFor = (along: "u" | "v") => {
      const weave = satinTexture(along);
      const material = new THREE.MeshPhysicalMaterial({
        color: ribbonColor.clone().multiplyScalar(0.9),
        map: weave,
        roughness: 0.34,
        anisotropy: 0.8,
        anisotropyRotation: along === "u" ? 0 : Math.PI / 2,
        sheen: 0.35,
        sheenRoughness: 0.4,
        sheenColor: ribbonColor.clone().lerp(new THREE.Color(0xffffff), 0.35),
        clearcoat: 0.18,
        clearcoatRoughness: 0.45,
        envMapIntensity: 1.25,
        side: THREE.DoubleSide,
      });
      this.disposables.push(weave, material);
      this.satins.push(material);
      return material;
    };
    const satin = satinFor("u");
    const satinV = satinFor("v");
    const lift = 0.007;
    // The soft shade each band throws on the paper either side of it, so the
    // ribbon lies on the paper instead of looking printed on it.
    const shadeMap = bandShadeTexture();
    const shade = new THREE.MeshBasicMaterial({
      map: shadeMap,
      color: 0x000000,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.disposables.push(shadeMap, shade);
    const SHADE_W = RIBBON_W * 1.55;
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, axis: "x" | "y") => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.ribbon.add(mesh);
      this.ribbonParts.push({ mesh, axis });
      return mesh;
    };
    /** A band's shade, as a child of the band so it goes wherever the band goes. */
    const underlay = (band: THREE.Mesh, geometry: THREE.BufferGeometry, depth: number) => {
      const mesh = new THREE.Mesh(geometry, shade);
      mesh.position.z = -depth;
      mesh.renderOrder = -1;
      band.add(mesh);
    };
    /** Flat along the top, anchored at one end so it can be whisked away from it. */
    const flatStrip = (w: number, h: number, anchor: "x" | "y", sign: number) => {
      const geometry = new THREE.PlaneGeometry(w, h);
      if (anchor === "x") geometry.translate((sign * w) / 2, 0, 0);
      else geometry.translate(0, (sign * h) / 2, 0);
      const band = add(geometry, anchor === "x" ? satin : satinV, anchor);
      // Across the band is the shade texture's u, whichever way the band runs.
      const under = new THREE.PlaneGeometry(anchor === "x" ? w : SHADE_W, anchor === "x" ? SHADE_W : h);
      if (anchor === "x") {
        under.translate((sign * w) / 2, 0, 0);
        const uv = under.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
      } else under.translate(0, (sign * h) / 2, 0);
      // Away from the lamp: towards +x, and -z (local +y of a band lying on the top).
      under.translate(0.004, 0.003, 0);
      underlay(band, under, lift - 0.0035);
      return band;
    };
    /** Up a side from the table and round the edge to meet the top run at `top`. */
    const r = CURL + lift - 0.003;
    const sideStrip = (top: number) => {
      const band = add(curlGeometry(RIBBON_W, top - r, r, 0), satinV, "y");
      const under = new THREE.PlaneGeometry(SHADE_W, top - r);
      under.translate(0, (top - r) / 2, 0);
      underlay(band, under, lift - 0.0035);
      return band;
    };
    const runZ = D + 2 * lift - 2 * r;
    const runX = W + 2 * lift - 2 * r;
    const topZ = flatStrip(RIBBON_W, runZ, "y", -1);
    topZ.rotation.x = -Math.PI / 2;
    topZ.position.set(0, H + lift, -runZ / 2);
    const frontZ = sideStrip(H + lift);
    frontZ.position.set(0, 0, D / 2 + lift);
    const backZ = sideStrip(H + lift);
    backZ.rotation.y = Math.PI;
    backZ.position.set(0, 0, -D / 2 - lift);
    const topX = flatStrip(runX, RIBBON_W, "x", 1);
    topX.rotation.x = -Math.PI / 2;
    topX.position.set(-runX / 2, H + lift + 0.002, BOW_Z);
    const rightX = sideStrip(H + lift + 0.002);
    rightX.rotation.y = Math.PI / 2;
    rightX.position.set(W / 2 + lift, 0, BOW_Z);
    const leftX = sideStrip(H + lift + 0.002);
    leftX.rotation.y = -Math.PI / 2;
    leftX.position.set(-W / 2 - lift, 0, BOW_Z);

    const zAxis = new THREE.Vector3(0, 0, 1);
    const addLoop = (side: number, size: number, yaw: number, pitch: number, lower: number) => {
      const path: THREE.Vector3[] = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        path.push(new THREE.Vector3(side * 0.21 * size * (1 - Math.cos(a)), (0.085 + 0.076 * Math.sin(a)) * size - lower, 0));
      }
      const loop = new THREE.Mesh(
        ribbonGeometry(path, zAxis, (k) => RIBBON_W * size * (0.34 + 1.02 * Math.pow(Math.sin(Math.PI * k), 0.75)), 0.016),
        satin,
      );
      loop.rotation.set(pitch, side * yaw, 0);
      loop.castShadow = loop.receiveShadow = true;
      this.bow.add(loop);
    };
    for (const side of [-1, 1] as const) {
      addLoop(side, 1, 0.4, 0.36, 0);
      addLoop(side, 0.7, 1.12, 0.2, 0.012);
      const tail = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.012, 0.036, 0.02),
        new THREE.Vector3(side * 0.08, 0.04, 0.1),
        new THREE.Vector3(side * 0.16, 0.016, 0.22),
        new THREE.Vector3(side * 0.2, 0.022, 0.31),
        new THREE.Vector3(side * 0.27, 0.012, 0.4),
      ]).getPoints(22);
      const tailMesh = new THREE.Mesh(
        ribbonGeometry(tail, new THREE.Vector3(1, 0, -side * 0.5).normalize(), (k) => RIBBON_W * (0.6 + 0.34 * k), 0.008, 0.05),
        satin,
      );
      tailMesh.castShadow = tailMesh.receiveShadow = true;
      this.bow.add(tailMesh);
    }
    // The knot: a short turn of ribbon pulled tight round the middle of the
    // loops, fuller in the middle and pinched at its edges.
    const knotPath: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      knotPath.push(new THREE.Vector3(0, Math.sin(a) * 0.034, Math.cos(a) * 0.043));
    }
    // Cupped outwards, so the middle of the turn stands proud of its edges.
    const knot = new THREE.Mesh(ribbonGeometry(knotPath, new THREE.Vector3(1, 0, 0), () => RIBBON_W * 0.8, -0.012), satin);
    knot.rotation.x = 0.32;
    knot.position.y = 0.046;
    knot.castShadow = true;
    this.bow.add(knot);
    this.bow.position.set(0, H + lift, BOW_Z);
    this.bow.userData.home = this.bow.position.clone();
    this.ribbon.add(this.bow);
    // Satin's long highlight needs real tangents: without them they are worked
    // out per triangle and the sheen breaks into hatching across every loop.
    this.ribbon.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshPhysicalMaterial)) return;
      const g = object.geometry as THREE.BufferGeometry;
      if (g.index && g.attributes.normal && g.attributes.uv && !g.attributes.tangent) g.computeTangents();
    });
    this.scene.add(this.ribbon);

    const [tagCanvas] = makeCanvas(640, 352);
    // Mipmapped: the tag is small on screen, and its words would break up.
    const tagTexture = texture(tagCanvas, true, true);
    const tagMaterial = new THREE.MeshStandardMaterial({
      map: tagTexture,
      alphaTest: 0.5,
      roughness: 0.94,
      bumpMap: grain,
      bumpScale: 0.5,
      side: THREE.DoubleSide,
    });
    this.disposables.push(tagTexture, tagMaterial);
    this.tagMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.253), tagMaterial);
    this.tagMesh.rotation.set(-Math.PI / 2, 0, -0.16);
    this.tagMesh.position.set(0.2, H + 0.024, BOW_Z + 0.55);
    this.tagMesh.castShadow = true;
    this.tagMesh.userData.home = this.tagMesh.position.clone();
    this.scene.add(this.tagMesh);
    this.tagText = { ...options.tag };
    const paintTag = () => {
      const ctx = tagCanvas.getContext("2d");
      if (!ctx) return;
      const { width: w, height: h } = tagCanvas;
      ctx.clearRect(0, 0, w, h);
      ctx.beginPath();
      ctx.moveTo(w * 0.14, 0);
      ctx.lineTo(w, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(w * 0.14, h);
      ctx.lineTo(0, h / 2);
      ctx.closePath();
      ctx.fillStyle = "#C9A27A";
      ctx.fill();
      // A paper ring round the hole, as luggage tags have.
      ctx.fillStyle = "#E9D9BC";
      ctx.beginPath();
      ctx.arc(w * 0.1, h / 2, h * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(w * 0.1, h / 2, h * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#1B1A17";
      ctx.textBaseline = "middle";
      ctx.font = `600 ${h * 0.3}px "Caveat Variable", "Segoe Print", cursive`;
      ctx.fillText(`for ${this.tagText.to}`, w * 0.2, h * 0.34, w * 0.76);
      ctx.globalAlpha = 0.75;
      ctx.font = `500 ${h * 0.23}px "Caveat Variable", "Segoe Print", cursive`;
      ctx.fillText(`from ${this.tagText.from}`, w * 0.2, h * 0.68, w * 0.76);
      ctx.globalAlpha = 1;
      tagTexture.needsUpdate = true;
    };
    this.paintTag = paintTag;
    paintTag();
    void document.fonts?.load('600 40px "Caveat Variable"').then(() => {
      if (!this.disposed) paintTag();
    });

    // A length of twine from the tag's hole to the knot: the tag is tied on.
    const twine = new THREE.MeshStandardMaterial({ color: 0xe8dcc4, roughness: 0.95, side: THREE.DoubleSide });
    this.disposables.push(twine);
    this.tagString = new THREE.Mesh(new THREE.BufferGeometry(), twine);
    this.tagString.castShadow = true;
    this.scene.add(this.tagString);

    /* ----- The strip of paper that lifts and curls behind the tear ----- */

    this.flapGeometry.setAttribute("position", new THREE.BufferAttribute(this.flapPositions, 3));
    this.flapGeometry.setAttribute("uv", new THREE.BufferAttribute(this.flapUvs, 2));
    const flapIndex: number[] = [];
    for (let i = 0; i < FLAP_ROWS - 1; i++) {
      const a = i * 2;
      flapIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.flapGeometry.setIndex(flapIndex);
    // Folded back, the strip shows its white reverse uppermost (the strip's
    // faces point down, so that is its back); its print faces the box, taken
    // from an untorn copy, since the torn canvas has nothing left there.
    const wholeMap = options.top.whole ? texture(options.top.whole, true, true) : this.paperTexture;
    if (wholeMap !== this.paperTexture) this.disposables.push(wholeMap);
    this.wholeMap = wholeMap;
    const flapWhite = new THREE.MeshStandardMaterial({ color: CORE, roughness: 0.9, side: THREE.BackSide, bumpMap: grain, bumpScale: 0.45 });
    const flapPrint = new THREE.MeshStandardMaterial({ map: wholeMap, roughness: 0.55, side: THREE.FrontSide, bumpMap: grain, bumpScale: 0.4 });
    this.flapMaterials.push(flapWhite, flapPrint);
    this.disposables.push(this.flapGeometry, flapWhite, flapPrint);
    for (const material of this.flapMaterials) {
      const mesh = new THREE.Mesh(this.flapGeometry, material);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.flap.add(mesh);
    }
    this.flap.visible = false;
    this.scene.add(this.flap);

    // Bits of paper the tear throws up: little irregular flakes, each one
    // colour of the paper (or its white core), all in one mesh whose corners
    // are moved on the CPU: one draw call, nothing to set up per bit.
    for (let i = 0; i < FLAKE; i++) {
      const a = (i / FLAKE) * Math.PI * 2;
      const r = 0.6 + Math.random() * 0.4;
      this.flakeShape.push(Math.cos(a) * r, 0, Math.sin(a) * r * 0.7);
    }
    const flakeIndex: number[] = [];
    for (let b = 0; b < BITS; b++) {
      const o = b * (FLAKE + 1);
      for (let i = 1; i <= FLAKE; i++) flakeIndex.push(o, o + (i % FLAKE) + 1, o + i);
    }
    const flakes = new THREE.BufferGeometry();
    flakes.setAttribute("position", new THREE.BufferAttribute(new Float32Array(BITS * (FLAKE + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    flakes.setAttribute("color", new THREE.BufferAttribute(new Float32Array(BITS * (FLAKE + 1) * 3), 3));
    flakes.setIndex(flakeIndex);
    const flakeMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    this.disposables.push(flakeMaterial);
    this.bits = new THREE.Mesh(flakes, flakeMaterial);
    this.bits.frustumCulled = false;
    this.bits.castShadow = true;
    this.bits.visible = false;
    this.bitState.fill(0);
    for (let i = 0; i < BITS; i++) this.bitState[i * 10 + 9] = -1;
    this.bitColors = sampleColors(options.top.whole ?? options.top.map);
    this.scene.add(this.bits);

    canvas.addEventListener("webglcontextlost", this.onContextLost);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);

    this.observer = new ResizeObserver(() => this.fit());
    this.observer.observe(container);
    this.fit();
    // Nothing is drawn while the tab is hidden or the canvas is scrolled away.
    document.addEventListener("visibilitychange", this.wake);
    this.visibility = new IntersectionObserver((entries) => {
      this.onScreen = entries.some((entry) => entry.isIntersecting);
      this.wake();
    });
    this.visibility.observe(container);
    this.wake();
  }

  /* ---------- Public controls ---------- */

  setMode(mode: PointerMode) {
    this.mode = mode;
    if (mode !== "paper") this.reaching = null;
    this.renderer.domElement.style.cursor = mode === "none" ? "default" : "grab";
    if (mode !== "paper" && this.stroke) this.endStroke();
  }

  /** The tear engine drew on the paper canvas: upload it once, on the next frame (it is drawn in full by then). */
  markPaperDirty() {
    this.paperDirtyFrames = 1;
  }

  /** Moves the camera to one of the staged viewpoints. */
  setView(view: View, instant = false): Promise<void> {
    return this.moveCamera(VIEWS[view], instant ? 0 : 1);
  }

  /** Puts the camera at a viewpoint at once: for scroll-driven pages. */
  setCamera(to: CameraPose) {
    this.tweens = this.tweens.filter((tween) => !tween.camera);
    this.elevation = THREE.MathUtils.degToRad(to.elevation);
    this.focusRadius = to.radius;
    this.target.set(...to.target);
  }

  /**
   * Slides the picture across the screen without changing the perspective,
   * as fractions of its width and height (positive: right and up), so the
   * parcel can sit beside the words on a wide screen and above them on a phone.
   * `zoom` widens the staged views (`setView`) by that factor.
   */
  setFrame(x: number, y: number, zoom = 1) {
    this.viewZoom = zoom;
    if (x === this.frameShift[0] && y === this.frameShift[1]) return;
    this.frameShift = [x, y];
    this.fit();
  }

  /** Where the camera is now, without the slow drift. */
  getCamera(): CameraPose {
    return {
      elevation: THREE.MathUtils.radToDeg(this.elevation),
      radius: this.focusRadius,
      target: [this.target.x, this.target.y, this.target.z],
    };
  }

  /** Where each thing from the box is drawn on screen now, in client pixels; null for one that is hidden. */
  itemRects(): Array<{ left: number; top: number; width: number; height: number } | null> {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.camera.updateMatrixWorld();
    const corner = new THREE.Vector3();
    return this.items.map((item) => {
      if (!item.visible) return null;
      item.updateMatrixWorld();
      const geometry = item.geometry as THREE.BoxGeometry;
      const { width, height, depth } = geometry.parameters;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const sx of [-0.5, 0.5])
        for (const sy of [-0.5, 0.5])
          for (const sz of [-0.5, 0.5]) {
            corner.set(sx * width, sy * height, sz * depth).applyMatrix4(item.matrixWorld).project(this.camera);
            const x = rect.left + ((corner.x + 1) / 2) * rect.width;
            const y = rect.top + ((1 - corner.y) / 2) * rect.height;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
      return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
    });
  }

  /**
   * The lowest point on screen of the box and the paper lying open around
   * it, in client pixels: as drawn now, or as it will be from `view`.
   */
  boxBottom(view?: View): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (view) {
      const was = { elevation: this.elevation, radius: this.focusRadius, target: this.target.clone() };
      this.elevation = THREE.MathUtils.degToRad(VIEWS[view].elevation);
      this.focusRadius = VIEWS[view].radius * this.viewZoom;
      this.target.set(...VIEWS[view].target);
      this.placeCamera(0);
      const bottom = this.boxBottom();
      this.elevation = was.elevation;
      this.focusRadius = was.radius;
      this.target.copy(was.target);
      this.placeCamera(0);
      return bottom;
    }
    this.camera.updateMatrixWorld();
    const p = new THREE.Vector3();
    let bottom = -Infinity;
    const reach = this.pose.paper > 0.5 ? H : 0;
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        p.set(x * (W / 2 + reach), 0, z * (D / 2 + reach)).project(this.camera);
        bottom = Math.max(bottom, rect.top + ((1 - p.y) / 2) * rect.height);
      }
    return bottom;
  }

  /** The parcel's state as progress values; see `Pose`. */
  getPose(): Pose {
    return { ...this.pose };
  }

  /**
   * Poses the parcel: any mix of ribbon, paper, lid, items and handoff,
   * forwards or backwards. Running animations of the parcel stop first.
   */
  setPose(next: Partial<Pose>) {
    this.halt();
    this.applyPose({ ...this.pose, ...next });
  }

  /** Stops the parcel's running animations where they are. Their promises never settle. */
  halt() {
    this.tweens = this.tweens.filter((tween) => tween.camera);
  }

  /** The ribbon goes slack and is whisked off; the tag drops beside the box. */
  async untie(instant = false): Promise<void> {
    const d = this.speed(instant);
    void this.setView("tear", instant);
    await this.animatePose("ribbon", 1, UNTIE_SECONDS * d);
  }

  /** What is left of the paper comes away: the top lifts off, the sides fall open. */
  async removePaper(instant = false): Promise<void> {
    const d = this.speed(instant);
    if (this.stroke) this.endStroke();
    // The last of it gives way with a little flurry of bits along the edges.
    if (d && this.pose.paper === 0) {
      for (let i = 0; i < 14; i++) {
        const along = Math.random() - 0.5;
        const [x, z, dx, dz] =
          i % 4 === 0 ? [along * W, D / 2, 0, 1] : i % 4 === 1 ? [along * W, -D / 2, 0, -1] : i % 4 === 2 ? [W / 2, along * D, 1, 0] : [-W / 2, along * D, -1, 0];
        this.spawnBit(x * 0.96, z * 0.96, dx, dz, 1.3);
      }
    }
    await this.animatePose("paper", 1, PAPER_SECONDS * d);
  }

  /**
   * The lid lifts away, the tissue folds back, light spills out, and what is
   * inside rises, turns to face the viewer and is handed forward (unless
   * `handOff` is false: then it stays risen above the box).
   */
  async openBox(instant = false, handOff = true): Promise<void> {
    const d = this.speed(instant);
    const count = this.items.length;
    const lid = this.animatePose("lid", 1, LID_SECONDS * d);
    if (d) void this.wait(0.34).then(() => this.burst());
    // More things fan out wider, so the camera stands further back for them.
    const back = 1 + Math.max(0, count - 3) * 0.12;
    const openView = { ...VIEWS.open, radius: VIEWS.open.radius * back };
    // Instant (catching up a page) it moves at once, before anything is laid out from it.
    const look = d ? this.wait(0.34).then(() => this.moveCamera(openView, 1)) : this.moveCamera(openView, 0);
    const rise = this.wait(ITEMS_DELAY * d).then(() => this.animatePose("items", 1, itemsSeconds(count) * d));
    await Promise.all([lid, look, rise]);
    if (!handOff) return;
    // Handed forward: each one comes towards the viewer and gives way to the
    // real thing on the page.
    await this.wait(HANDOFF_PAUSE * d);
    await this.animatePose("handoff", 1, handoffSeconds(count) * d);
  }

  /**
   * Everything goes back in, the lid goes on, the paper wraps round and the
   * ribbon ties: the opening run backwards. Resolves when it is tied.
   */
  async pack(instant = false, speed = 1): Promise<void> {
    const d = this.speed(instant) / Math.max(0.1, speed);
    const count = this.items.length;
    if (this.stroke) this.endStroke();
    await this.animatePose("handoff", 0, handoffSeconds(count) * d * this.pose.handoff);
    await this.animatePose("items", 0, itemsSeconds(count) * d * this.pose.items);
    void this.moveCamera(VIEWS.hero, instant ? 0 : 1 / Math.max(0.1, speed));
    await this.animatePose("lid", 0, LID_SECONDS * d * this.pose.lid);
    await this.animatePose("paper", 0, PAPER_SECONDS * d * this.pose.paper);
    await this.animatePose("ribbon", 0, UNTIE_SECONDS * 1.4 * d * this.pose.ribbon);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.visibility.disconnect();
    this.backdropWatch.disconnect();
    document.removeEventListener("visibilitychange", this.wake);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("webglcontextlost", this.onContextLost);
    canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerUp);
    for (const tween of this.tweens) tween.resolve();
    this.tweens = [];
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) object.geometry.dispose();
    });
    for (const d of this.disposables) d.dispose();
    this.scene.environment?.dispose();
    // Let the browser have the GL context back now, not when it gets round to it:
    // pages that rebuild the scene (a new paper chosen) would otherwise pile them up.
    this.renderer.forceContextLoss();
    this.renderer.dispose();
    canvas.remove();
  }

  /* ---------- Posing ---------- */

  private speed(instant: boolean) {
    return instant || this.options.reducedMotion ? 0 : 1;
  }

  /** Resolves after `seconds` of scene time. */
  private wait(seconds: number): Promise<void> {
    return this.tween(seconds, (t) => t, () => {});
  }

  /** Runs one pose value to `to` over `seconds`; the easing lives in the placements. */
  private animatePose(key: keyof Pose, to: number, seconds: number): Promise<void> {
    const from = this.pose[key];
    if (from === to) return Promise.resolve();
    return this.tween(seconds, (t) => t, (k) => this.applyPose({ ...this.pose, [key]: from + (to - from) * k }));
  }

  private moveCamera(to: CameraPose, d: number): Promise<void> {
    this.tweens = this.tweens.filter((tween) => !tween.camera);
    const from = { elevation: this.elevation, radius: this.focusRadius, target: this.target.clone() };
    const goal = new THREE.Vector3(...to.target);
    const promise = this.tween(1.0 * d * this.speed(false), easeInOut, (k) => {
      this.elevation = from.elevation + (THREE.MathUtils.degToRad(to.elevation) - from.elevation) * k;
      this.focusRadius = from.radius + (to.radius * this.viewZoom - from.radius) * k;
      this.target.lerpVectors(from.target, goal, k);
    });
    const last = this.tweens[this.tweens.length - 1];
    if (last) last.camera = true;
    return promise;
  }

  /** Curls the top sheet up from its front edge by `k` (0 flat, 1 well curled). */
  private bendTop(k: number) {
    const geometry = this.paperTop.geometry;
    const position = geometry.attributes.position as THREE.BufferAttribute;
    const flat = this.topFlat;
    const bent = k > 0;
    if (!bent && geometry.userData.bent === false) return;
    for (let i = 0; i < position.count; i++) {
      const y = flat[i * 3 + 1]!;
      // 0 at the back edge, 1 at the front (local -y faces the viewer).
      const f = 0.5 - y / TOP_D;
      const curl = k * f * f;
      position.setXYZ(i, flat[i * 3]!, y + curl * 0.16, curl * 0.42);
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    geometry.userData.bent = bent;
  }

  /** Lays the twine from the tag's hole to the knot, if either has moved since last time. */
  private placeString() {
    if (!this.tagString.visible) return;
    const tag = this.tagMesh;
    const bow = this.bow;
    const key = `${tag.position.x.toFixed(4)},${tag.position.z.toFixed(4)},${bow.position.x.toFixed(4)},${bow.position.y.toFixed(4)},${bow.position.z.toFixed(4)},${bow.scale.x.toFixed(3)}`;
    if (key === this.stringKey) return;
    this.stringKey = key;
    tag.updateMatrixWorld();
    bow.updateMatrixWorld();
    const hole = tag.localToWorld(new THREE.Vector3(-0.184, 0, 0));
    hole.y = H + 0.02;
    const knot = bow.localToWorld(new THREE.Vector3(0, 0.03, 0.03));
    // From the hole it lies along the paper, then rises to the knot.
    const mid = hole.clone().lerp(knot, 0.45);
    mid.y = H + 0.012;
    mid.x -= 0.04;
    const near = hole.clone().lerp(knot, 0.82);
    near.y = H + 0.018;
    const path = new THREE.CatmullRomCurve3([hole, mid, near, knot]).getPoints(24);
    // Across the twine: level, square to its run from hole to knot.
    const run = knot.clone().sub(hole).setY(0).normalize();
    const across = new THREE.Vector3(-run.z, 0, run.x);
    const old = this.tagString.geometry;
    this.tagString.geometry = ribbonGeometry(path, across, () => 0.0065, 0.0025);
    old.dispose();
  }

  private applyPose(pose: Pose) {
    this.pose = pose;

    const ribbon = ribbonAt(pose.ribbon, H);
    const bowHome = this.bow.userData.home as THREE.Vector3;
    this.bow.scale.set(...ribbon.bowScale);
    this.bow.position.set(bowHome.x, bowHome.y + ribbon.bowLift, bowHome.z);
    for (const part of this.ribbonParts) {
      part.mesh.scale.x = part.axis === "x" ? ribbon.strips : 1;
      part.mesh.scale.y = part.axis === "y" ? ribbon.strips : 1;
    }
    this.ribbon.visible = ribbon.visible;
    const tagHome = this.tagMesh.userData.home as THREE.Vector3;
    const [tagX, tagY, tagZ] = ribbon.tag;
    if (this.narrow) {
      // On a tall, narrow screen the side of the box is the edge of the
      // picture: the tag slides off the front edge instead (forward first,
      // so it clears the box before it drops) and lies in front of it.
      const along = Math.min(1, Math.abs(tagZ) / 0.2 / 0.22);
      this.tagMesh.position.set(tagHome.x + tagX * 0.3, tagHome.y + tagY, tagHome.z + 0.34 * along);
    } else {
      this.tagMesh.position.set(tagHome.x + tagX, tagHome.y + tagY, tagHome.z + tagZ);
    }
    this.tagMesh.rotation.z = -0.16 + ribbon.tagSpin;

    const paper = paperAt(pose.paper);
    if (pose.paper > 0 && this.stroke) this.endStroke();
    const top = this.paperTop;
    top.position.set(0, H + 0.003 + paper.topLift, paper.topBack);
    top.rotation.x = -Math.PI / 2 + paper.topTilt;
    // The sheet peels up from the front and curls back as it goes, and only
    // thins away at the end of its flight, rather than fading as a flat card.
    const away = Math.min(1, paper.topLift / 0.55);
    this.bendTop(away);
    const opacity = 1 - THREE.MathUtils.smoothstep(away, 0.5, 1);
    const fading = opacity < 1;
    if (top.material.alphaToCoverage === fading) {
      // Coverage and blending do not mix (a fading sheet goes dark): plain alpha while it fades.
      top.material.alphaToCoverage = !fading;
      top.material.alphaTest = fading ? 0.5 : 0.04;
      top.material.needsUpdate = true;
    }
    top.material.transparent = fading;
    // A fading sheet must not hide the lamp's pool and the lights behind it.
    top.material.depthWrite = !fading;
    top.material.opacity = opacity;
    top.visible = paper.topVisible && opacity > 0.02;
    this.edgeShade.visible = pose.paper === 0;
    // Each side falls a touch differently: paper never lands square.
    this.sideHinges.forEach((hinge, i) => {
      const fall = paper.sides[i] ?? 0;
      hinge.rotation.x = fall * (1 - 0.035 * (i % 3));
      hinge.rotation.z = (fall / (Math.PI / 2)) * (i % 2 ? 0.025 : -0.02);
    });

    const lid = lidAt(pose.lid, H, D);
    this.lid.position.set(...lid.lid);
    this.lid.rotation.x = lid.lidTilt;
    this.tissue.forEach((hinge, i) => (hinge.rotation.z = (hinge.userData.side as number) * -2.7 * (lid.tissue[i] ?? 0)));
    // Warm light from inside, kept soft: a glow in the box, not a bulb.
    this.glow.intensity = 1.35 * lid.glow;
    this.glowSprite.material.opacity = 0.3 * lid.glow;
    this.tagString.visible = pose.ribbon === 0;

    const count = this.items.length;
    this.items.forEach((item, i) => {
      const home = item.userData.home as THREE.Vector3;
      const place = itemAt(pose.items, pose.handoff, i, count, [home.x, home.y, home.z], item.userData.yaw as number);
      item.position.set(...place.position);
      item.rotation.set(...place.rotation);
      item.scale.setScalar(place.scale);
      for (const material of item.material as THREE.Material[]) material.opacity = place.opacity;
      item.castShadow = place.opacity > 0.8;
      item.visible = place.visible;
    });
  }

  /* ---------- Frame loop ---------- */

  /** Starts the frame loop again if the page is showing and the canvas is on screen. */
  /** The gold swirl on the charcoal table (its id is "oak"); the plain dust elsewhere. */
  private applyLook() {
    const table = this.options.container.closest("[data-backdrop]")?.getAttribute("data-backdrop");
    const swirl = table === "oak";
    this.fx.visible = swirl;
    // The plain dust would only muddy it.
    this.dust.visible = !swirl;
    // Still, for reduced motion: a moment part-way through, not everything at its start.
    if (this.options.reducedMotion) this.fxMaterial.uniforms.uTime!.value = 37;
  }

  /** The room the satin and the foil reflect, drawn into a texture on the GPU. */
  private reflectRoom() {
    const old = this.scene.environment;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    old?.dispose();
  }

  /** Lost: three.js keeps the scene and waits (it asks the browser for the context back). */
  private readonly onContextLost = () => {
    if (this.disposed) return;
    this.contextLost = true;
    this.options.callbacks.onContextLost?.();
  };

  /**
   * Back: three.js uploads the meshes and textures again as they are drawn;
   * the reflected room lived only on the GPU, so it is drawn again here.
   */
  private readonly onContextRestored = () => {
    if (this.disposed) return;
    this.contextLost = false;
    this.reflectRoom();
    this.markPaperDirty();
    this.wake();
    this.options.callbacks.onContextRestored?.();
  };

  /** True while the browser has taken the drawing context away. */
  get lost(): boolean {
    return this.contextLost;
  }

  /**
   * Changes the paper, ribbon colour or tag of the parcel in place: the same
   * scene and drawing context, only new textures and colours. Choosing paper
   * after paper no longer starts a new drawing context each time.
   */
  setLook(look: Partial<SceneLook>) {
    if (this.disposed) return;
    if (look.top) {
      const old = this.paperTexture;
      const fresh = texture(look.top.map, true, true);
      this.disposables.push(fresh);
      this.paperTexture = fresh;
      const was = this.paperTop.material;
      const next = this.makePaperMaterial(look.top, fresh);
      next.alphaTest = 0.04;
      next.alphaToCoverage = true;
      this.paperTop.material = next;
      for (const material of this.edgeShadeMaterials) material.map = fresh;
      const oldWhole = this.wholeMap;
      this.wholeMap = look.top.whole ? texture(look.top.whole, true, true) : fresh;
      if (this.wholeMap !== fresh) this.disposables.push(this.wholeMap);
      const print = this.flapMaterials[1];
      if (print) {
        print.map = this.wholeMap;
        print.needsUpdate = true;
      }
      this.release(was, was.roughnessMap, old, oldWhole === old ? null : oldWhole);
      this.bitColors = sampleColors(look.top.whole ?? look.top.map);
    }
    if (look.sides) {
      const { front, back, right, left } = look.sides;
      [front, back, right, left].forEach((face, i) => {
        const outer = this.sideOuters[i];
        if (!outer) return;
        const was = outer.material;
        const map = texture(face.map, true, true);
        this.disposables.push(map);
        const next = this.makePaperMaterial(face, map);
        next.alphaMap = was.alphaMap;
        next.alphaTest = was.alphaTest;
        outer.material = next;
        this.release(was, was.map, was.roughnessMap);
      });
    }
    if (look.ribbonColor) {
      const colour = new THREE.Color(look.ribbonColor);
      for (const satin of this.satins) {
        satin.color.copy(colour).multiplyScalar(0.9);
        satin.sheenColor.copy(colour).lerp(new THREE.Color(0xffffff), 0.35);
      }
    }
    if (look.tag && (look.tag.to !== this.tagText.to || look.tag.from !== this.tagText.from)) {
      this.tagText = { ...look.tag };
      this.paintTag();
    }
    // The new top takes the state the old one had (fading, coverage).
    this.applyPose(this.pose);
    this.markPaperDirty();
  }

  /** Disposes textures and materials taken out of use, and stops tracking them. */
  private release(...items: Array<{ dispose(): void } | null | undefined>) {
    for (const item of items) {
      if (!item) continue;
      item.dispose();
      const at = this.disposables.indexOf(item);
      if (at >= 0) this.disposables.splice(at, 1);
    }
  }

  private readonly wake = () => {
    if (this.disposed || this.frame || document.hidden || !this.onScreen) return;
    this.lastFrame = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  };

  private tween(duration: number, ease: (t: number) => number, step: (k: number) => void, delay = 0): Promise<void> {
    if (duration <= 0) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.tweens.push({ start: this.clock + delay, duration, ease, step, resolve });
    });
  }

  /**
   * A small bit of paper flicked up where the paper is tearing, at (x, z) on
   * the top, thrown roughly along (dx, dz).
   */
  private spawnBit(x: number, z: number, dx: number, dz: number, lift = 1) {
    if (this.options.reducedMotion) return;
    const i = this.nextBit;
    this.nextBit = (this.nextBit + 1) % BITS;
    const s = this.bitState;
    const o = i * 10;
    const side = Math.random() < 0.5 ? 1 : -1;
    s[o] = x;
    s[o + 1] = H + 0.01;
    s[o + 2] = z;
    s[o + 3] = dx * (0.25 + Math.random() * 0.35) - dz * side * (0.2 + Math.random() * 0.25);
    s[o + 4] = (0.45 + Math.random() * 0.55) * lift;
    s[o + 5] = dz * (0.25 + Math.random() * 0.35) + dx * side * (0.2 + Math.random() * 0.25);
    s[o + 6] = (Math.random() - 0.5) * 16;
    s[o + 7] = (Math.random() - 0.5) * 8;
    s[o + 8] = (Math.random() - 0.5) * 16;
    if (s[o + 9]! < 0) this.bitsLive++;
    s[o + 9] = 0;
    const colors = this.bitColors;
    const color = colors[Math.floor(Math.random() * colors.length)] ?? new THREE.Color(CORE);
    const attribute = this.bits.geometry.attributes.color as THREE.BufferAttribute;
    for (let v = 0; v <= FLAKE; v++) attribute.setXYZ(i * (FLAKE + 1) + v, color.r, color.g, color.b);
    attribute.needsUpdate = true;
    this.bits.visible = true;
  }

  /** Writes one bit's corners into the shared mesh, placed by `m` (a zero scale hides it). */
  private placeBit(i: number, m: THREE.Matrix4) {
    const position = this.bits.geometry.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let c = 0; c <= FLAKE; c++) {
      v.set(this.flakeShape[c * 3]!, this.flakeShape[c * 3 + 1]!, this.flakeShape[c * 3 + 2]!).applyMatrix4(m);
      position.setXYZ(i * (FLAKE + 1) + c, v.x, v.y, v.z);
    }
  }

  /** Bits flutter down (air slows them), settle on the box or the felt, and shrink away. */
  private stepBits(dt: number) {
    if (!this.bitsLive) return;
    const s = this.bitState;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const k = new THREE.Vector3();
    const LIFE = 1.5;
    for (let i = 0; i < BITS; i++) {
      const o = i * 10;
      let age = s[o + 9]!;
      if (age < 0) continue;
      age += dt;
      if (age >= LIFE) {
        s[o + 9] = -1;
        this.bitsLive--;
        this.placeBit(i, m.makeScale(0, 0, 0));
        continue;
      }
      s[o + 9] = age;
      const drag = Math.max(0, 1 - 2.6 * dt);
      s[o + 3]! *= drag;
      s[o + 5]! *= drag;
      s[o + 4] = (s[o + 4]! - 3.2 * dt) * Math.max(0, 1 - 1.4 * dt);
      s[o]! += s[o + 3]! * dt;
      s[o + 1]! += s[o + 4]! * dt;
      s[o + 2]! += s[o + 5]! * dt;
      // Resting on whatever is below: the box top while it is wrapped, else the felt.
      const over = Math.abs(s[o]!) < W / 2 && Math.abs(s[o + 2]!) < D / 2 && this.pose.paper === 0;
      const floor = over ? H + 0.006 : 0.004;
      let landed = false;
      if (s[o + 1]! <= floor) {
        s[o + 1] = floor;
        s[o + 3] = s[o + 4] = s[o + 5] = 0;
        landed = true;
      }
      // Tumbling in the air; lying flat once down.
      if (landed) e.set(0, s[o + 7]!, 0);
      else e.set(s[o + 6]! * age, s[o + 7]! * age, s[o + 8]! * age);
      q.setFromEuler(e);
      const size = 0.017 + ((i * 37) % 11) * 0.0017;
      const shrink = Math.min(1, (LIFE - age) / 0.35);
      p.set(s[o]!, s[o + 1]!, s[o + 2]!);
      k.setScalar(size * shrink);
      this.placeBit(i, m.compose(p, q, k));
    }
    const geometry = this.bits.geometry;
    (geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    geometry.computeVertexNormals();
    if (!this.bitsLive) this.bits.visible = false;
  }

  /** A puff of gold sparks from the mouth of the box. */
  private burst() {
    const positions = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < SPARKS; i++) {
      positions.setXYZ(i, (Math.random() - 0.5) * W * 0.8, H - 0.05, (Math.random() - 0.5) * D * 0.8);
      const angle = Math.random() * Math.PI * 2;
      const out = Math.random() * 0.5;
      this.sparkVelocity[i * 3] = Math.cos(angle) * out;
      this.sparkVelocity[i * 3 + 1] = 0.7 + Math.random() * 1.3;
      this.sparkVelocity[i * 3 + 2] = Math.sin(angle) * out;
    }
    positions.needsUpdate = true;
    this.sparkAge = 0;
    this.sparks.visible = true;
  }

  private readonly tick = (now: number) => {
    this.frame = 0;
    if (this.disposed || document.hidden || !this.onScreen) return;
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.clock += dt;

    if (this.tweens.length) {
      const live: Tween[] = [];
      for (const tween of this.tweens) {
        const t = (this.clock - tween.start) / tween.duration;
        if (t < 0) live.push(tween);
        else if (t >= 1) {
          tween.step(1);
          tween.resolve();
        } else {
          tween.step(tween.ease(t));
          live.push(tween);
        }
      }
      // Follow-on tweens are queued from promise callbacks, after this loop.
      this.tweens = live;
    }

    if (this.scraps.length) {
      this.scraps = this.scraps.filter((scrap) => {
        // A torn strip is light: it is thrown, the air catches it, it flutters
        // down and lies on the felt for a moment before it goes.
        scrap.age += dt;
        const air = Math.max(0, 1 - 1.8 * dt);
        scrap.velocity.x *= air;
        scrap.velocity.z *= air;
        scrap.velocity.y = (scrap.velocity.y - 3.4 * dt) * Math.max(0, 1 - 0.9 * dt);
        scrap.spin.multiplyScalar(Math.max(0, 1 - 1.2 * dt));
        scrap.mesh.position.addScaledVector(scrap.velocity, dt);
        if (scrap.mesh.position.y < 0.03) {
          scrap.mesh.position.y = 0.03;
          scrap.velocity.set(0, 0, 0);
          scrap.spin.multiplyScalar(0.5);
        }
        scrap.mesh.rotation.x += scrap.spin.x * dt;
        scrap.mesh.rotation.y += scrap.spin.y * dt;
        scrap.mesh.rotation.z += scrap.spin.z * dt;
        const opacity = Math.max(0, 1 - Math.max(0, scrap.age - 1.0) / 0.45);
        for (const material of scrap.materials) material.opacity = opacity;
        if (scrap.age < 1.45) return true;
        this.scene.remove(scrap.mesh);
        scrap.mesh.traverse((object) => {
          if (object instanceof THREE.Mesh) object.geometry.dispose();
        });
        for (const material of scrap.materials) material.dispose();
        return false;
      });
    }

    if (this.sparkAge >= 0) {
      this.sparkAge += dt;
      const positions = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < SPARKS; i++) {
        const vy = (this.sparkVelocity[i * 3 + 1] ?? 0) - 0.9 * dt;
        this.sparkVelocity[i * 3 + 1] = vy;
        positions.setXYZ(
          i,
          positions.getX(i) + (this.sparkVelocity[i * 3] ?? 0) * dt,
          positions.getY(i) + vy * dt,
          positions.getZ(i) + (this.sparkVelocity[i * 3 + 2] ?? 0) * dt,
        );
      }
      positions.needsUpdate = true;
      const material = this.sparks.material as THREE.PointsMaterial;
      material.opacity = Math.min(1, this.sparkAge * 6) * Math.max(0, 1 - this.sparkAge / 1.5);
      if (this.sparkAge > 1.5) {
        this.sparkAge = -1;
        this.sparks.visible = false;
      }
    }

    this.stepBits(dt);
    this.placeString();

    if (this.paperDirtyFrames > 0) {
      this.paperTexture.needsUpdate = true;
      this.paperDirtyFrames--;
    }

    // The air and the lights behind are never quite still.
    const moving = !this.options.reducedMotion;
    for (const light of this.lights) {
      const twinkle = moving ? 0.82 + 0.18 * Math.sin(this.clock * light.rate + light.phase) : 1;
      light.sprite.material.opacity = light.base * twinkle;
    }
    if (this.fx.visible && moving) this.fxMaterial.uniforms.uTime!.value += dt;
    if (moving) {
      this.dust.rotation.y += dt * 0.025;
      this.dust.position.y = Math.sin(this.clock * 0.23) * 0.03;
    }

    // A slow drift of the viewpoint makes the depth readable and the foil
    // glint. It is held still while a finger is down, so the paper never
    // moves under the touch.
    const still = !moving || this.stroke !== null || this.pull !== null;
    this.swayAmount += ((still ? 0 : 1) - this.swayAmount) * Math.min(1, dt * 6);
    this.placeCamera(Math.sin(this.clock * 0.42) * 0.085 * this.swayAmount);

    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };

  /**
   * How finely the picture is drawn. A full-size picture is drawn at the
   * screen's own density (at most 2, or 1.75 on a modest GPU), as before. A
   * small one (the front page on a narrow window or a phone, the preview) is
   * drawn finer, up to twice the screen's density (at most 3, or 2 on a modest
   * GPU), and the browser scales it down: the parcel, its print and the words
   * on the tag stay crisp instead of going soft. It never draws more pixels
   * than PIXEL_BUDGET, which is less than the full-size picture costs on that
   * kind of device already.
   */
  private pixelRatioFor(w: number, h: number): number {
    const screen = window.devicePixelRatio || 1;
    const lowPower = this.options.lowPower;
    const base = Math.min(screen, lowPower ? 1.75 : 2);
    if (w <= 0 || h <= 0) return base;
    const afford = Math.sqrt((lowPower ? PIXEL_BUDGET.lowPower : PIXEL_BUDGET.full) / (w * h));
    const finer = Math.min(afford, screen * 2, lowPower ? 2 : 3);
    // In eighths, so a slightly different size does not reallocate the canvas.
    return Math.max(base, Math.floor(finer * 8) / 8);
  }

  private fit() {
    const { clientWidth: w, clientHeight: h } = this.options.container;
    if (w === 0 || h === 0) return;
    const ratio = this.pixelRatioFor(w, h);
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.fxMaterial.uniforms.uScale!.value = this.renderer.domElement.height / 2;
    this.camera.aspect = w / h;
    const narrow = w / h < 0.9;
    if (narrow !== this.narrow) {
      this.narrow = narrow;
      this.applyPose(this.pose);
    }
    const [x, y] = this.frameShift;
    if (x || y) this.camera.setViewOffset(w, h, -x * w, y * h, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.placeCamera(0);
  }

  private placeCamera(yaw: number) {
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const distance = this.focusRadius / Math.sin(Math.min(vfov, hfov) / 2);
    const flat = Math.cos(this.elevation) * distance;
    this.camera.position.set(
      this.target.x + Math.sin(yaw) * flat,
      this.target.y + Math.sin(this.elevation) * distance,
      this.target.z + Math.cos(yaw) * flat,
    );
    this.camera.lookAt(this.target);
  }

  /* ---------- Pointer: pulling the bow, tearing the paper ---------- */

  private ray(event: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster;
  }

  /** Where the pointer meets the top of the parcel, in paper space; null if it misses. */
  private paperPoint(event: PointerEvent): [number, number] | null {
    const hit = this.ray(event).intersectObject(this.paperTop, false)[0];
    if (!hit?.uv) return null;
    return [hit.uv.x, 1 - hit.uv.y];
  }

  /** Keeps the drag alive outside the canvas. Capture can be refused; the drag still works without it. */
  private capture(pointerId: number) {
    try {
      this.renderer.domElement.setPointerCapture(pointerId);
    } catch {
      // Not an active pointer (or already released).
    }
  }

  private readonly onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const canvas = this.renderer.domElement;
    if (this.mode === "bow" && !this.pull) {
      // Generous target: the bow, or anywhere on top of the parcel.
      const onBow = this.ray(event).intersectObject(this.bow, true).length > 0;
      if (!onBow && !this.paperPoint(event)) return;
      this.pull = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 };
      this.capture(event.pointerId);
      canvas.style.cursor = "grabbing";
    } else if (this.mode === "paper" && !this.stroke) {
      const point = this.paperPoint(event);
      this.capture(event.pointerId);
      // A swipe that starts beside the parcel tears from the edge it crosses
      // onto (on a phone the parcel is small and swipes are long).
      if (!point) {
        this.reaching = event.pointerId;
        return;
      }
      this.beginStroke(event.pointerId, point);
    }
  };

  private beginStroke(pointerId: number, point: [number, number]) {
    this.reaching = null;
    this.renderer.domElement.style.cursor = "grabbing";
    const id = this.nextStrokeId++;
    this.stroke = { id, pointerId, pts: [point[0], point[1]], lens: [0], fed: 0, lastTime: performance.now() };
    this.options.callbacks.onTearFront(id, [point[0], point[1]]);
  }

  private readonly onPointerMove = (event: PointerEvent) => {
    if (this.pull && event.pointerId === this.pull.pointerId) {
      const dx = event.clientX - this.pull.x;
      const dy = event.clientY - this.pull.y;
      this.pull.moved = Math.hypot(dx, dy);
      // The bow gives a little, like a knot being worked loose.
      const home = this.bow.userData.home as THREE.Vector3;
      const give = Math.min(1, this.pull.moved / 90);
      this.bow.position.set(home.x + (dx / 90) * 0.07 * give, home.y + 0.03 * give, home.z + (dy / 90) * 0.07 * give);
      this.bow.scale.set(1 - 0.3 * give, 1 - 0.18 * give, 1);
      return;
    }
    if (this.reaching === event.pointerId && !this.stroke) {
      if (this.mode !== "paper") {
        this.reaching = null;
        return;
      }
      const point = this.paperPoint(event);
      if (!point) return;
      this.beginStroke(event.pointerId, point);
      return;
    }
    const stroke = this.stroke;
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    const events = event.getCoalescedEvents?.() ?? [];
    let advanced = false;
    for (const e of events.length ? events : [event]) {
      const point = this.paperPoint(e);
      if (!point) {
        // Dragged off the edge of the parcel: the tear runs out to the edge
        // where the finger left, and the strip rips free.
        const edge = this.edgePoint(e);
        if (edge) this.appendPoint(stroke, edge);
        this.ripStroke();
        return;
      }
      if (this.appendPoint(stroke, point)) advanced = true;
    }
    if (!advanced) return;

    const total = stroke.lens[stroke.lens.length - 1] ?? 0;
    const front = total * FRONT_RATIO;
    const fresh: number[] = [];
    while (stroke.fed + FEED_STEP <= front) {
      stroke.fed += FEED_STEP;
      const p = this.pointAt(stroke, stroke.fed);
      fresh.push(p[0], p[1]);
    }
    if (fresh.length) {
      this.options.callbacks.onTearFront(stroke.id, fresh);
      // That may have been the tear that opens it: the stroke is over, and
      // its strip must not be shaped and shown again over the opening box.
      if (this.stroke !== stroke) return;
      // Now and then the tear flicks a little bit of paper up from its edge.
      this.untilBit -= (fresh.length / 2) * FEED_STEP;
      if (this.untilBit <= 0) {
        this.untilBit = 0.035 + Math.random() * 0.045;
        const n = fresh.length;
        const u = fresh[n - 2] ?? 0.5;
        const v = fresh[n - 1] ?? 0.5;
        const back = this.pointAt(stroke, Math.max(0, stroke.fed - 0.05));
        const dx = (u - back[0]) * W;
        const dz = (v - back[1]) * D;
        const len = Math.hypot(dx, dz) || 1;
        this.spawnBit((u - 0.5) * TOP_W, (v - 0.5) * TOP_D, dx / len, dz / len);
      }
    }

    const now = performance.now();
    const seconds = Math.max(0.001, (now - stroke.lastTime) / 1000);
    const lastStep = (stroke.lens[stroke.lens.length - 1] ?? 0) - (stroke.lens[stroke.lens.length - 2] ?? 0);
    stroke.lastTime = now;
    this.options.callbacks.onTearSpeed(lastStep / seconds);

    this.shapeFlap(stroke, front, total);
  };

  private readonly onPointerUp = (event: PointerEvent) => {
    const canvas = this.renderer.domElement;
    if (this.reaching === event.pointerId) this.reaching = null;
    if (this.pull && event.pointerId === this.pull.pointerId) {
      const moved = this.pull.moved;
      this.pull = null;
      canvas.style.cursor = "grab";
      // A tap counts as a pull; a long drag does too. A small, undecided drag springs back.
      if (moved < 8 || moved > 34) {
        this.options.callbacks.onBowPull();
      } else {
        const from = this.bow.position.clone();
        const scale = this.bow.scale.clone();
        const home = this.bow.userData.home as THREE.Vector3;
        void this.tween(0.3, easeOutBack, (k) => {
          this.bow.position.lerpVectors(from, home, k);
          this.bow.scale.set(scale.x + (1 - scale.x) * k, scale.y + (1 - scale.y) * k, 1);
        });
      }
      return;
    }
    if (this.stroke && event.pointerId === this.stroke.pointerId) {
      canvas.style.cursor = "grab";
      this.ripStroke();
    }
  };

  /** Adds a point to the stroke's path unless it is too close to the last; true if added. */
  private appendPoint(stroke: Stroke, point: [number, number]): boolean {
    const n = stroke.pts.length;
    const du = point[0] - (stroke.pts[n - 2] ?? 0);
    const dv = (point[1] - (stroke.pts[n - 1] ?? 0)) * (D / W);
    const step = Math.hypot(du, dv);
    if (step < MIN_MOVE) return false;
    stroke.pts.push(point[0], point[1]);
    stroke.lens.push((stroke.lens[stroke.lens.length - 1] ?? 0) + step);
    return true;
  }

  /**
   * Where a pointer that has left the parcel crosses the plane of its top,
   * pulled back onto the paper's edge: the last point a drag off the side tore to.
   */
  private edgePoint(event: PointerEvent): [number, number] | null {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(H + 0.003));
    const hit = this.ray(event).ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return null;
    const u = Math.min(1, Math.max(0, hit.x / TOP_W + 0.5));
    const v = Math.min(1, Math.max(0, hit.z / TOP_D + 0.5));
    return [u, v];
  }

  /**
   * The finger lets go (or leaves the paper): the strip it was pulling rips
   * all the way to where the finger was, then comes away. Every stroke tears
   * its whole length, so a phone, where a drag soon reaches the parcel's
   * edge, needs no more strokes than a big screen.
   */
  private ripStroke() {
    const stroke = this.stroke;
    if (!stroke) return;
    const total = stroke.lens[stroke.lens.length - 1] ?? 0;
    const rest: number[] = [];
    while (stroke.fed + FEED_STEP <= total) {
      stroke.fed += FEED_STEP;
      const p = this.pointAt(stroke, stroke.fed);
      rest.push(p[0], p[1]);
    }
    if (rest.length && this.pose.paper === 0) this.options.callbacks.onTearFront(stroke.id, rest);
    this.endStroke();
  }

  private pointAt(stroke: Stroke, arc: number): [number, number] {
    const { pts, lens } = stroke;
    let i = 1;
    while (i < lens.length - 1 && (lens[i] ?? 0) < arc) i++;
    const a = lens[i - 1] ?? 0;
    const b = lens[i] ?? a;
    const k = b > a ? Math.min(1, Math.max(0, (arc - a) / (b - a))) : 0;
    const x0 = pts[(i - 1) * 2] ?? 0;
    const y0 = pts[(i - 1) * 2 + 1] ?? 0;
    const x1 = pts[i * 2] ?? x0;
    const y1 = pts[i * 2 + 1] ?? y0;
    return [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k];
  }

  /**
   * The lifted strip. Pulling a strip of paper folds it back on itself: the
   * tear front lags behind the hand, and the paper between front and hand
   * arcs up showing its white reverse. The strip is laid along the second
   * half of the dragged path and given that arc.
   */
  private shapeFlap(stroke: Stroke, front: number, total: number) {
    const length = total - front;
    if (length < 0.03) {
      this.flap.visible = false;
      return;
    }
    const half = this.options.stripHalfWidth * TOP_W;
    const height = Math.min(0.15, Math.max(0.03, length * 0.45));
    const positions = this.flapPositions;
    const uvs = this.flapUvs;
    for (let row = 0; row < FLAP_ROWS; row++) {
      const s = row / (FLAP_ROWS - 1);
      const arc = front + length * s;
      const here = this.pointAt(stroke, arc);
      const ahead = this.pointAt(stroke, front + length * Math.min(1, s + 0.04));
      const behind = this.pointAt(stroke, front + length * Math.max(0, s - 0.04));
      let tx = (ahead[0] - behind[0]) * TOP_W;
      let tz = (ahead[1] - behind[1]) * TOP_D;
      const norm = Math.hypot(tx, tz) || 1;
      tx /= norm;
      tz /= norm;
      const x = (here[0] - 0.5) * TOP_W;
      const z = (here[1] - 0.5) * TOP_D;
      const y = H + 0.006 + height * Math.sin(Math.PI * Math.pow(s, 0.55)) * (1 - 0.3 * s) + 0.03 * s;
      // Ragged where it tore: the width wanders with position along the path,
      // so the edge stays put as the strip grows instead of shimmering.
      const cell = Math.floor(arc / 0.016);
      const ragged = 1 + 0.16 * Math.sin(cell * 12.9898 + stroke.id * 4.1) * Math.cos(cell * 4.37);
      const w = half * ragged * (0.82 + 0.3 * Math.sin(Math.PI * Math.min(1, s * 1.15))) * (1 - 0.22 * s * s);
      const o = row * 6;
      positions[o] = x - tz * w;
      positions[o + 1] = y;
      positions[o + 2] = z + tx * w;
      positions[o + 3] = x + tz * w;
      positions[o + 4] = y;
      positions[o + 5] = z - tx * w;
      // Print taken from the paper the strip came off.
      const source = this.pointAt(stroke, front * (1 - s));
      const q = row * 4;
      uvs[q] = source[0] - (tz * w) / TOP_W;
      uvs[q + 1] = 1 - (source[1] + (tx * w) / TOP_D);
      uvs[q + 2] = source[0] + (tz * w) / TOP_W;
      uvs[q + 3] = 1 - (source[1] - (tx * w) / TOP_D);
    }
    (this.flapGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.flapGeometry.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
    this.flapGeometry.computeVertexNormals();
    this.flap.visible = true;
  }

  /** The finger lets go: the lifted strip rips off and tumbles away. */
  private endStroke() {
    const stroke = this.stroke;
    if (!stroke) return;
    this.stroke = null;
    this.options.callbacks.onTearEnd(stroke.id);
    if (!this.flap.visible) return;
    this.flap.visible = false;
    if (this.options.reducedMotion) return;

    const geometry = this.flapGeometry.clone();
    geometry.computeBoundingBox();
    const centre = new THREE.Vector3();
    geometry.boundingBox?.getCenter(centre);
    geometry.translate(-centre.x, -centre.y, -centre.z);
    const group = new THREE.Group();
    const materials = this.flapMaterials.map((source) => {
      const material = source.clone();
      material.transparent = true;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      group.add(mesh);
      return material;
    });
    group.position.copy(centre);
    this.scene.add(group);

    const n = stroke.pts.length;
    const dir = new THREE.Vector3(
      ((stroke.pts[n - 2] ?? 0) - (stroke.pts[Math.max(0, n - 6)] ?? 0)) * W,
      0,
      ((stroke.pts[n - 1] ?? 0) - (stroke.pts[Math.max(1, n - 5)] ?? 0)) * D,
    );
    if (dir.lengthSq() < 1e-6) dir.set(0.3, 0, 0.3);
    dir.normalize();
    this.scraps.push({
      mesh: group,
      materials,
      velocity: new THREE.Vector3(dir.x * 1.2, 1.15, dir.z * 1.2),
      spin: new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6),
      age: 0,
    });
  }
}
