import type {
  FingerName,
  FingerState,
  GestureId,
  HandBoundingBox,
  HandTrackData,
  NormalizedLandmark,
  Point2D,
} from './types';

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // Palm
  [0, 1],
  [0, 5],
  [0, 17],
  [5, 9],
  [9, 13],
  [13, 17],
  // Thumb
  [1, 2],
  [2, 3],
  [3, 4],
  // Index
  [5, 6],
  [6, 7],
  [7, 8],
  // Middle
  [9, 10],
  [10, 11],
  [11, 12],
  // Ring
  [13, 14],
  [14, 15],
  [15, 16],
  // Pinky
  [17, 18],
  [18, 19],
  [19, 20],
];

export const FINGERTIP_INDICES = [4, 8, 12, 16, 20] as const;

export const GESTURE_LABELS: Record<GestureId, string> = {
  open_palm: 'Open Palm',
  pinch: 'Pinch',
  fist: 'Fist',
  point: 'Point',
  peace: 'Peace',
  thumbs_up: 'Thumbs Up',
  spread: 'Spread',
  unknown: 'Neutral',
};

export function dist2D(a: Point2D, b: Point2D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Angle at vertex B formed by segments BA and BC in degrees [0..180].
 */
export function jointAngleDeg(a: Point2D, b: Point2D, c: Point2D): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const magA = Math.hypot(bax, bay);
  const magC = Math.hypot(bcx, bcy);
  if (magA < 1e-6 || magC < 1e-6) return 180;
  const cosTheta = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / (magA * magC)));
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

function computeFingerState(
  landmarks: NormalizedLandmark[],
  mcpIdx: number,
  pipIdx: number,
  dipIdx: number,
  tipIdx: number,
  palmSize: number
): FingerState {
  const wrist = landmarks[0];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const dip = landmarks[dipIdx];
  const tip = landmarks[tipIdx];

  const pipAngle = jointAngleDeg(mcp, pip, dip);
  const dipAngle = jointAngleDeg(pip, dip, tip);
  const avgAngle = (pipAngle + dipAngle) * 0.5;

  // Distance ratio from wrist to tip vs wrist to PIP
  const dWristTip = dist2D(wrist, tip);
  const dWristPip = dist2D(wrist, pip);
  const dMcpTip = dist2D(mcp, tip);

  // Straight finger: avgAngle near 175 deg, curled near 65 deg
  const angleCurl = clamp01((172 - avgAngle) / 105);
  const reachCurl = clamp01(1 - (dWristTip - dWristPip * 0.9) / Math.max(palmSize * 0.85, 0.05));
  const curl = clamp01(angleCurl * 0.65 + reachCurl * 0.35);

  const extended = dWristTip > dWristPip * 1.12 && dMcpTip > palmSize * 0.42 && avgAngle > 130;
  return { extended, curl };
}

function computeThumbState(landmarks: NormalizedLandmark[], palmSize: number): FingerState {
  const wrist = landmarks[0];
  const cmc = landmarks[1];
  const mcp = landmarks[2];
  const ip = landmarks[3];
  const tip = landmarks[4];
  const pinkyMcp = landmarks[17];
  const indexMcp = landmarks[5];

  const ipAngle = jointAngleDeg(mcp, ip, tip);
  const mcpAngle = jointAngleDeg(cmc, mcp, ip);
  const avgAngle = (ipAngle + mcpAngle) * 0.5;

  const dTipIndexMcp = dist2D(tip, indexMcp);
  const dTipPinkyMcp = dist2D(tip, pinkyMcp);
  const dWristTip = dist2D(wrist, tip);
  const dWristIp = dist2D(wrist, ip);

  const curl = clamp01((168 - avgAngle) / 75);
  const extended =
    avgAngle > 130 &&
    dWristTip > dWristIp * 1.03 &&
    (dTipIndexMcp > palmSize * 0.34 || dTipPinkyMcp > palmSize * 0.72);

  return { extended, curl };
}

export function classifyGesture(
  landmarks: NormalizedLandmark[],
  fingers: Record<FingerName, FingerState>,
  pinchRatio: number,
  spreadScore: number
): { gesture: GestureId; confidence: number } {
  const { thumb, index, middle, ring, pinky } = fingers;
  const extendedFingers = [index.extended, middle.extended, ring.extended, pinky.extended].filter(Boolean).length;

  // 1. Pinch: thumb tip and index tip close together while middle/ring/pinky are not forming a tight fist
  if (pinchRatio < 0.34 && (middle.extended || ring.extended || !middle.extended)) {
    // Distinguish pinch from a tight fist where thumb crosses over curled index
    const indexMcp = landmarks[5];
    const indexTip = landmarks[8];
    const palmSize = Math.max(dist2D(landmarks[0], landmarks[9]), 0.04);
    const tipToMcp = dist2D(indexTip, indexMcp) / palmSize;
    if (tipToMcp > 0.35 || extendedFingers >= 1) {
      const conf = clamp01(1 - pinchRatio / 0.4);
      return { gesture: 'pinch', confidence: Math.max(0.75, conf) };
    }
  }

  // 2. Thumbs Up: thumb extended upward (tip y significantly above MCP & knuckles), other 4 curled
  if (thumb.extended && !index.extended && !middle.extended && !ring.extended && !pinky.extended) {
    const thumbTip = landmarks[4];
    const thumbMcp = landmarks[2];
    const indexMcp = landmarks[5];
    if (thumbTip.y < thumbMcp.y - 0.025 && thumbTip.y < indexMcp.y + 0.015) {
      return { gesture: 'thumbs_up', confidence: 0.92 };
    }
  }

  // 3. Fist: all 4 main fingers curled and thumb curled or tucked
  if (!index.extended && !middle.extended && !ring.extended && !pinky.extended) {
    const avgCurl = (index.curl + middle.curl + ring.curl + pinky.curl) * 0.25;
    return { gesture: 'fist', confidence: clamp01(0.7 + avgCurl * 0.28) };
  }

  // 4. Point: only index extended
  if (index.extended && !middle.extended && !ring.extended && !pinky.extended) {
    return { gesture: 'point', confidence: 0.91 };
  }

  // 5. Peace / Victory: index + middle extended, ring + pinky curled
  if (index.extended && middle.extended && !ring.extended && !pinky.extended) {
    return { gesture: 'peace', confidence: 0.91 };
  }

  // 6. Spread vs Open Palm: all 4 main fingers extended (+ wide splay)
  if (index.extended && middle.extended && ring.extended && pinky.extended) {
    if (spreadScore > 0.58) {
      return { gesture: 'spread', confidence: 0.9 };
    }
    return { gesture: 'open_palm', confidence: 0.9 };
  }

  return { gesture: 'unknown', confidence: 0.6 };
}

