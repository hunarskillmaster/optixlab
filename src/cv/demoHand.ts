import type { DemoGestureMode, GestureId, NormalizedLandmark, Point2D } from './types';

interface FingerPose {
  splayDeg: number; // angle relative to palm up
  curl: number; // 0 = straight, 1 = curled
  length: number; // relative to palmSize
}

interface PosePreset {
  thumb: FingerPose;
  index: FingerPose;
  middle: FingerPose;
  ring: FingerPose;
  pinky: FingerPose;
  tiltDeg: number;
}

const POSE_PRESETS: Record<Exclude<GestureId, 'unknown'>, PosePreset> = {
  open_palm: {
    thumb: { splayDeg: -48, curl: 0.05, length: 0.85 },
    index: { splayDeg: -15, curl: 0.04, length: 1.05 },
    middle: { splayDeg: 0, curl: 0.03, length: 1.15 },
    ring: { splayDeg: 14, curl: 0.05, length: 1.05 },
    pinky: { splayDeg: 28, curl: 0.07, length: 0.86 },
    tiltDeg: -6,
  },
  spread: {
    thumb: { splayDeg: -68, curl: 0.02, length: 0.9 },
    index: { splayDeg: -28, curl: 0.02, length: 1.1 },
    middle: { splayDeg: -2, curl: 0.02, length: 1.18 },
    ring: { splayDeg: 24, curl: 0.02, length: 1.08 },
    pinky: { splayDeg: 48, curl: 0.03, length: 0.9 },
    tiltDeg: 0,
  },
  pinch: {
    thumb: { splayDeg: -20, curl: 0.25, length: 0.82 },
    index: { splayDeg: -10, curl: 0.36, length: 0.86 },
    middle: { splayDeg: 4, curl: 0.06, length: 1.14 },
    ring: { splayDeg: 17, curl: 0.08, length: 1.04 },
    pinky: { splayDeg: 30, curl: 0.1, length: 0.86 },
    tiltDeg: -10,
  },
  fist: {
    thumb: { splayDeg: -12, curl: 0.82, length: 0.72 },
    index: { splayDeg: -8, curl: 0.96, length: 0.95 },
    middle: { splayDeg: 0, curl: 0.98, length: 1.0 },
    ring: { splayDeg: 8, curl: 0.97, length: 0.95 },
    pinky: { splayDeg: 16, curl: 0.95, length: 0.82 },
    tiltDeg: 4,
  },
  point: {
    thumb: { splayDeg: -16, curl: 0.76, length: 0.76 },
    index: { splayDeg: -6, curl: 0.02, length: 1.12 },
    middle: { splayDeg: 3, curl: 0.95, length: 1.0 },
    ring: { splayDeg: 12, curl: 0.96, length: 0.95 },
    pinky: { splayDeg: 20, curl: 0.94, length: 0.82 },
    tiltDeg: 8,
  },
  peace: {
    thumb: { splayDeg: -18, curl: 0.74, length: 0.76 },
    index: { splayDeg: -18, curl: 0.03, length: 1.1 },
    middle: { splayDeg: 14, curl: 0.03, length: 1.15 },
    ring: { splayDeg: 16, curl: 0.95, length: 0.95 },
    pinky: { splayDeg: 24, curl: 0.94, length: 0.82 },
    tiltDeg: -5,
  },
  thumbs_up: {
    thumb: { splayDeg: -66, curl: 0.02, length: 0.98 },
    index: { splayDeg: -10, curl: 0.96, length: 0.95 },
    middle: { splayDeg: 0, curl: 0.97, length: 1.0 },
    ring: { splayDeg: 10, curl: 0.97, length: 0.95 },
    pinky: { splayDeg: 20, curl: 0.95, length: 0.82 },
    tiltDeg: 72,
  },
};

