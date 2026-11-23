import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FilterSidebar } from './components/FilterSidebar';
import { InspectorPanel } from './components/InspectorPanel';
import { TopBar, type WorkspaceFocusSection } from './components/TopBar';
import { ViewportStage } from './components/ViewportStage';
import { drawStudioHandSilhouette, generateDemoHandLandmarks } from './cv/demoHand';
import { EFFECTS_CATALOG, getFilterById } from './cv/effectsCatalog';
import { FilterEngine } from './cv/filterEngine';
import { analyzeHandLandmarks, smoothLandmarks } from './cv/gestures';
import { HandTrackerService } from './cv/handTracker';
import type {
  CapturedFrame,
  DemoGestureMode,
  DemoSceneId,
  FilterCategory,
  FilterId,
  FilterParams,
  HandTrackData,
  InputSourceMode,
  NormalizedLandmark,
  Point2D,
} from './cv/types';

const DEMO_SCENES: Record<DemoSceneId, string> = {
  optical_desk: '/src/assets/images/studio_optical_desk_1795450658463.jpg',
  atrium: '/src/assets/images/architectural_atrium_scene_1795450658737.jpg',
};

export default function App() {
  const [inputMode, setInputMode] = useState<InputSourceMode>('demo');
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [demoScene, setDemoScene] = useState<DemoSceneId>('optical_desk');
  const [demoGestureMode, setDemoGestureMode] = useState<DemoGestureMode>('auto');

  const [selectedFilterId, setSelectedFilterId] = useState<FilterId>('prism_chromatic');
  const [activeCategory, setActiveCategory] = useState<'all' | FilterCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [params, setParams] = useState<FilterParams>(() => ({
    ...getFilterById('prism_chromatic').defaultParams,
  }));

  const [showSkeleton, setShowSkeleton] = useState(true);
  const [mirrorFeed, setMirrorFeed] = useState(true);
  const [gestureShortcuts, setGestureShortcuts] = useState(false);

  const [fps, setFps] = useState(60);
  const [frameTimeMs, setFrameTimeMs] = useState(4.2);
  const [primaryHand, setPrimaryHand] = useState<HandTrackData | null>(null);
  const [captures, setCaptures] = useState<CapturedFrame[]>([]);
  const [airStrokeCount, setAirStrokeCount] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<HandTrackerService | null>(null);
  const engineRef = useRef<FilterEngine | null>(null);
  const sceneImagesRef = useRef<Partial<Record<DemoSceneId, HTMLImageElement>>>({});

  // Mutable refs for 60Hz render loop without tearing down rAF
  const stateRef = useRef({
    inputMode,
    demoScene,
    demoGestureMode,
    selectedFilterId,
    params,
    showSkeleton,
    mirrorFeed,
    gestureShortcuts,
  });
  stateRef.current = {
    inputMode,
    demoScene,
    demoGestureMode,
    selectedFilterId,
    params,
    showSkeleton,
    mirrorFeed,
    gestureShortcuts,
  };

  const pointerRef = useRef<Point2D | null>(null);
  const pointerDownRef = useRef(false);
  const prevLandmarksRef = useRef<NormalizedLandmark[][]>([]);
  const prevPalmRef = useRef<(Point2D | null)[]>([null, null]);
  const lastShortcutTimeRef = useRef(0);
  const prevGestureForShortcutRef = useRef<string>('unknown');

  const activeFilter = useMemo(() => getFilterById(selectedFilterId), [selectedFilterId]);

  const filteredEffects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return EFFECTS_CATALOG.filter((effect) => {
      const catMatch = activeCategory === 'all' || effect.category === activeCategory;
      const textMatch =
        q.length === 0 ||
        effect.name.toLowerCase().includes(q) ||
        effect.description.toLowerCase().includes(q) ||
        effect.categoryLabel.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [activeCategory, searchQuery]);

  const handleSelectFilter = useCallback((id: FilterId) => {
    const def = getFilterById(id);
    setSelectedFilterId(id);
    setParams({ ...def.defaultParams });
  }, []);

  const handleResetParams = useCallback(() => {
    const def = getFilterById(stateRef.current.selectedFilterId);
    setParams({ ...def.defaultParams });
  }, []);

  const handleCaptureFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const filter = getFilterById(stateRef.current.selectedFilterId);
    const now = new Date();
    const timestamp = now.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const entry: CapturedFrame = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dataUrl,
      filterName: filter.name,
      gestureLabel: primaryHand?.gestureLabel ?? 'No Hand',
      timestamp,
    };
    setCaptures((prev) => [entry, ...prev].slice(0, 12));
  }, [primaryHand]);

  const captureRef = useRef(handleCaptureFrame);
  captureRef.current = handleCaptureFrame;

  const stopWebcam = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setInputMode('demo');
  }, []);

  const startWebcam = useCallback(async () => {
    setCameraError(null);
    setCameraLoading(true);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera API is unavailable in this browser context.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      });

      if (!videoRef.current) {
        const video = document.createElement('video');
        video.playsInline = true;
        video.muted = true;
        videoRef.current = video;
      }
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      streamRef.current = stream;

      if (!trackerRef.current) {
        trackerRef.current = new HandTrackerService();
      }
      await trackerRef.current.init();
      prevLandmarksRef.current = [];
      prevPalmRef.current = [null, null];
      setInputMode('webcam');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to access webcam. Continuing in Demo Rig mode.';
      setCameraError(
        `Camera unavailable (${msg}). Using interactive Demo Hand Rig instead.`
      );
      stopWebcam();
    } finally {
      setCameraLoading(false);
    }
  }, [stopWebcam]);

  const handleToggleInputMode = useCallback(() => {
    if (inputMode === 'webcam') {
      stopWebcam();
    } else {
      void startWebcam();
    }
  }, [inputMode, startWebcam, stopWebcam]);

  // Preload studio calibration scene images
  useEffect(() => {
    (Object.keys(DEMO_SCENES) as DemoSceneId[]).forEach((key) => {
      const img = new Image();
      img.src = DEMO_SCENES[key];
      img.onload = () => {
        sceneImagesRef.current[key] = img;
      };
    });

    return () => {
      stopWebcam();
      trackerRef.current?.dispose();
    };
  }, [stopWebcam]);

  // Main 60Hz CV + Filter Engine loop
  useEffect(() => {
    if (!engineRef.current) {
      engineRef.current = new FilterEngine();
    }
    if (!sourceCanvasRef.current) {
      const sc = document.createElement('canvas');
      sc.width = 960;
      sc.height = 540;
      sourceCanvasRef.current = sc;
    }

    let rafId = 0;
    let timerId: number | null = null;
    let disposed = false;
    let lastTime = performance.now();
    let fpsCounter = 0;
    let fpsTimer = lastTime;
    let hudTimer = lastTime;

    const scheduleNext = (delayMs = 0) => {
      if (disposed) return;
      if (delayMs > 0) {
        timerId = window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(tick);
        }, delayMs);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    const tick = (nowMs: number) => {
      if (disposed) return;

      const canvas = canvasRef.current;
      const srcCanvas = sourceCanvasRef.current;
      const engine = engineRef.current;
      if (!canvas || !srcCanvas || !engine) {
        scheduleNext();
        return;
      }

      const outCtx = canvas.getContext('2d');
      const srcCtx = srcCanvas.getContext('2d');
      if (!outCtx || !srcCtx) {
        scheduleNext();
        return;
      }

      const dtSec = Math.max(0.004, Math.min(0.08, (nowMs - lastTime) / 1000));
      lastTime = nowMs;
      const timeSec = nowMs / 1000;

      const cur = stateRef.current;
      const w = canvas.width;
      const h = canvas.height;
      const frameStart = performance.now();

      let trackedHands: HandTrackData[] = [];

      if (
        cur.inputMode === 'webcam' &&
        videoRef.current &&
        videoRef.current.readyState >= 2
      ) {
        const video = videoRef.current;
        srcCtx.save();
        if (cur.mirrorFeed) {
          srcCtx.translate(w, 0);
          srcCtx.scale(-1, 1);
        }
        srcCtx.drawImage(video, 0, 0, w, h);
        srcCtx.restore();

        const rawHands = trackerRef.current?.detectVideoFrame(video, nowMs) ?? [];
        trackedHands = rawHands.map((rh, idx) => {
          const oriented = cur.mirrorFeed
            ? rh.landmarks.map((l) => ({ x: 1 - l.x, y: l.y, z: l.z }))
            : rh.landmarks;
          const smoothed = smoothLandmarks(prevLandmarksRef.current[idx] ?? null, oriented, 0.58);
          prevLandmarksRef.current[idx] = smoothed;
          const analyzed = analyzeHandLandmarks(
            smoothed,
            rh.handedness,
            prevPalmRef.current[idx] ?? null,
            dtSec,
            idx
          );
          prevPalmRef.current[idx] = analyzed.palmCenter;
          return analyzed;
        });
      } else {
        // Draw studio backdrop
        const sceneImg = sceneImagesRef.current[cur.demoScene];
        if (sceneImg && sceneImg.complete && sceneImg.naturalWidth > 0) {
          srcCtx.save();
          if (cur.mirrorFeed) {
            srcCtx.translate(w, 0);
            srcCtx.scale(-1, 1);
          }
          srcCtx.drawImage(sceneImg, 0, 0, w, h);
          srcCtx.restore();
        } else {
          // Crisp fallback gradient grid before image finishes decoding
          const grad = srcCtx.createLinearGradient(0, 0, w, h);
          grad.addColorStop(0, '#0f172a');
          grad.addColorStop(1, '#1e293b');
          srcCtx.fillStyle = grad;
          srcCtx.fillRect(0, 0, w, h);
        }

        // Synthesize articulated 21-keypoint hand rig
        const effectivePose: DemoGestureMode =
          pointerDownRef.current && cur.selectedFilterId === 'air_canvas'
            ? 'pinch'
            : cur.demoGestureMode;
        const { landmarks } = generateDemoHandLandmarks(
          timeSec,
          effectivePose,
          pointerRef.current,
          w / h
        );
        const smoothed = smoothLandmarks(prevLandmarksRef.current[0] ?? null, landmarks, 0.72);
        prevLandmarksRef.current[0] = smoothed;

        drawStudioHandSilhouette(srcCtx, smoothed, w, h);
        const analyzed = analyzeHandLandmarks(
          smoothed,
          'Right',
          prevPalmRef.current[0] ?? null,
          dtSec,
          0
        );
        prevPalmRef.current[0] = analyzed.palmCenter;
        trackedHands = [analyzed];
      }

      // Render active visual effect
      engine.renderFrame({
        sourceCanvas: srcCanvas,
        outCtx,
        width: w,
        height: h,
        filterId: cur.selectedFilterId,
        params: cur.params,
        hands: trackedHands,
        showSkeleton: cur.showSkeleton,
        timeSec,
        dtSec,
      });

      const renderMs = performance.now() - frameStart;

      // Optional Gesture Shortcuts (Peace -> next filter, Thumbs Up -> snapshot)
      const mainHand = trackedHands[0] ?? null;
      if (cur.gestureShortcuts && mainHand) {
        if (
          mainHand.gesture !== prevGestureForShortcutRef.current &&
          nowMs - lastShortcutTimeRef.current > 1400
        ) {
          if (mainHand.gesture === 'peace') {
            lastShortcutTimeRef.current = nowMs;
            const currentIdx = EFFECTS_CATALOG.findIndex((f) => f.id === cur.selectedFilterId);
            const next = EFFECTS_CATALOG[(currentIdx + 1) % EFFECTS_CATALOG.length];
            setSelectedFilterId(next.id);
            setParams({ ...next.defaultParams });
          } else if (mainHand.gesture === 'thumbs_up') {
            lastShortcutTimeRef.current = nowMs;
            captureRef.current();
          }
        }
        prevGestureForShortcutRef.current = mainHand.gesture;
      }

      fpsCounter++;
      if (nowMs - fpsTimer >= 500) {
        const computedFps = Math.round((fpsCounter * 1000) / (nowMs - fpsTimer));
        setFps(computedFps);
        fpsCounter = 0;
        fpsTimer = nowMs;
      }

      if (nowMs - hudTimer >= 85) {
        setFrameTimeMs(renderMs);
        setPrimaryHand(mainHand);
        setAirStrokeCount(engine.getAirStrokeCount());
        hudTimer = nowMs;
      }

      // Yield briefly when CPU-only pixel shaders take >24ms so UI/compositor never starves
      scheduleNext(renderMs > 24 ? 16 : 0);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  const handleSelectSection = useCallback((section: WorkspaceFocusSection) => {
    const idMap: Record<WorkspaceFocusSection, string> = {
      effects: 'section-effects',
      gestures: 'section-gestures',
      calibration: 'section-calibration',
      captures: 'section-captures',
    };
    const el = document.getElementById(idMap[section]);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const handleDownloadCapture = useCallback((cap: CapturedFrame) => {
    const a = document.createElement('a');
    a.href = cap.dataUrl;
    a.download = `optixlab-${cap.filterName.toLowerCase().replace(/\s+/g, '-')}.png`;
    a.click();
  }, []);

  return (
    <div id="top" className="min-h-screen lg:h-screen flex flex-col bg-[#090B10] text-slate-100 lg:overflow-hidden">
      <TopBar
        inputMode={inputMode}
        cameraLoading={cameraLoading}
        onToggleInputMode={handleToggleInputMode}
        onSelectSection={handleSelectSection}
      />

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <FilterSidebar
          filters={filteredEffects}
          totalCount={EFFECTS_CATALOG.length}
          selectedFilterId={selectedFilterId}
          activeCategory={activeCategory}
          searchQuery={searchQuery}
          inputMode={inputMode}
          demoGestureMode={demoGestureMode}
          demoScene={demoScene}
          onSelectFilter={handleSelectFilter}
          onSelectCategory={setActiveCategory}
          onSearchChange={setSearchQuery}
          onChangeDemoGesture={setDemoGestureMode}
          onChangeDemoScene={setDemoScene}
        />

        <ViewportStage
          canvasRef={canvasRef}
          activeFilter={activeFilter}
          inputMode={inputMode}
          fps={fps}
          frameTimeMs={frameTimeMs}
          primaryHand={primaryHand}
          showSkeleton={showSkeleton}
          mirrorFeed={mirrorFeed}
          gestureShortcuts={gestureShortcuts}
          cameraError={cameraError}
          airStrokeCount={airStrokeCount}
          onToggleSkeleton={() => setShowSkeleton((s) => !s)}
          onToggleMirror={() => setMirrorFeed((m) => !m)}
          onToggleGestureShortcuts={() => setGestureShortcuts((g) => !g)}
          onCaptureFrame={handleCaptureFrame}
          onClearAirCanvas={() => {
            engineRef.current?.clearAirCanvas();
            setAirStrokeCount(0);
          }}
          onResetParams={handleResetParams}
          onDismissError={() => setCameraError(null)}
          onPointerMove={(nx, ny) => {
            pointerRef.current = { x: nx, y: ny };
          }}
          onPointerLeave={() => {
            pointerRef.current = null;
          }}
          onPointerDown={(nx, ny) => {
            pointerRef.current = { x: nx, y: ny };
            pointerDownRef.current = true;
          }}
          onPointerUp={() => {
            pointerDownRef.current = false;
          }}
        />

        <InspectorPanel
          activeFilter={activeFilter}
          params={params}
          primaryHand={primaryHand}
          captures={captures}
          gestureShortcuts={gestureShortcuts}
          onChangeParam={(key, value) =>
            setParams((prev) => ({ ...prev, [key]: value }))
          }
          onDownloadCapture={handleDownloadCapture}
          onDeleteCapture={(id) =>
            setCaptures((prev) => prev.filter((c) => c.id !== id))
          }
        />
      </div>
    </div>
  );
}
