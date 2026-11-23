import { HAND_CONNECTIONS, jointAngleDeg } from './gestures';
import type {
  AirStroke,
  FilterId,
  FilterParams,
  HandTrackData,
  Particle,
  Point2D,
  ShockwaveRing,
  TrailPoint,
} from './types';

const AIR_PALETTE = ['#22d3ee', '#f59e0b', '#f43f5e', '#34d399', '#e2e8f0'];
const ASCII_RAMP = ' .,:;i1tfLCG08@#';

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : n | 0;
}

function clamp(n: number, min: number, max: number): number {
  return n < min ? min : n > max ? max : n;
}

/**
 * 5-stop scientific ironbow thermography LUT (0..255 -> RGB)
 */
const THERMAL_LUT = (() => {
  const lut = new Uint8Array(256 * 3);
  const stops: [number, number, number, number][] = [
    [0, 12, 10, 46],
    [64, 92, 18, 128],
    [128, 204, 48, 42],
    [192, 248, 158, 24],
    [255, 255, 250, 215],
  ];
  for (let i = 0; i < 256; i++) {
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (i >= stops[k][0] && i <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const span = Math.max(1, s1[0] - s0[0]);
    const t = (i - s0[0]) / span;
    lut[i * 3] = Math.round(s0[1] + (s1[1] - s0[1]) * t);
    lut[i * 3 + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * t);
    lut[i * 3 + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * t);
  }
  return lut;
})();

export class FilterEngine {
  private workCanvas: HTMLCanvasElement;
  private workCtx: CanvasRenderingContext2D;
  private echoCanvas: HTMLCanvasElement;
  private echoCtx: CanvasRenderingContext2D;
  private blurCanvas: HTMLCanvasElement;
  private blurCtx: CanvasRenderingContext2D;
  private copyBuffer: Uint8ClampedArray = new Uint8ClampedArray(0);
  private grayBuffer: Float32Array = new Float32Array(0);

  private particles: Particle[] = [];
  private trails: TrailPoint[] = [];
  private airStrokes: AirStroke[] = [];
  private activeStroke: AirStroke | null = null;
  private paletteIdx = 0;
  private lastGesture: string = 'unknown';
  private shockwaves: ShockwaveRing[] = [];
  private lastShockwaveTime = 0;
  private matrixDrops: number[] = [];
  private constellationNodes: { x: number; y: number; vx: number; vy: number }[] = [];

  constructor() {
    this.workCanvas = document.createElement('canvas');
    this.workCanvas.width = 480;
    this.workCanvas.height = 270;
    this.workCtx = this.workCanvas.getContext('2d', { willReadFrequently: true })!;

    this.echoCanvas = document.createElement('canvas');
    this.echoCanvas.width = 480;
    this.echoCanvas.height = 270;
    this.echoCtx = this.echoCanvas.getContext('2d')!;

    this.blurCanvas = document.createElement('canvas');
    this.blurCanvas.width = 240;
    this.blurCanvas.height = 135;
    this.blurCtx = this.blurCanvas.getContext('2d')!;

    for (let i = 0; i < 48; i++) {
      this.constellationNodes.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.08,
        vy: (Math.random() - 0.5) * 0.08,
      });
    }
  }

  clearAirCanvas(): void {
    this.airStrokes = [];
    this.activeStroke = null;
  }

  getAirStrokeCount(): number {
    return this.airStrokes.length + (this.activeStroke ? 1 : 0);
  }

  getActiveAirColor(): string {
    return AIR_PALETTE[this.paletteIdx % AIR_PALETTE.length];
  }

  cycleAirColor(): void {
    this.paletteIdx = (this.paletteIdx + 1) % AIR_PALETTE.length;
  }

  renderFrame(opts: {
    sourceCanvas: HTMLCanvasElement;
    outCtx: CanvasRenderingContext2D;
    width: number;
    height: number;
    filterId: FilterId;
    params: FilterParams;
    hands: HandTrackData[];
    showSkeleton: boolean;
    timeSec: number;
    dtSec: number;
  }): void {
    const { sourceCanvas, outCtx, width, height, filterId, params, hands, showSkeleton, timeSec, dtSec } =
      opts;

    const primaryHand = hands[0] ?? null;
    const normIntensity = params.intensity / 100;
    const normRadius = params.radius / 100;
    const normSpeed = params.speed / 100;

    // Ensure working buffer matches aspect cleanly at fast CV resolution
    const workW = 360;
    const workH = Math.max(160, Math.round((workW * height) / Math.max(1, width)));
    if (this.workCanvas.width !== workW || this.workCanvas.height !== workH) {
      this.workCanvas.width = workW;
      this.workCanvas.height = workH;
      this.echoCanvas.width = workW;
      this.echoCanvas.height = workH;
      this.blurCanvas.width = Math.round(workW / 2);
      this.blurCanvas.height = Math.round(workH / 2);
    }
    const requiredBytes = workW * workH * 4;
    if (this.copyBuffer.length !== requiredBytes) {
      this.copyBuffer = new Uint8ClampedArray(requiredBytes);
      this.grayBuffer = new Float32Array(workW * workH);
    }

    // Track gesture transitions for discrete triggers (Air Canvas color switch, Shockwave snaps)
    if (primaryHand) {
      if (
        filterId === 'air_canvas' &&
        primaryHand.gesture === 'peace' &&
        this.lastGesture !== 'peace'
      ) {
        this.cycleAirColor();
      }
      if (
        filterId === 'shockwave_pulse' &&
        ((primaryHand.isPinching && this.lastGesture !== 'pinch') ||
          (primaryHand.gesture === 'spread' && this.lastGesture !== 'spread') ||
          timeSec - this.lastShockwaveTime > Math.max(0.35, 1.4 - normSpeed * 1.0))
      ) {
        this.spawnShockwave(primaryHand.palmCenter.x, primaryHand.palmCenter.y, normRadius);
        this.lastShockwaveTime = timeSec;
      }
      this.lastGesture = primaryHand.gesture;
    } else {
      this.lastGesture = 'unknown';
    }

    outCtx.save();

    // Dispatch by filter ID
    switch (filterId) {
      case 'prism_chromatic':
        this.renderPrismChromatic(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius);
        break;
      case 'thermal_infrared':
        this.renderThermalInfrared(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius);
        break;
      case 'night_vision':
        this.renderNightVision(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius, timeSec);
        break;
      case 'sobel_edge':
        this.renderSobelEdge(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius);
        break;
      case 'halftone_blueprint':
        this.renderHalftoneBlueprint(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius);
        break;
      case 'solarize_negative':
        this.renderSolarizeNegative(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius);
        break;
      case 'gravitational_lens':
        this.renderGravitationalLens(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius);
        break;
      case 'kaleidoscope_mirror':
        this.renderKaleidoscope(sourceCanvas, outCtx, width, height, primaryHand, normIntensity, normRadius, timeSec);
        break;
      case 'liquid_ripple':
        this.renderLiquidRipple(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius, normSpeed, timeSec);
        break;
      case 'mosaic_pixelize':
        this.renderMosaicPixelize(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normRadius);
        break;
      case 'slit_scan_echo':
        this.renderSlitScanEcho(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normSpeed);
        break;
      case 'crt_glitch':
        this.renderCrtGlitch(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normSpeed, timeSec);
        break;
      case 'ember_vortex':
        outCtx.drawImage(sourceCanvas, 0, 0, width, height);
        this.renderEmberVortex(outCtx, width, height, hands, normIntensity, normRadius, normSpeed, dtSec);
        break;
      case 'magnetic_field':
        outCtx.drawImage(sourceCanvas, 0, 0, width, height);
        this.renderMagneticField(outCtx, width, height, hands, normIntensity, normRadius, timeSec);
        break;
      case 'quantum_constellation':
        outCtx.drawImage(sourceCanvas, 0, 0, width, height);
        this.renderQuantumConstellation(outCtx, width, height, hands, normIntensity, normRadius, normSpeed, dtSec);
        break;
      case 'bioluminescent_trails':
        outCtx.drawImage(sourceCanvas, 0, 0, width, height);
        this.renderBioluminescentTrails(outCtx, width, height, hands, normIntensity, normRadius, normSpeed, dtSec);
        break;
      case 'shockwave_pulse':
        this.renderShockwavePulse(sourceCanvas, outCtx, width, height, workW, workH, hands, normIntensity, normRadius, normSpeed, dtSec);
        break;
      case 'ascii_matrix':
        this.renderAsciiMatrix(sourceCanvas, outCtx, width, height, workW, workH, primaryHand, normIntensity, normSpeed, dtSec);
        break;
      case 'kinetic_wireframe':
        outCtx.drawImage(sourceCanvas, 0, 0, width, height);
        this.renderKineticWireframe(outCtx, width, height, hands, normIntensity, normRadius);
        break;
      case 'air_canvas':
        outCtx.drawImage(sourceCanvas, 0, 0, width, height);
        this.renderAirCanvas(outCtx, width, height, hands, normIntensity, normRadius);
        break;
      case 'pinch_zoom_loupe':
        outCtx.drawImage(sourceCanvas, 0, 0, width, height);
        this.renderPinchZoomLoupe(sourceCanvas, outCtx, width, height, primaryHand, normIntensity, normRadius);
        break;
      case 'hologram_scan':
        this.renderHologramScan(sourceCanvas, outCtx, width, height, workW, workH, hands, normIntensity, normSpeed, timeSec);
        break;
      case 'lightning_arcs':
        outCtx.drawImage(sourceCanvas, 0, 0, width, height);
        this.renderLightningArcs(outCtx, width, height, hands, normIntensity, normRadius, normSpeed, timeSec);
        break;
      case 'depth_bokeh':
        this.renderDepthBokeh(sourceCanvas, outCtx, width, height, primaryHand, normIntensity, normRadius);
        break;
    }

    if (showSkeleton && filterId !== 'kinetic_wireframe') {
      this.drawSkeletonOverlay(outCtx, width, height, hands);
    }

    outCtx.restore();
  }

  private getHandFocus(hand: HandTrackData | null): Point2D {
    return hand ? hand.palmCenter : { x: 0.5, y: 0.5 };
  }

  // 1. Prism Chromatic
  private renderPrismChromatic(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    this.copyBuffer.set(data);
    const copy = this.copyBuffer;
    const focus = this.getHandFocus(hand);
    const cx = focus.x * ww;
    const cy = focus.y * wh;
    const spreadBoost = hand ? 0.6 + hand.spreadScore * 1.4 : 1.0;
    const strength = (4 + intensity * 20) * spreadBoost;
    const maxR = Math.hypot(ww, wh) * (0.25 + radius * 0.55);
    const invMaxR = 1 / Math.max(40, maxR);

    for (let y = 0; y < wh; y++) {
      const dy = y - cy;
      const dy2 = dy * dy;
      for (let x = 0; x < ww; x++) {
        const dx = x - cx;
        const dist = Math.sqrt(dx * dx + dy2) || 1;
        const falloff = Math.min(1.5, dist * invMaxR);
        const shift = (strength * falloff) / dist;
        const offX = dx * shift;
        const offY = dy * shift;

        const rx = clamp((x + offX) | 0, 0, ww - 1);
        const ry = clamp((y + offY) | 0, 0, wh - 1);
        const bx = clamp((x - offX) | 0, 0, ww - 1);
        const by = clamp((y - offY) | 0, 0, wh - 1);

        const idx = (y * ww + x) * 4;
        data[idx] = copy[(ry * ww + rx) * 4];
        data[idx + 2] = copy[(by * ww + bx) * 4 + 2];
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);

    // Optical prism ring indicator around palm
    if (hand) {
      outCtx.save();
      outCtx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
      outCtx.lineWidth = 1.5;
      outCtx.beginPath();
      outCtx.arc(hand.palmCenter.x * w, hand.palmCenter.y * h, (36 + radius * 75) * (1 - hand.pinchDistance * 0.15), 0, Math.PI * 2);
      outCtx.stroke();
      outCtx.restore();
    }
  }

  // 2. Thermal Infrared
  private renderThermalInfrared(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    const focus = this.getHandFocus(hand);
    const cx = focus.x * ww;
    const cy = focus.y * wh;
    const heatRadius = 60 + radius * 140;
    const heatBoost = hand ? (hand.gesture === 'open_palm' || hand.gesture === 'spread' ? 90 : 55) : 35;

    for (let y = 0; y < wh; y++) {
      const dy = y - cy;
      for (let x = 0; x < ww; x++) {
        const idx = (y * ww + x) * 4;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        const dist = Math.hypot(x - cx, dy);
        const proximity = Math.max(0, 1 - dist / heatRadius);
        const mapped = clampByte(lum * (0.75 + intensity * 0.45) + proximity * proximity * heatBoost);
        const lutIdx = mapped * 3;
        data[idx] = THERMAL_LUT[lutIdx];
        data[idx + 1] = THERMAL_LUT[lutIdx + 1];
        data[idx + 2] = THERMAL_LUT[lutIdx + 2];
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);

    if (hand) {
      // Subtle thermal reticle on fingertips
      outCtx.save();
      outCtx.fillStyle = 'rgba(255, 245, 190, 0.35)';
      for (const tip of hand.fingertips) {
        outCtx.beginPath();
        outCtx.arc(tip.x * w, tip.y * h, 10, 0, Math.PI * 2);
        outCtx.fill();
      }
      outCtx.restore();
    }
  }

  // 3. Night Vision
  private renderNightVision(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number,
    timeSec: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    const spot = hand ? (hand.gesture === 'point' ? hand.indexTip : hand.palmCenter) : { x: 0.5, y: 0.5 };
    const cx = spot.x * ww;
    const cy = spot.y * wh;
    const spotR = 85 + radius * 160;
    const noiseAmp = 14 + intensity * 24;
    let seed = ((timeSec * 1000) | 0) & 0xffff;

    for (let y = 0; y < wh; y++) {
      const scanline = y % 3 === 0 ? 0.84 : 1.0;
      const dy = y - cy;
      for (let x = 0; x < ww; x++) {
        seed = (seed * 1664525 + 1013904223) | 0;
        const grain = ((seed >>> 24) / 255 - 0.5) * noiseAmp;
        const idx = (y * ww + x) * 4;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        const dist = Math.hypot(x - cx, dy);
        const illum = 0.42 + Math.max(0, 1 - dist / spotR) * (0.95 + intensity * 0.6);
        const v = clampByte((lum * illum + grain) * scanline);
        data[idx] = clampByte(v * 0.18);
        data[idx + 1] = clampByte(v * 1.12);
        data[idx + 2] = clampByte(v * 0.28);
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);

    if (hand) {
      outCtx.save();
      outCtx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
      outCtx.lineWidth = 1.5;
      outCtx.beginPath();
      outCtx.arc(spot.x * w, spot.y * h, 24, 0, Math.PI * 2);
      outCtx.moveTo(spot.x * w - 34, spot.y * h);
      outCtx.lineTo(spot.x * w - 12, spot.y * h);
      outCtx.moveTo(spot.x * w + 12, spot.y * h);
      outCtx.lineTo(spot.x * w + 34, spot.y * h);
      outCtx.stroke();
      outCtx.restore();
    }
  }

  // 4. Sobel Edge Matrix
  private renderSobelEdge(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    const gray = this.grayBuffer;
    for (let i = 0; i < ww * wh; i++) {
      const p = i * 4;
      gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    }

    const focus = this.getHandFocus(hand);
    const cx = focus.x * ww;
    const cy = focus.y * wh;
    const zoneR = 70 + radius * 160;
    const gain = 0.7 + intensity * 1.6;

    for (let y = 1; y < wh - 1; y++) {
      const dy = y - cy;
      for (let x = 1; x < ww - 1; x++) {
        const i = y * ww + x;
        const tl = gray[i - ww - 1];
        const t = gray[i - ww];
        const tr = gray[i - ww + 1];
        const l = gray[i - 1];
        const r = gray[i + 1];
        const bl = gray[i + ww - 1];
        const b = gray[i + ww];
        const br = gray[i + ww + 1];

        const gx = -tl - 2 * l - bl + tr + 2 * r + br;
        const gy = -tl - 2 * t - tr + bl + 2 * b + br;
        const mag = Math.min(255, Math.hypot(gx, gy) * gain);

        const dist = Math.hypot(x - cx, dy);
        const near = Math.max(0, 1 - dist / zoneR);
        const p = i * 4;
        // Amber-gold edges near hand, calibrated cyan elsewhere
        data[p] = clampByte(mag * (0.08 + near * 0.92));
        data[p + 1] = clampByte(mag * (0.82 - near * 0.16));
        data[p + 2] = clampByte(mag * (0.98 - near * 0.72));
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);
  }

  // 5. Halftone Blueprint
  private renderHalftoneBlueprint(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;

    outCtx.fillStyle = '#06192e';
    outCtx.fillRect(0, 0, w, h);

    const pinchScale = hand ? clamp(0.55 + hand.pinchDistance * 0.55, 0.55, 1.45) : 1;
    const stepPx = Math.round((8 + radius * 12) * pinchScale);
    const scaleX = ww / w;
    const scaleY = wh / h;

    // Blueprint grid lines
    outCtx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    outCtx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += stepPx * 4) {
      outCtx.beginPath();
      outCtx.moveTo(gx, 0);
      outCtx.lineTo(gx, h);
      outCtx.stroke();
    }
    for (let gy = 0; gy < h; gy += stepPx * 4) {
      outCtx.beginPath();
      outCtx.moveTo(0, gy);
      outCtx.lineTo(w, gy);
      outCtx.stroke();
    }

    const focusX = (hand ? hand.palmCenter.x : 0.5) * w;
    const focusY = (hand ? hand.palmCenter.y : 0.5) * h;

    for (let y = stepPx * 0.5; y < h; y += stepPx) {
      const sy = clamp((y * scaleY) | 0, 0, wh - 1);
      for (let x = stepPx * 0.5; x < w; x += stepPx) {
        const sx = clamp((x * scaleX) | 0, 0, ww - 1);
        const p = (sy * ww + sx) * 4;
        const lum = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
        const r = lum * (stepPx * 0.56) * (0.55 + intensity * 0.65);
        if (r < 0.7) continue;

        const dFocus = Math.hypot(x - focusX, y - focusY);
        outCtx.fillStyle = dFocus < 150 ? '#e0f2fe' : '#38bdf8';
        outCtx.beginPath();
        outCtx.arc(x, y, r, 0, Math.PI * 2);
        outCtx.fill();
      }
    }
  }

  // 6. Solarize Negative
  private renderSolarizeNegative(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    const focus = this.getHandFocus(hand);
    const cx = focus.x * ww;
    const cy = focus.y * wh;
    const maskR = hand?.gesture === 'fist' ? 9999 : 60 + radius * 165;
    const thresh = 110 + (1 - intensity) * 80;

    for (let y = 0; y < wh; y++) {
      const dy = y - cy;
      for (let x = 0; x < ww; x++) {
        const dist = Math.hypot(x - cx, dy);
        if (dist > maskR) continue;
        const blend = maskR > 5000 ? 1 : clamp(1 - (dist - maskR * 0.65) / (maskR * 0.35), 0, 1);
        const idx = (y * ww + x) * 4;
        for (let c = 0; c < 3; c++) {
          const val = data[idx + c];
          const sol = val > thresh ? 255 - val : val * 1.15;
          data[idx + c] = clampByte(val * (1 - blend) + sol * blend);
        }
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);
  }

  // 7. Gravitational Lens
  private renderGravitationalLens(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    this.copyBuffer.set(data);
    const copy = this.copyBuffer;
    const focus = this.getHandFocus(hand);
    const cx = focus.x * ww;
    const cy = focus.y * wh;
    const lensR = 45 + radius * 125;
    // Pinch creates inward gravity well; open palm creates outward convex magnification
    const dir = hand?.isPinching ? 1 : -1;
    const power = (0.35 + intensity * 0.85) * dir;

    for (let y = 0; y < wh; y++) {
      const dy = y - cy;
      if (Math.abs(dy) > lensR) continue;
      for (let x = 0; x < ww; x++) {
        const dx = x - cx;
        const dist = Math.hypot(dx, dy);
        if (dist >= lensR || dist < 1) continue;
        const norm = dist / lensR;
        const factor = Math.pow(norm, power);
        const sx = clamp((cx + dx * factor) | 0, 0, ww - 1);
        const sy = clamp((cy + dy * factor) | 0, 0, wh - 1);
        const dst = (y * ww + x) * 4;
        const sIdx = (sy * ww + sx) * 4;
        data[dst] = copy[sIdx];
        data[dst + 1] = copy[sIdx + 1];
        data[dst + 2] = copy[sIdx + 2];
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);

    // Event horizon reticle
    outCtx.save();
    outCtx.strokeStyle = hand?.isPinching ? 'rgba(245, 158, 11, 0.65)' : 'rgba(34, 211, 238, 0.55)';
    outCtx.lineWidth = 1.5;
    outCtx.beginPath();
    outCtx.arc(focus.x * w, focus.y * h, (lensR / ww) * w, 0, Math.PI * 2);
    outCtx.stroke();
    outCtx.restore();
  }

  // 8. Kaleidoscope Mirror
  private renderKaleidoscope(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number,
    timeSec: number
  ): void {
    const sectors = Math.max(4, Math.round(4 + radius * 8) * 2);
    const angleStep = (Math.PI * 2) / sectors;
    const cx = (hand ? hand.palmCenter.x : 0.5) * w;
    const cy = (hand ? hand.palmCenter.y : 0.5) * h;
    const rotOffset = hand ? (hand.palmAngleDeg * Math.PI) / 180 : timeSec * 0.25;
    const maxDim = Math.hypot(w, h);

    outCtx.save();
    outCtx.drawImage(src, 0, 0, w, h);
    outCtx.globalAlpha = clamp(0.45 + intensity * 0.55, 0, 1);

    for (let i = 0; i < sectors; i++) {
      outCtx.save();
      outCtx.translate(cx, cy);
      outCtx.rotate(i * angleStep + rotOffset);
      if (i % 2 === 1) {
        outCtx.scale(1, -1);
      }
      outCtx.beginPath();
      outCtx.moveTo(0, 0);
      outCtx.lineTo(maxDim, -Math.tan(angleStep * 0.52) * maxDim);
      outCtx.lineTo(maxDim, Math.tan(angleStep * 0.52) * maxDim);
      outCtx.closePath();
      outCtx.clip();
      outCtx.drawImage(src, -cx, -cy, w, h);
      outCtx.restore();
    }
    outCtx.restore();
  }

  // 9. Liquid Ripple
  private renderLiquidRipple(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number,
    speed: number,
    timeSec: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    this.copyBuffer.set(data);
    const copy = this.copyBuffer;
    const focus = hand ? hand.indexTip : { x: 0.5, y: 0.5 };
    const cx = focus.x * ww;
    const cy = focus.y * wh;
    const velBoost = hand ? clamp(1 + hand.velocity.speed * 0.9, 1, 2.6) : 1;
    const amp = (2 + intensity * 12) * velBoost;
    const freq = 0.08 + (1 - radius) * 0.14;
    const phase = timeSec * (4 + speed * 10);

    for (let y = 0; y < wh; y++) {
      const dy = y - cy;
      for (let x = 0; x < ww; x++) {
        const dx = x - cx;
        const dist = Math.hypot(dx, dy);
        if (dist < 2) continue;
        const atten = Math.exp(-dist / (90 + radius * 180));
        const wave = Math.sin(dist * freq - phase) * amp * atten;
        const sx = clamp((x + (dx / dist) * wave) | 0, 0, ww - 1);
        const sy = clamp((y + (dy / dist) * wave) | 0, 0, wh - 1);
        const dst = (y * ww + x) * 4;
        const sIdx = (sy * ww + sx) * 4;
        data[dst] = copy[sIdx];
        data[dst + 1] = copy[sIdx + 1];
        data[dst + 2] = copy[sIdx + 2];
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);
  }

  // 10. Mosaic Pixelize
  private renderMosaicPixelize(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    const block = Math.max(4, Math.round(6 + intensity * 18));
    const focus = this.getHandFocus(hand);
    const cx = focus.x * ww;
    const cy = focus.y * wh;
    const sharpR = 55 + radius * 115;
    const invertMode = hand?.gesture === 'fist';

    for (let by = 0; by < wh; by += block) {
      for (let bx = 0; bx < ww; bx += block) {
        const midX = Math.min(ww - 1, bx + (block >> 1));
        const midY = Math.min(wh - 1, by + (block >> 1));
        const dist = Math.hypot(midX - cx, midY - cy);
        const shouldPixelize = invertMode ? dist < sharpR : dist > sharpR;
        if (!shouldPixelize) continue;

        const p = (midY * ww + midX) * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];

        for (let y = by; y < Math.min(wh, by + block); y++) {
          for (let x = bx; x < Math.min(ww, bx + block); x++) {
            const idx = (y * ww + x) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
          }
        }
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);

    if (hand) {
      outCtx.save();
      outCtx.strokeStyle = invertMode ? 'rgba(245, 158, 11, 0.7)' : 'rgba(34, 211, 238, 0.65)';
      outCtx.lineWidth = 1.5;
      outCtx.setLineDash([6, 4]);
      outCtx.beginPath();
      outCtx.arc(focus.x * w, focus.y * h, (sharpR / ww) * w, 0, Math.PI * 2);
      outCtx.stroke();
      outCtx.restore();
    }
  }

  // 11. Slit-Scan Echo
  private renderSlitScanEcho(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    speed: number
  ): void {
    const persistence = clamp(0.68 + intensity * 0.27, 0.5, 0.96);
    const shiftX = hand ? clamp(hand.velocity.vx * 12, -16, 16) : 2 * speed;
    const shiftY = hand ? clamp(hand.velocity.vy * 12, -12, 12) : 0;

    this.workCtx.clearRect(0, 0, ww, wh);
    this.workCtx.save();
    this.workCtx.globalAlpha = persistence;
    this.workCtx.drawImage(this.echoCanvas, shiftX, shiftY, ww, wh);
    this.workCtx.globalAlpha = 1 - persistence * 0.72;
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    this.workCtx.restore();

    this.echoCtx.clearRect(0, 0, ww, wh);
    this.echoCtx.drawImage(this.workCanvas, 0, 0, ww, wh);

    outCtx.drawImage(this.workCanvas, 0, 0, w, h);
  }

  // 12. CRT Glitch Slice
  private renderCrtGlitch(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    speed: number,
    timeSec: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    this.copyBuffer.set(data);
    const copy = this.copyBuffer;

    const gestureBoost =
      hand && (hand.gesture === 'fist' || hand.gesture === 'pinch')
        ? 2.1
        : hand
          ? 1 + Math.min(1.5, hand.velocity.speed * 0.8)
          : 1;
    const bands = 10 + Math.round(intensity * 18);
    const maxShift = (6 + intensity * 28) * gestureBoost;
    const handY = hand ? hand.palmCenter.y * wh : wh * 0.5;
    const tSeed = Math.floor(timeSec * (8 + speed * 20));

    for (let b = 0; b < bands; b++) {
      const hHash = Math.abs(Math.sin(tSeed * 12.9898 + b * 78.233) * 43758.5453) % 1;
      const yStart = Math.floor(hHash * wh);
      const bandH = 3 + ((b * 7) % 14);
      const dir = Math.sin(tSeed * 3.1 + b) > 0 ? 1 : -1;
      const nearHand = Math.abs(yStart - handY) < 60 ? 1.5 : 0.7;
      const offset = Math.round(dir * maxShift * nearHand * ((b % 3) + 0.4) * 0.45);
      const rgbSplit = Math.max(2, Math.abs(offset) >> 1);

      for (let y = yStart; y < Math.min(wh, yStart + bandH); y++) {
        for (let x = 0; x < ww; x++) {
          const sx = (x + offset + ww) % ww;
          const rSx = (sx + rgbSplit + ww) % ww;
          const dst = (y * ww + x) * 4;
          const s1 = (y * ww + sx) * 4;
          const sR = (y * ww + rSx) * 4;
          data[dst] = copy[sR];
          data[dst + 1] = copy[s1 + 1];
          data[dst + 2] = copy[s1 + 2];
        }
      }
    }

    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);

    // Subtle scanline overlay
    outCtx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < h; y += 4) {
      outCtx.fillRect(0, y, w, 1);
    }
  }

  // 13. Ember Vortex
  private renderEmberVortex(
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hands: HandTrackData[],
    intensity: number,
    radius: number,
    speed: number,
    dtSec: number
  ): void {
    const dt = Math.min(0.05, Math.max(0.008, dtSec));
    const spawnCount = Math.round(2 + intensity * 6);
    const primary = hands[0];

    if (primary) {
      for (let i = 0; i < spawnCount; i++) {
        const tip = primary.fingertips[i % primary.fingertips.length];
        const angle = Math.random() * Math.PI * 2;
        const spd = (0.08 + speed * 0.25) * (primary.gesture === 'spread' ? 1.6 : 0.8);
        this.particles.push({
          x: tip.x,
          y: tip.y,
          vx: Math.cos(angle) * spd + primary.velocity.vx * 0.2,
          vy: Math.sin(angle) * spd - 0.08 + primary.velocity.vy * 0.2,
          life: 0,
          maxLife: 0.7 + Math.random() * 0.9,
          size: 2 + Math.random() * (3 + radius * 4),
          hue: primary.isPinching ? 190 + Math.random() * 25 : 22 + Math.random() * 28,
        });
      }
    }
    if (this.particles.length > 280) {
      this.particles.splice(0, this.particles.length - 280);
    }

    outCtx.save();
    outCtx.globalCompositeOperation = 'lighter';
    const nextParticles: Particle[] = [];

    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;

      if (primary) {
        const dx = primary.palmCenter.x - p.x;
        const dy = primary.palmCenter.y - p.y;
        const dist = Math.max(0.03, Math.hypot(dx, dy));
        const pull = primary.gesture === 'fist' ? 1.6 : primary.gesture === 'spread' ? -0.9 : 0.45;
        // Orbital tangential + radial acceleration
        p.vx += ((dx / dist) * pull - (dy / dist) * (0.9 + speed)) * dt;
        p.vy += ((dy / dist) * pull + (dx / dist) * (0.9 + speed)) * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      const alpha = (1 - p.life / p.maxLife) * (0.55 + intensity * 0.45);
      const px = p.x * w;
      const py = p.y * h;
      outCtx.fillStyle = `hsla(${p.hue}, 95%, 62%, ${alpha})`;
      outCtx.beginPath();
      outCtx.arc(px, py, p.size * (1 - p.life / p.maxLife * 0.4), 0, Math.PI * 2);
      outCtx.fill();
      nextParticles.push(p);
    }
    this.particles = nextParticles;
    outCtx.restore();
  }

  // 14. Magnetic Field Lines
  private renderMagneticField(
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hands: HandTrackData[],
    intensity: number,
    radius: number,
    timeSec: number
  ): void {
    const hand = hands[0];
    const poleA = hand ? hand.thumbTip : { x: 0.42, y: 0.5 };
    const poleB = hand ? hand.indexTip : { x: 0.58, y: 0.5 };

    outCtx.save();
    outCtx.fillStyle = `rgba(6, 10, 18, ${0.35 + intensity * 0.35})`;
    outCtx.fillRect(0, 0, w, h);

    const cols = 26;
    const rows = 15;
    const ax = poleA.x * w;
    const ay = poleA.y * h;
    const bx = poleB.x * w;
    const by = poleB.y * h;
    const needleLen = 10 + radius * 14;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = ((c + 0.5) / cols) * w;
        const y = ((r + 0.5) / rows) * h;

        const dAx = x - ax;
        const dAy = y - ay;
        const rA2 = Math.max(400, dAx * dAx + dAy * dAy);

        const dBx = x - bx;
        const dBy = y - by;
        const rB2 = Math.max(400, dBx * dBx + dBy * dBy);

        const fx = dAx / Math.pow(rA2, 1.35) - dBx / Math.pow(rB2, 1.35);
        const fy = dAy / Math.pow(rA2, 1.35) - dBy / Math.pow(rB2, 1.35);
        const angle = Math.atan2(fy, fx);
        const mag = clamp(Math.hypot(fx, fy) * 180000, 0.2, 1);

        outCtx.strokeStyle = `rgba(56, 189, 248, ${0.25 + mag * 0.65})`;
        outCtx.lineWidth = 1.2 + mag * 1.1;
        outCtx.beginPath();
        outCtx.moveTo(x - Math.cos(angle) * needleLen * 0.5, y - Math.sin(angle) * needleLen * 0.5);
        outCtx.lineTo(x + Math.cos(angle) * needleLen * 0.5, y + Math.sin(angle) * needleLen * 0.5);
        outCtx.stroke();
      }
    }

    // Draw dipole flux arcs connecting thumb & index
    const midX = (ax + bx) * 0.5;
    const midY = (ay + by) * 0.5;
    const nx = -(by - ay);
    const ny = bx - ax;
    for (let k = -3; k <= 3; k++) {
      const curve = k * (0.28 + Math.sin(timeSec * 2) * 0.04);
      outCtx.strokeStyle = k === 0 ? 'rgba(245, 158, 11, 0.85)' : 'rgba(34, 211, 238, 0.45)';
      outCtx.lineWidth = k === 0 ? 2 : 1.1;
      outCtx.beginPath();
      outCtx.moveTo(ax, ay);
      outCtx.quadraticCurveTo(midX + nx * curve, midY + ny * curve, bx, by);
      outCtx.stroke();
    }

    outCtx.fillStyle = '#22d3ee';
    outCtx.beginPath();
    outCtx.arc(ax, ay, 6, 0, Math.PI * 2);
    outCtx.fill();

    outCtx.fillStyle = '#f59e0b';
    outCtx.beginPath();
    outCtx.arc(bx, by, 6, 0, Math.PI * 2);
    outCtx.fill();
    outCtx.restore();
  }

  // 15. Quantum Constellation
  private renderQuantumConstellation(
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hands: HandTrackData[],
    intensity: number,
    radius: number,
    speed: number,
    dtSec: number
  ): void {
    const dt = Math.min(0.05, Math.max(0.008, dtSec));
    outCtx.save();
    outCtx.fillStyle = `rgba(8, 12, 20, ${0.25 + intensity * 0.35})`;
    outCtx.fillRect(0, 0, w, h);

    const hand = hands[0];
    const pts: Point2D[] = [];
    for (const node of this.constellationNodes) {
      node.x += node.vx * (0.4 + speed * 1.4) * dt;
      node.y += node.vy * (0.4 + speed * 1.4) * dt;
      if (node.x < 0 || node.x > 1) node.vx *= -1;
      if (node.y < 0 || node.y > 1) node.vy *= -1;

      if (hand) {
        const dx = hand.palmCenter.x - node.x;
        const dy = hand.palmCenter.y - node.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.28 && dist > 0.02) {
          const pull = hand.gesture === 'spread' ? -0.15 : 0.12;
          node.x += (dx / dist) * pull * dt;
          node.y += (dy / dist) * pull * dt;
        }
      }
      pts.push({ x: node.x * w, y: node.y * h });
    }

    if (hand) {
      for (const lm of hand.landmarks) {
        pts.push({ x: lm.x * w, y: lm.y * h });
      }
    }

    const linkDist = 80 + radius * 110;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
        if (d < linkDist) {
          const alpha = (1 - d / linkDist) * (0.25 + intensity * 0.65);
          const isHandEdge = i >= this.constellationNodes.length || j >= this.constellationNodes.length;
          outCtx.strokeStyle = isHandEdge
            ? `rgba(34, 211, 238, ${alpha})`
            : `rgba(148, 163, 184, ${alpha * 0.55})`;
          outCtx.lineWidth = isHandEdge ? 1.3 : 0.8;
          outCtx.beginPath();
          outCtx.moveTo(pts[i].x, pts[i].y);
          outCtx.lineTo(pts[j].x, pts[j].y);
          outCtx.stroke();
        }
      }
    }

    for (let i = 0; i < pts.length; i++) {
      const isHandNode = i >= this.constellationNodes.length;
      outCtx.fillStyle = isHandNode ? '#f59e0b' : '#38bdf8';
      outCtx.beginPath();
      outCtx.arc(pts[i].x, pts[i].y, isHandNode ? 3.5 : 2, 0, Math.PI * 2);
      outCtx.fill();
    }
    outCtx.restore();
  }

  // 16. Bioluminescent Trails
  private renderBioluminescentTrails(
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hands: HandTrackData[],
    intensity: number,
    radius: number,
    speed: number,
    dtSec: number
  ): void {
    const dt = Math.min(0.05, Math.max(0.008, dtSec));
    const maxAge = 0.6 + speed * 1.1;

    if (hands[0]) {
      hands[0].fingertips.forEach((tip, idx) => {
        this.trails.push({ x: tip.x, y: tip.y, age: 0, fingerIdx: idx });
      });
    }
    this.trails = this.trails.filter((t) => {
      t.age += dt;
      return t.age < maxAge;
    });

    const colors = ['#22d3ee', '#38bdf8', '#34d399', '#a78bfa', '#f59e0b'];
    outCtx.save();
    outCtx.globalCompositeOperation = 'lighter';
    outCtx.lineCap = 'round';

    for (let f = 0; f < 5; f++) {
      const pts = this.trails.filter((t) => t.fingerIdx === f);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const lifeRatio = 1 - b.age / maxAge;
        outCtx.strokeStyle = colors[f];
        outCtx.globalAlpha = lifeRatio * (0.35 + intensity * 0.6);
        outCtx.lineWidth = Math.max(1.5, (4 + radius * 10) * lifeRatio);
        outCtx.beginPath();
        outCtx.moveTo(a.x * w, a.y * h);
        outCtx.lineTo(b.x * w, b.y * h);
        outCtx.stroke();
      }
    }
    outCtx.restore();
  }

  private spawnShockwave(x: number, y: number, normRadius: number): void {
    this.shockwaves.push({
      x,
      y,
      radius: 0.02,
      maxRadius: 0.28 + normRadius * 0.36,
      alpha: 1,
    });
    if (this.shockwaves.length > 6) {
      this.shockwaves.shift();
    }
  }

  // 17. Shockwave Pulse
  private renderShockwavePulse(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hands: HandTrackData[],
    intensity: number,
    radius: number,
    speed: number,
    dtSec: number
  ): void {
    const dt = Math.min(0.05, Math.max(0.008, dtSec));
    if (this.shockwaves.length === 0 && hands[0]) {
      this.spawnShockwave(hands[0].palmCenter.x, hands[0].palmCenter.y, radius);
    }

    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    const copy = new Uint8ClampedArray(data);

    const activeRings: ShockwaveRing[] = [];
    for (const sw of this.shockwaves) {
      sw.radius += (0.28 + speed * 0.55) * dt;
      sw.alpha = Math.max(0, 1 - sw.radius / sw.maxRadius);
      if (sw.alpha > 0.02) activeRings.push(sw);
    }
    this.shockwaves = activeRings;

    const bandWidth = 0.055;
    for (const sw of this.shockwaves) {
      const cx = sw.x * ww;
      const cy = sw.y * wh;
      const rPx = sw.radius * ww;
      const wPx = bandWidth * ww;
      const push = (5 + intensity * 14) * sw.alpha;

      const minY = Math.max(0, Math.floor(cy - rPx - wPx));
      const maxY = Math.min(wh - 1, Math.ceil(cy + rPx + wPx));
      const minX = Math.max(0, Math.floor(cx - rPx - wPx));
      const maxX = Math.min(ww - 1, Math.ceil(cx + rPx + wPx));

      for (let y = minY; y <= maxY; y++) {
        const dy = y - cy;
        for (let x = minX; x <= maxX; x++) {
          const dx = x - cx;
          const dist = Math.hypot(dx, dy) || 1;
          const delta = Math.abs(dist - rPx);
          if (delta < wPx) {
            const wave = Math.cos((delta / wPx) * Math.PI * 0.5) * push;
            const sx = clamp((x - (dx / dist) * wave) | 0, 0, ww - 1);
            const sy = clamp((y - (dy / dist) * wave) | 0, 0, wh - 1);
            const dst = (y * ww + x) * 4;
            const sIdx = (sy * ww + sx) * 4;
            data[dst] = clampByte(copy[sIdx] + 22 * sw.alpha);
            data[dst + 1] = clampByte(copy[sIdx + 1] + 45 * sw.alpha);
            data[dst + 2] = clampByte(copy[sIdx + 2] + 55 * sw.alpha);
          }
        }
      }
    }

    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);

    outCtx.save();
    for (const sw of this.shockwaves) {
      outCtx.strokeStyle = `rgba(34, 211, 238, ${sw.alpha * 0.85})`;
      outCtx.lineWidth = 2;
      outCtx.beginPath();
      outCtx.arc(sw.x * w, sw.y * h, sw.radius * w, 0, Math.PI * 2);
      outCtx.stroke();
    }
    outCtx.restore();
  }

  // 18. ASCII Matrix Rain
  private renderAsciiMatrix(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hand: HandTrackData | null,
    intensity: number,
    speed: number,
    dtSec: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;

    outCtx.fillStyle = '#050a08';
    outCtx.fillRect(0, 0, w, h);

    const cellW = 14;
    const cellH = 16;
    const cols = Math.floor(w / cellW);
    const rows = Math.floor(h / cellH);

    if (this.matrixDrops.length !== cols) {
      this.matrixDrops = Array.from({ length: cols }, () => Math.random() * rows);
    }

    const dt = Math.min(0.05, Math.max(0.008, dtSec));
    for (let c = 0; c < cols; c++) {
      this.matrixDrops[c] = (this.matrixDrops[c] + (8 + speed * 24) * dt) % (rows + 12);
    }

    const palmPx = hand ? { x: hand.palmCenter.x * w, y: hand.palmCenter.y * h } : null;

    outCtx.save();
    outCtx.font = '600 13px "JetBrains Mono", monospace';
    outCtx.textBaseline = 'top';

    for (let r = 0; r < rows; r++) {
      const py = r * cellH;
      const sy = clamp(((py / h) * wh) | 0, 0, wh - 1);
      for (let c = 0; c < cols; c++) {
        let px = c * cellW;
        if (palmPx) {
          const dx = px - palmPx.x;
          const dy = py - palmPx.y;
          const d = Math.hypot(dx, dy);
          if (d < 95 && d > 1) {
            px += (dx / d) * (95 - d) * 0.45;
          }
        }
        const sx = clamp(((c * cellW / w) * ww) | 0, 0, ww - 1);
        const p = (sy * ww + sx) * 4;
        const lum = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;

        const dropHead = this.matrixDrops[c];
        const distHead = dropHead - r;
        const rainBoost = distHead >= 0 && distHead < 8 ? (1 - distHead / 8) * 0.75 : 0;
        const level = clamp(lum * (0.45 + intensity * 0.75) + rainBoost, 0, 1);
        const charIdx = Math.min(ASCII_RAMP.length - 1, Math.floor(level * (ASCII_RAMP.length - 1)));
        const ch = ASCII_RAMP[charIdx];
        if (ch === ' ') continue;

        outCtx.fillStyle =
          rainBoost > 0.52 ? '#e0f2fe' : `rgba(52, 211, 153, ${clamp(0.2 + level * 0.85, 0, 1)})`;
        outCtx.fillText(ch, px, py);
      }
    }
    outCtx.restore();
  }

  // 19. Kinetic Wireframe
  private renderKineticWireframe(
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hands: HandTrackData[],
    intensity: number,
    radius: number
  ): void {
    outCtx.save();
    outCtx.fillStyle = `rgba(7, 10, 16, ${0.15 + intensity * 0.25})`;
    outCtx.fillRect(0, 0, w, h);

    for (const hand of hands) {
      const pts = hand.landmarks.map((l) => ({ x: l.x * w, y: l.y * h }));

      // Bounding brackets
      const pad = 18;
      const x0 = hand.boundingBox.minX * w - pad;
      const y0 = hand.boundingBox.minY * h - pad;
      const x1 = hand.boundingBox.maxX * w + pad;
      const y1 = hand.boundingBox.maxY * h + pad;
      const bracket = 16;

      outCtx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
      outCtx.lineWidth = 1.5;
      outCtx.beginPath();
      outCtx.moveTo(x0, y0 + bracket);
      outCtx.lineTo(x0, y0);
      outCtx.lineTo(x0 + bracket, y0);
      outCtx.moveTo(x1 - bracket, y0);
      outCtx.lineTo(x1, y0);
      outCtx.lineTo(x1, y0 + bracket);
      outCtx.moveTo(x0, y1 - bracket);
      outCtx.lineTo(x0, y1);
      outCtx.lineTo(x0 + bracket, y1);
      outCtx.moveTo(x1 - bracket, y1);
      outCtx.lineTo(x1, y1);
      outCtx.lineTo(x1, y1 - bracket);
      outCtx.stroke();

      // Connections
      outCtx.strokeStyle = '#22d3ee';
      outCtx.lineWidth = 1.6 + radius * 1.4;
      for (const [a, b] of HAND_CONNECTIONS) {
        outCtx.beginPath();
        outCtx.moveTo(pts[a].x, pts[a].y);
        outCtx.lineTo(pts[b].x, pts[b].y);
        outCtx.stroke();
      }

      // Palm normal reticle
      const pc = { x: hand.palmCenter.x * w, y: hand.palmCenter.y * h };
      outCtx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
      outCtx.lineWidth = 1.2;
      outCtx.beginPath();
      outCtx.arc(pc.x, pc.y, 18, 0, Math.PI * 2);
      outCtx.stroke();

      // Velocity vector
      outCtx.strokeStyle = '#f59e0b';
      outCtx.beginPath();
      outCtx.moveTo(pc.x, pc.y);
      outCtx.lineTo(pc.x + hand.velocity.vx * 80, pc.y + hand.velocity.vy * 80);
      outCtx.stroke();

      // Joints & live angle label
      for (let i = 0; i < pts.length; i++) {
        const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        outCtx.fillStyle = isTip ? '#f59e0b' : '#e2e8f0';
        outCtx.beginPath();
        outCtx.arc(pts[i].x, pts[i].y, isTip ? 4.5 : 3, 0, Math.PI * 2);
        outCtx.fill();
      }

      const idxAngle = Math.round(jointAngleDeg(pts[5], pts[6], pts[7]));
      outCtx.font = '500 11px "JetBrains Mono", monospace';
      outCtx.fillStyle = '#e2e8f0';
      outCtx.fillText(`${hand.gestureLabel} · IDX ${idxAngle}°`, x0, Math.max(16, y0 - 8));
    }
    outCtx.restore();
  }

  // 20. Air Canvas
  private renderAirCanvas(
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hands: HandTrackData[],
    intensity: number,
    radius: number
  ): void {
    const hand = hands[0];
    const strokeWidth = 3 + radius * 10;

    if (hand && hand.isPinching) {
      const pt = { x: hand.pinchPoint.x, y: hand.pinchPoint.y, width: strokeWidth };
      if (!this.activeStroke) {
        this.activeStroke = { points: [pt], color: this.getActiveAirColor() };
      } else {
        const last = this.activeStroke.points[this.activeStroke.points.length - 1];
        if (Math.hypot(last.x - pt.x, last.y - pt.y) > 0.004) {
          this.activeStroke.points.push(pt);
        }
      }
    } else if (this.activeStroke) {
      if (this.activeStroke.points.length > 1) {
        this.airStrokes.push(this.activeStroke);
      }
      this.activeStroke = null;
    }

    const allStrokes = this.activeStroke
      ? [...this.airStrokes, this.activeStroke]
      : this.airStrokes;

    outCtx.save();
    outCtx.lineCap = 'round';
    outCtx.lineJoin = 'round';
    outCtx.globalAlpha = clamp(0.45 + intensity * 0.55, 0.2, 1);

    for (const stroke of allStrokes) {
      if (stroke.points.length < 2) continue;
      outCtx.strokeStyle = stroke.color;
      outCtx.lineWidth = stroke.points[0].width;
      outCtx.beginPath();
      outCtx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
      for (let i = 1; i < stroke.points.length; i++) {
        outCtx.lineTo(stroke.points[i].x * w, stroke.points[i].y * h);
      }
      outCtx.stroke();
    }

    // Active nib cursor
    if (hand) {
      const nx = hand.pinchPoint.x * w;
      const ny = hand.pinchPoint.y * h;
      outCtx.globalAlpha = 1;
      outCtx.strokeStyle = this.getActiveAirColor();
      outCtx.lineWidth = 2;
      outCtx.beginPath();
      outCtx.arc(nx, ny, hand.isPinching ? strokeWidth * 0.7 : 12, 0, Math.PI * 2);
      outCtx.stroke();
      if (hand.isPinching) {
        outCtx.fillStyle = this.getActiveAirColor();
        outCtx.fill();
      }
    }
    outCtx.restore();
  }

  // 21. Pinch Zoom Loupe
  private renderPinchZoomLoupe(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    const center = hand ? hand.pinchPoint : { x: 0.5, y: 0.5 };
    const cx = center.x * w;
    const cy = center.y * h;
    const loupeR = 65 + radius * 95;
    const spreadMag = hand ? clamp(1.5 + hand.pinchDistance * 1.4, 1.4, 3.8) : 2.2;
    const zoom = spreadMag * (0.7 + intensity * 0.6);

    const srcW = src.width;
    const srcH = src.height;
    const cropW = ((loupeR * 2) / w) * (srcW / zoom);
    const cropH = ((loupeR * 2) / h) * (srcH / zoom);
    const sx = clamp(center.x * srcW - cropW * 0.5, 0, Math.max(0, srcW - cropW));
    const sy = clamp(center.y * srcH - cropH * 0.5, 0, Math.max(0, srcH - cropH));

    outCtx.save();
    outCtx.beginPath();
    outCtx.arc(cx, cy, loupeR, 0, Math.PI * 2);
    outCtx.clip();
    outCtx.drawImage(src, sx, sy, cropW, cropH, cx - loupeR, cy - loupeR, loupeR * 2, loupeR * 2);
    outCtx.restore();

    // Precision optical bezel
    outCtx.save();
    outCtx.strokeStyle = '#22d3ee';
    outCtx.lineWidth = 2;
    outCtx.beginPath();
    outCtx.arc(cx, cy, loupeR, 0, Math.PI * 2);
    outCtx.stroke();

    outCtx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
    outCtx.lineWidth = 1;
    outCtx.beginPath();
    outCtx.moveTo(cx - 12, cy);
    outCtx.lineTo(cx + 12, cy);
    outCtx.moveTo(cx, cy - 12);
    outCtx.lineTo(cx, cy + 12);
    outCtx.stroke();

    outCtx.font = '500 11px "JetBrains Mono", monospace';
    outCtx.fillStyle = '#e0f2fe';
    outCtx.fillText(`${zoom.toFixed(1)}x`, cx - 14, cy + loupeR + 16);
    outCtx.restore();
  }

  // 22. Hologram Scan
  private renderHologramScan(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ww: number,
    wh: number,
    hands: HandTrackData[],
    intensity: number,
    speed: number,
    timeSec: number
  ): void {
    this.workCtx.drawImage(src, 0, 0, ww, wh);
    const img = this.workCtx.getImageData(0, 0, ww, wh);
    const data = img.data;
    const scanY = ((timeSec * (0.25 + speed * 0.55)) % 1) * wh;

    for (let y = 0; y < wh; y++) {
      const scanDist = Math.abs(y - scanY);
      const beam = scanDist < 8 ? 1 - scanDist / 8 : 0;
      const stripe = y % 2 === 0 ? 0.78 : 1.0;
      for (let x = 0; x < ww; x++) {
        const idx = (y * ww + x) * 4;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        const holo = lum * stripe;
        data[idx] = clampByte(holo * (0.25 - intensity * 0.12) + beam * 120);
        data[idx + 1] = clampByte(holo * (0.85 + intensity * 0.25) + beam * 220);
        data[idx + 2] = clampByte(holo * (1.05 + intensity * 0.3) + beam * 255);
      }
    }
    this.workCtx.putImageData(img, 0, 0);
    outCtx.drawImage(this.workCanvas, 0, 0, w, h);

    // Laser scan bar & hand projection
    const barY = (scanY / wh) * h;
    outCtx.save();
    outCtx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
    outCtx.lineWidth = 2;
    outCtx.beginPath();
    outCtx.moveTo(0, barY);
    outCtx.lineTo(w, barY);
    outCtx.stroke();

    for (const hand of hands) {
      this.drawSkeletonOverlay(outCtx, w, h, [hand], '#38bdf8');
    }
    outCtx.restore();
  }

  // 23. Lightning Arcs
  private renderLightningArcs(
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hands: HandTrackData[],
    intensity: number,
    radius: number,
    speed: number,
    timeSec: number
  ): void {
    const hand = hands[0];
    if (!hand) return;

    const jitterSeed = Math.floor(timeSec * (18 + speed * 30));
    const drawBolt = (a: Point2D, b: Point2D, color: string, coreWidth: number) => {
      const segs = 14;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 4) return;
      const nx = -dy / len;
      const ny = dx / len;
      const disp = Math.min(54, len * (0.18 + radius * 0.22));

      outCtx.save();
      outCtx.globalCompositeOperation = 'lighter';
      outCtx.beginPath();
      outCtx.moveTo(a.x, a.y);
      for (let i = 1; i < segs; i++) {
        const t = i / segs;
        const env = Math.sin(t * Math.PI);
        const rnd = Math.sin(jitterSeed * 91.7 + i * 37.3 + a.x * 0.1) * 0.5;
        const ox = a.x + dx * t + nx * rnd * disp * env;
        const oy = a.y + dy * t + ny * rnd * disp * env;
        outCtx.lineTo(ox, oy);
      }
      outCtx.lineTo(b.x, b.y);

      outCtx.strokeStyle = color;
      outCtx.lineWidth = coreWidth * 4.5;
      outCtx.globalAlpha = 0.5 + intensity * 0.35;
      outCtx.stroke();

      outCtx.strokeStyle = '#f8fafc';
      outCtx.lineWidth = coreWidth * 1.25;
      outCtx.globalAlpha = 0.98;
      outCtx.stroke();
      outCtx.restore();
    };

    const tips = hand.fingertips.map((p) => ({ x: p.x * w, y: p.y * h }));
    const palm = { x: hand.palmCenter.x * w, y: hand.palmCenter.y * h };

    // Primary thumb-index discharge
    drawBolt(tips[0], tips[1], '#22d3ee', 2.2);
    if (hand.gesture === 'open_palm' || hand.gesture === 'spread') {
      for (let i = 1; i < tips.length - 1; i++) {
        drawBolt(tips[i], tips[i + 1], '#38bdf8', 1.6);
      }
      drawBolt(palm, tips[2], '#f59e0b', 1.5);
    } else if (hand.isPinching) {
      drawBolt(tips[0], tips[1], '#f59e0b', 2.8);
    }
  }

  // 24. Depth Bokeh Spotlight
  private renderDepthBokeh(
    src: HTMLCanvasElement,
    outCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hand: HandTrackData | null,
    intensity: number,
    radius: number
  ): void {
    // Fast downsampled blur pass on blurCanvas
    this.blurCtx.save();
    this.blurCtx.filter = `blur(${Math.round(3 + intensity * 8)}px)`;
    this.blurCtx.drawImage(src, 0, 0, this.blurCanvas.width, this.blurCanvas.height);
    this.blurCtx.restore();

    // Draw blurred background
    outCtx.drawImage(this.blurCanvas, 0, 0, w, h);
    outCtx.fillStyle = `rgba(6, 10, 18, ${0.22 + intensity * 0.25})`;
    outCtx.fillRect(0, 0, w, h);

    // Draw razor-sharp focal spotlight locked onto the tracked hand
    const focus = this.getHandFocus(hand);
    const fx = focus.x * w;
    const fy = focus.y * h;
    const spotR = 90 + radius * 165;

    outCtx.save();
    outCtx.beginPath();
    outCtx.arc(fx, fy, spotR, 0, Math.PI * 2);
    outCtx.clip();
    outCtx.drawImage(src, 0, 0, w, h);
    outCtx.restore();

    // Soft feathered optical rim
    const grad = outCtx.createRadialGradient(fx, fy, spotR * 0.72, fx, fy, spotR);
    grad.addColorStop(0, 'rgba(9, 11, 16, 0)');
    grad.addColorStop(1, 'rgba(9, 11, 16, 0.55)');
    outCtx.save();
    outCtx.fillStyle = grad;
    outCtx.beginPath();
    outCtx.arc(fx, fy, spotR, 0, Math.PI * 2);
    outCtx.fill();

    outCtx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    outCtx.lineWidth = 1;
    outCtx.beginPath();
    outCtx.arc(fx, fy, spotR, 0, Math.PI * 2);
    outCtx.stroke();
    outCtx.restore();
  }

  private drawSkeletonOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    hands: HandTrackData[],
    color = '#22d3ee'
  ): void {
    ctx.save();
    for (const hand of hands) {
      const pts = hand.landmarks.map((l) => ({ x: l.x * w, y: l.y * h }));
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.beginPath();
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
        ctx.stroke();
      }
      for (let i = 0; i < pts.length; i++) {
        const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        ctx.fillStyle = isTip ? '#f59e0b' : '#f8fafc';
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, isTip ? 3.5 : 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