const AUTO_SEQUENCE: Exclude<GestureId, 'unknown'>[] = [
  'open_palm',
  'pinch',
  'spread',
  'peace',
  'point',
  'fist',
  'thumbs_up',
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpFinger(a: FingerPose, b: FingerPose, t: number): FingerPose {
  return {
    splayDeg: lerp(a.splayDeg, b.splayDeg, t),
    curl: lerp(a.curl, b.curl, t),
    length: lerp(a.length, b.length, t),
  };
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function getInterpolatedPose(mode: DemoGestureMode, timeSec: number): {
  pose: PosePreset;
  activeGesture: Exclude<GestureId, 'unknown'>;
} {
  if (mode !== 'auto') {
    return { pose: POSE_PRESETS[mode], activeGesture: mode };
  }
  const cycleDuration = 2.6;
  const total = AUTO_SEQUENCE.length * cycleDuration;
  const wrapped = ((timeSec % total) + total) % total;
  const idx = Math.floor(wrapped / cycleDuration);
  const nextIdx = (idx + 1) % AUTO_SEQUENCE.length;
  const localT = (wrapped - idx * cycleDuration) / cycleDuration;
  // Hold pose for 68%, morph smoothly over remaining 32%
  const blend = localT < 0.68 ? 0 : smoothstep((localT - 0.68) / 0.32);

  const a = POSE_PRESETS[AUTO_SEQUENCE[idx]];
  const b = POSE_PRESETS[AUTO_SEQUENCE[nextIdx]];
  return {
    activeGesture: blend < 0.5 ? AUTO_SEQUENCE[idx] : AUTO_SEQUENCE[nextIdx],
    pose: {
      thumb: lerpFinger(a.thumb, b.thumb, blend),
      index: lerpFinger(a.index, b.index, blend),
      middle: lerpFinger(a.middle, b.middle, blend),
      ring: lerpFinger(a.ring, b.ring, blend),
      pinky: lerpFinger(a.pinky, b.pinky, blend),
      tiltDeg: lerp(a.tiltDeg, b.tiltDeg, blend),
    },
  };
}

function rotatePoint(p: Point2D, rad: number, aspectScale = 1): Point2D {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: (p.x * cos - p.y * sin) / aspectScale,
    y: p.x * sin + p.y * cos,
  };
}

function buildFingerChain(
  mcp: NormalizedLandmark,
  baseAngleRad: number,
  curl: number,
  totalLength: number,
  tiltRad: number,
  aspectRatio: number
): [NormalizedLandmark, NormalizedLandmark, NormalizedLandmark] {
  const seg1 = totalLength * 0.42;
  const seg2 = totalLength * 0.32;
  const seg3 = totalLength * 0.26;

  // Curl pulls segments inward/downward toward palm
  const dir1 = baseAngleRad + curl * 0.35;
  const dir2 = dir1 + curl * 1.15;
  const dir3 = dir2 + curl * 0.95;

  // In normalized space (y down, up is -y), direction 0 points straight up (0, -1)
  const step = (origin: NormalizedLandmark, dir: number, len: number, zOffset: number): NormalizedLandmark => {
    const localVec = { x: Math.sin(dir) * len, y: -Math.cos(dir) * len };
    const rotated = rotatePoint(localVec, tiltRad, aspectRatio);
    return {
      x: origin.x + rotated.x,
      y: origin.y + rotated.y,
      z: origin.z + zOffset,
    };
  };

  // When curled strongly, project finger slightly forward in z and tuck toward palm
  const shrink = 1 - curl * 0.52;
  const pip = step(mcp, dir1, seg1 * shrink, -curl * 0.02);
  const dip = step(pip, dir2, seg2 * (1 - curl * 0.45), -curl * 0.03);
  const tip = step(dip, dir3, seg3 * (1 - curl * 0.4), -curl * 0.04);

  return [pip, dip, tip];
}

export function generateDemoHandLandmarks(
  timeSec: number,
  mode: DemoGestureMode,
  pointerTarget: Point2D | null,
  aspectRatio = 16 / 9
): { landmarks: NormalizedLandmark[]; targetGesture: Exclude<GestureId, 'unknown'> } {
  const { pose, activeGesture } = getInterpolatedPose(mode, timeSec);

  // Smooth orbital trajectory when pointer is not hovering/dragging
  const centerX = pointerTarget
    ? Math.max(0.18, Math.min(0.82, pointerTarget.x))
    : 0.5 + Math.sin(timeSec * 0.72) * 0.14;
  const centerY = pointerTarget
    ? Math.max(0.22, Math.min(0.78, pointerTarget.y))
    : 0.53 + Math.sin(timeSec * 1.44) * 0.07;

  const palmSize = 0.165;
  const tiltRad = ((pose.tiltDeg + Math.sin(timeSec * 1.1) * 4) * Math.PI) / 180;

  const toWorld = (lx: number, ly: number, z = 0): NormalizedLandmark => {
    const rot = rotatePoint({ x: lx * palmSize, y: ly * palmSize }, tiltRad, aspectRatio);
    return {
      x: centerX + rot.x,
      y: centerY + rot.y,
      z,
    };
  };

  // Wrist & MCP knuckles relative to palm center
  const lm0 = toWorld(0, 0.55, 0); // Wrist
  const lm1 = toWorld(-0.24, 0.36, -0.01); // Thumb CMC
  const lm2 = toWorld(-0.36, 0.14, -0.02); // Thumb MCP
  const lm5 = toWorld(-0.26, -0.35, 0); // Index MCP
  const lm9 = toWorld(-0.07, -0.42, 0); // Middle MCP
  const lm13 = toWorld(0.12, -0.37, 0); // Ring MCP
  const lm17 = toWorld(0.3, -0.26, 0); // Pinky MCP

  // Build fingers
  const [lm6, lm7, lm8] = buildFingerChain(
    lm5,
    (pose.index.splayDeg * Math.PI) / 180,
    pose.index.curl,
    palmSize * pose.index.length,
    tiltRad,
    aspectRatio
  );
  const [lm10, lm11, lm12] = buildFingerChain(
    lm9,
    (pose.middle.splayDeg * Math.PI) / 180,
    pose.middle.curl,
    palmSize * pose.middle.length,
    tiltRad,
    aspectRatio
  );
  const [lm14, lm15, lm16] = buildFingerChain(
    lm13,
    (pose.ring.splayDeg * Math.PI) / 180,
    pose.ring.curl,
    palmSize * pose.ring.length,
    tiltRad,
    aspectRatio
  );
  const [lm18, lm19, lm20] = buildFingerChain(
    lm17,
    (pose.pinky.splayDeg * Math.PI) / 180,
    pose.pinky.curl,
    palmSize * pose.pinky.length,
    tiltRad,
    aspectRatio
  );

  // Thumb IP & Tip
  const thumbAngle = (pose.thumb.splayDeg * Math.PI) / 180;
  const thumbLen = palmSize * pose.thumb.length * 0.65;
  const ipVec = rotatePoint(
    {
      x: Math.sin(thumbAngle) * thumbLen * 0.52,
      y: -Math.cos(thumbAngle) * thumbLen * 0.52,
    },
    tiltRad,
    aspectRatio
  );
  const lm3: NormalizedLandmark = {
    x: lm2.x + ipVec.x,
    y: lm2.y + ipVec.y,
    z: -0.025,
  };

  let lm4: NormalizedLandmark;
  if (activeGesture === 'pinch') {
    // Snap thumb tip tightly near index tip so pinch filter & threshold trigger cleanly
    const targetGapX = (lm8.x - lm3.x) * 0.86;
    const targetGapY = (lm8.y - lm3.y) * 0.86;
    lm4 = {
      x: lm3.x + targetGapX,
      y: lm3.y + targetGapY,
      z: -0.03,
    };
  } else {
    const tipAngle = thumbAngle + pose.thumb.curl * 0.95;
    const tipVec = rotatePoint(
      {
        x: Math.sin(tipAngle) * thumbLen * 0.54 * (1 - pose.thumb.curl * 0.35),
        y: -Math.cos(tipAngle) * thumbLen * 0.54 * (1 - pose.thumb.curl * 0.35),
      },
      tiltRad,
      aspectRatio
    );
    lm4 = {
      x: lm3.x + tipVec.x,
      y: lm3.y + tipVec.y,
      z: -0.03,
    };
  }

  return {
    targetGesture: activeGesture,
    landmarks: [
      lm0, lm1, lm2, lm3, lm4, lm5, lm6, lm7, lm8, lm9, lm10, lm11, lm12, lm13, lm14, lm15, lm16,
      lm17, lm18, lm19, lm20,
    ],
  };
}

/**
 * Renders an articulated anatomical studio hand model onto the source canvas
 * for Demo Rig mode so optical, edge, thermal, and spatial filters interact
 * visibly with a physical hand silhouette.
 */
export function drawStudioHandSilhouette(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark[],
  width: number,
  height: number
): void {
  if (landmarks.length < 21) return;
  const pts = landmarks.map((l) => ({ x: l.x * width, y: l.y * height }));
  const palmScale = Math.hypot(pts[9].x - pts[0].x, pts[9].y - pts[0].y);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Soft cast shadow under hand
  ctx.save();
  ctx.translate(10, 14);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  ctx.lineTo(pts[1].x, pts[1].y);
  ctx.lineTo(pts[5].x, pts[5].y);
  ctx.lineTo(pts[9].x, pts[9].y);
  ctx.lineTo(pts[13].x, pts[13].y);
  ctx.lineTo(pts[17].x, pts[17].y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Wrist forearm extension fading cleanly into transparency
  const wristDirX = pts[0].x - pts[9].x;
  const wristDirY = pts[0].y - pts[9].y;
  const forearmX = pts[0].x + wristDirX * 0.95;
  const forearmY = pts[0].y + wristDirY * 0.95;

  const skinGrad = ctx.createLinearGradient(pts[12].x, pts[12].y, forearmX, forearmY);
  skinGrad.addColorStop(0, '#e2b596');
  skinGrad.addColorStop(0.6, '#c78d6b');
  skinGrad.addColorStop(1, 'rgba(125, 82, 61, 0)');

  const forearmGrad = ctx.createLinearGradient(pts[0].x, pts[0].y, forearmX, forearmY);
  forearmGrad.addColorStop(0, 'rgba(176, 121, 90, 0.92)');
  forearmGrad.addColorStop(1, 'rgba(125, 82, 61, 0)');

  // Forearm fade
  ctx.strokeStyle = forearmGrad;
  ctx.lineWidth = Math.max(18, palmScale * 0.54);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  ctx.lineTo(forearmX, forearmY);
  ctx.stroke();

  // Palm polygon
  ctx.fillStyle = skinGrad;
  ctx.strokeStyle = 'rgba(255, 224, 198, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  ctx.lineTo(pts[1].x, pts[1].y);
  ctx.lineTo(pts[2].x, pts[2].y);
  ctx.lineTo(pts[5].x, pts[5].y);
  ctx.lineTo(pts[9].x, pts[9].y);
  ctx.lineTo(pts[13].x, pts[13].y);
  ctx.lineTo(pts[17].x, pts[17].y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Fingers with tapered phalanges
  const fingerChains: [number[], number][] = [
    [[1, 2, 3, 4], 0.21],
    [[5, 6, 7, 8], 0.175],
    [[9, 10, 11, 12], 0.18],
    [[13, 14, 15, 16], 0.168],
    [[17, 18, 19, 20], 0.145],
  ];

  for (const [chain, widthRatio] of fingerChains) {
    for (let i = 0; i < chain.length - 1; i++) {
      const a = pts[chain[i]];
      const b = pts[chain[i + 1]];
      const taper = 1 - i * 0.14;
      const w = Math.max(8, palmScale * widthRatio * taper);

      ctx.strokeStyle = '#4a2f22';
      ctx.lineWidth = w + 2.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      ctx.strokeStyle = skinGrad;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Subtle dorsal highlight
      ctx.strokeStyle = 'rgba(255, 232, 214, 0.25)';
      ctx.lineWidth = Math.max(2, w * 0.28);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  ctx.restore();
}
