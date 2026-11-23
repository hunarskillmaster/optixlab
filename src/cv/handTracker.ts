import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { NormalizedLandmark } from './types';

export interface RawHandDetection {
  landmarks: NormalizedLandmark[];
  handedness: 'Left' | 'Right';
}

const LOCAL_WASM_PATH = '/mediapipe/wasm';
const LOCAL_MODEL_PATH = '/mediapipe/hand_landmarker.task';
const CDN_MODEL_PATH =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class HandTrackerService {
  private landmarker: HandLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private lastVideoTime = -1;

  async init(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_PATH);

      // Check if local model exists; otherwise fall back to official Google MediaPipe GCS URL
      let modelAssetPath = CDN_MODEL_PATH;
      try {
        const res = await fetch(LOCAL_MODEL_PATH, { method: 'HEAD' });
        if (res.ok) {
          modelAssetPath = LOCAL_MODEL_PATH;
        }
      } catch {
        modelAssetPath = CDN_MODEL_PATH;
      }

      try {
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      } catch {
        // Fallback to CPU delegate if WebGL delegate isn't supported
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      }
    })();

    return this.initPromise;
  }

  detectVideoFrame(video: HTMLVideoElement, nowMs: number): RawHandDetection[] {
    if (!this.landmarker || video.readyState < 2 || video.videoWidth === 0) {
      return [];
    }
    if (video.currentTime === this.lastVideoTime) {
      return [];
    }
    this.lastVideoTime = video.currentTime;

    const result = this.landmarker.detectForVideo(video, nowMs);
    if (!result.landmarks || result.landmarks.length === 0) {
      return [];
    }

    return result.landmarks.map((lms, idx) => {
      const rawSide = result.handednesses?.[idx]?.[0]?.categoryName;
      const handedness: 'Left' | 'Right' = rawSide === 'Left' ? 'Left' : 'Right';
      return {
        handedness,
        landmarks: lms.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      };
    });
  }

  dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.initPromise = null;
  }
}
