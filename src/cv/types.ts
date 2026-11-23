export interface Point2D {
  x: number;
  y: number;
}

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
}

export type GestureId =
  | 'open_palm'
  | 'pinch'
  | 'fist'
  | 'point'
  | 'peace'
  | 'thumbs_up'
  | 'spread'
  | 'unknown';

export type DemoGestureMode = 'auto' | Exclude<GestureId, 'unknown'>;

export type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';

export interface FingerState {
  extended: boolean;
  curl: number; // 0 = straight, 1 = fully curled
}

export interface HandBoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface HandTrackData {
  id: number;
  handedness: 'Left' | 'Right';
  landmarks: NormalizedLandmark[];
  palmCenter: Point2D;
  palmSize: number;
  palmAngleDeg: number;
  pinchPoint: Point2D;
  pinchDistance: number; // normalized by palmSize
  isPinching: boolean;
  indexTip: Point2D;
  thumbTip: Point2D;
  fingertips: Point2D[];
  fingers: Record<FingerName, FingerState>;
  extendedCount: number;
  spreadScore: number; // 0..1
  velocity: {
    vx: number;
    vy: number;
    speed: number;
  };
  boundingBox: HandBoundingBox;
  gesture: GestureId;
  gestureLabel: string;
  confidence: number;
}

export type FilterCategory = 'optical' | 'spatial' | 'particles' | 'ar';

export type FilterId =
  // Optical & Spectral (6)
  | 'prism_chromatic'
  | 'thermal_infrared'
  | 'night_vision'
  | 'sobel_edge'
  | 'halftone_blueprint'
  | 'solarize_negative'
  // Spatial & Geometric (6)
  | 'gravitational_lens'
  | 'kaleidoscope_mirror'
  | 'liquid_ripple'
  | 'mosaic_pixelize'
  | 'slit_scan_echo'
  | 'crt_glitch'
  // Particle & Physics (6)
  | 'ember_vortex'
  | 'magnetic_field'
  | 'quantum_constellation'
  | 'bioluminescent_trails'
  | 'shockwave_pulse'
  | 'ascii_matrix'
  // Hand-Interactive AR & Telemetry (6)
  | 'kinetic_wireframe'
  | 'air_canvas'
  | 'pinch_zoom_loupe'
  | 'hologram_scan'
  | 'lightning_arcs'
  | 'depth_bokeh';

export interface FilterParams {
  intensity: number; // 0..100
  radius: number; // 0..100
  speed: number; // 0..100
}

export interface FilterDefinition {
  id: FilterId;
  name: string;
  category: FilterCategory;
  categoryLabel: string;
  description: string;
  gestureHint: string;
  defaultParams: FilterParams;
}

export type InputSourceMode = 'demo' | 'webcam';
export type DemoSceneId = 'optical_desk' | 'atrium';

export interface CapturedFrame {
  id: string;
  dataUrl: string;
  filterName: string;
  gestureLabel: string;
  timestamp: string;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  hue: number;
}

export interface TrailPoint {
  x: number;
  y: number;
  age: number;
  fingerIdx: number;
}

export interface AirStrokePoint {
  x: number;
  y: number;
  width: number;
}

export interface AirStroke {
  points: AirStrokePoint[];
  color: string;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}