export function analyzeHandLandmarks(
  landmarks: NormalizedLandmark[],
  handedness: 'Left' | 'Right' = 'Right',
  prevPalm?: Point2D | null,
  dtSeconds = 1 / 60,
  id = 0
): HandTrackData {
  const wrist = landmarks[0];
  const indexMcp = landmarks[5];
  const middleMcp = landmarks[9];
  const ringMcp = landmarks[13];
  const pinkyMcp = landmarks[17];

  const palmCenter: Point2D = {
    x: (wrist.x + indexMcp.x + middleMcp.x + ringMcp.x + pinkyMcp.x) / 5,
    y: (wrist.y + indexMcp.y + middleMcp.y + ringMcp.y + pinkyMcp.y) / 5,
  };

  const palmSize = Math.max(dist2D(wrist, middleMcp), 0.04);

  // Palm orientation angle in degrees (-180..180, 0 = pointing straight up)
  const dx = middleMcp.x - wrist.x;
  const dy = middleMcp.y - wrist.y;
  const palmAngleDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;

  const thumbTip = { x: landmarks[4].x, y: landmarks[4].y };
  const indexTip = { x: landmarks[8].x, y: landmarks[8].y };
  const pinchPoint: Point2D = {
    x: (thumbTip.x + indexTip.x) * 0.5,
    y: (thumbTip.y + indexTip.y) * 0.5,
  };
  const rawPinchDist = dist2D(thumbTip, indexTip);
  const pinchDistance = rawPinchDist / palmSize;

  const fingers: Record<FingerName, FingerState> = {
    thumb: computeThumbState(landmarks, palmSize),
    index: computeFingerState(landmarks, 5, 6, 7, 8, palmSize),
    middle: computeFingerState(landmarks, 9, 10, 11, 12, palmSize),
    ring: computeFingerState(landmarks, 13, 14, 15, 16, palmSize),
    pinky: computeFingerState(landmarks, 17, 18, 19, 20, palmSize),
  };

  const extendedCount = Object.values(fingers).filter((f) => f.extended).length;

  // Finger spread score based on adjacent fingertip spacing normalized by palmSize
  const fingertips: Point2D[] = FINGERTIP_INDICES.map((idx) => ({
    x: landmarks[idx].x,
    y: landmarks[idx].y,
  }));
  const adjacentSpan =
    dist2D(fingertips[0], fingertips[1]) +
    dist2D(fingertips[1], fingertips[2]) +
    dist2D(fingertips[2], fingertips[3]) +
    dist2D(fingertips[3], fingertips[4]);
  const spreadScore = clamp01((adjacentSpan / palmSize - 1.2) / 2.2);

  // Bounding box
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const lm of landmarks) {
    if (lm.x < minX) minX = lm.x;
    if (lm.y < minY) minY = lm.y;
    if (lm.x > maxX) maxX = lm.x;
    if (lm.y > maxY) maxY = lm.y;
  }
  const boundingBox: HandBoundingBox = {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };

  const dt = Math.max(dtSeconds, 1 / 120);
  const vx = prevPalm ? (palmCenter.x - prevPalm.x) / dt : 0;
  const vy = prevPalm ? (palmCenter.y - prevPalm.y) / dt : 0;
  const speed = Math.hypot(vx, vy);

  const { gesture, confidence } = classifyGesture(landmarks, fingers, pinchDistance, spreadScore);

  return {
    id,
    handedness,
    landmarks,
    palmCenter,
    palmSize,
    palmAngleDeg,
    pinchPoint,
    pinchDistance,
    isPinching: gesture === 'pinch' || pinchDistance < 0.34,
    indexTip,
    thumbTip,
    fingertips,
    fingers,
    extendedCount,
    spreadScore,
    velocity: { vx, vy, speed },
    boundingBox,
    gesture,
    gestureLabel: GESTURE_LABELS[gesture],
    confidence,
  };
}

export function smoothLandmarks(
  prev: NormalizedLandmark[] | null,
  next: NormalizedLandmark[],
  alpha = 0.55
): NormalizedLandmark[] {
  if (!prev || prev.length !== next.length) {
    return next.map((p) => ({ ...p }));
  }
  return next.map((p, i) => ({
    x: prev[i].x * (1 - alpha) + p.x * alpha,
    y: prev[i].y * (1 - alpha) + p.y * alpha,
    z: prev[i].z * (1 - alpha) + p.z * alpha,
  }));
}
