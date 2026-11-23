import React from 'react';
import {
  Camera,
  Eraser,
  FlipHorizontal2,
  Hand,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { FilterDefinition, HandTrackData, InputSourceMode } from '../cv/types';

interface ViewportStageProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  activeFilter: FilterDefinition;
  inputMode: InputSourceMode;
  fps: number;
  frameTimeMs: number;
  primaryHand: HandTrackData | null;
  showSkeleton: boolean;
  mirrorFeed: boolean;
  gestureShortcuts: boolean;
  cameraError: string | null;
  airStrokeCount: number;
  onToggleSkeleton: () => void;
  onToggleMirror: () => void;
  onToggleGestureShortcuts: () => void;
  onCaptureFrame: () => void;
  onClearAirCanvas: () => void;
  onResetParams: () => void;
  onDismissError: () => void;
  onPointerMove: (nx: number, ny: number) => void;
  onPointerLeave: () => void;
  onPointerDown: (nx: number, ny: number) => void;
  onPointerUp: () => void;
}

export const ViewportStage: React.FC<ViewportStageProps> = ({
  canvasRef,
  activeFilter,
  inputMode,
  fps,
  frameTimeMs,
  primaryHand,
  showSkeleton,
  mirrorFeed,
  gestureShortcuts,
  cameraError,
  airStrokeCount,
  onToggleSkeleton,
  onToggleMirror,
  onToggleGestureShortcuts,
  onCaptureFrame,
  onClearAirCanvas,
  onResetParams,
  onDismissError,
  onPointerMove,
  onPointerLeave,
  onPointerDown,
  onPointerUp,
}) => {
  const getNormalizedCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { nx, ny };
  };

  return (
    <main className="order-1 lg:order-2 flex-1 min-w-0 flex flex-col bg-[#090B10] lg:h-full overflow-hidden">
      {/* Stage Canvas Area */}
      <div className="flex-1 min-h-[260px] p-4 flex flex-col items-center justify-center relative">
        <div className="relative w-full max-w-[1040px] aspect-video bg-[#05070B] border border-[#1E2533] rounded-lg overflow-hidden">
          <canvas
            ref={canvasRef}
            data-testid="cv-viewport-canvas"
            width={960}
            height={540}
            onPointerMove={(e) => {
              const { nx, ny } = getNormalizedCoords(e);
              onPointerMove(nx, ny);
            }}
            onPointerDown={(e) => {
              const { nx, ny } = getNormalizedCoords(e);
              onPointerDown(nx, ny);
            }}
            onPointerUp={onPointerUp}
            onPointerLeave={() => {
              onPointerUp();
              onPointerLeave();
            }}
            className="w-full h-full block cursor-crosshair touch-none"
          />

          {/* Top-Left Optical Filter Readout */}
          <div className="absolute top-3 left-3 pointer-events-none bg-[#090B10]/85 border border-[#1E2533] rounded px-3 py-1.5 backdrop-blur-sm">
            <div className="text-xs font-semibold text-slate-100 whitespace-nowrap">
              {activeFilter.name}
            </div>
            <div className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
              {activeFilter.categoryLabel} · {inputMode === 'webcam' ? 'Live Camera' : 'Demo Rig'}
            </div>
          </div>

          {/* Top-Right Live Telemetry HUD */}
          <div className="absolute top-3 right-3 pointer-events-none bg-[#090B10]/85 border border-[#1E2533] rounded px-3 py-1.5 backdrop-blur-sm text-right">
            <div
              data-testid="hud-gesture-label"
              className="text-xs font-semibold text-cyan-300 font-mono tabular-nums whitespace-nowrap"
            >
              {primaryHand
                ? `${primaryHand.handedness} · ${primaryHand.gestureLabel}`
                : 'No Hand Detected'}
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums whitespace-nowrap">
              {fps} FPS · {frameTimeMs.toFixed(1)} ms
            </div>
          </div>

          {/* Interactive Hint Bottom-Left */}
          {inputMode === 'demo' && (
            <div className="hidden sm:block absolute bottom-3 left-3 pointer-events-none bg-[#090B10]/80 border border-[#1E2533] rounded px-2.5 py-1 text-[11px] text-slate-300">
              Move pointer across stage to steer hand rig
            </div>
          )}

          {/* Camera Error Notice */}
          {cameraError && (
            <div
              role="alert"
              className="absolute inset-x-4 bottom-4 bg-[#161B26]/95 border border-amber-500/50 rounded-md p-3 flex items-center justify-between gap-4"
            >
              <p className="text-xs text-amber-200">{cameraError}</p>
              <button
                type="button"
                onClick={onDismissError}
                className="px-3 py-1.5 text-xs font-medium bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 rounded whitespace-nowrap shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Stage Action Bar */}
      <div className="px-4 py-2.5 border-t border-[#1E2533] bg-[#0B0E15] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onCaptureFrame}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Capture Frame</span>
          </button>

          <button
            type="button"
            aria-pressed={showSkeleton}
            onClick={onToggleSkeleton}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showSkeleton
                ? 'bg-[#161E2E] border-cyan-500/50 text-cyan-300'
                : 'bg-[#11151E] border-[#1E2533] text-slate-300 hover:text-slate-100'
            }`}
          >
            <Hand className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Skeleton</span>
          </button>

          <button
            type="button"
            aria-pressed={mirrorFeed}
            onClick={onToggleMirror}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mirrorFeed
                ? 'bg-[#161E2E] border-cyan-500/50 text-cyan-300'
                : 'bg-[#11151E] border-[#1E2533] text-slate-300 hover:text-slate-100'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Mirror</span>
          </button>

          <button
            type="button"
            aria-pressed={gestureShortcuts}
            onClick={onToggleGestureShortcuts}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              gestureShortcuts
                ? 'bg-[#161E2E] border-amber-500/50 text-amber-300'
                : 'bg-[#11151E] border-[#1E2533] text-slate-300 hover:text-slate-100'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Gesture Control</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {(activeFilter.id === 'air_canvas' || airStrokeCount > 0) && (
            <button
              type="button"
              onClick={onClearAirCanvas}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-[#1E2533] bg-[#11151E] text-slate-300 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear Canvas</span>
            </button>
          )}
          <button
            type="button"
            onClick={onResetParams}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-[#1E2533] bg-[#11151E] text-slate-300 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </main>
  );
};
