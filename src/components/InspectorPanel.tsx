import React from 'react';
import { Download, Trash2 } from 'lucide-react';
import { HAND_CONNECTIONS } from '../cv/gestures';
import type {
  CapturedFrame,
  FilterDefinition,
  FilterParams,
  FingerName,
  HandTrackData,
} from '../cv/types';

interface InspectorPanelProps {
  activeFilter: FilterDefinition;
  params: FilterParams;
  primaryHand: HandTrackData | null;
  captures: CapturedFrame[];
  gestureShortcuts: boolean;
  onChangeParam: (key: keyof FilterParams, value: number) => void;
  onDownloadCapture: (capture: CapturedFrame) => void;
  onDeleteCapture: (id: string) => void;
}

const FINGER_LIST: { key: FingerName; label: string }[] = [
  { key: 'thumb', label: 'Thumb' },
  { key: 'index', label: 'Index' },
  { key: 'middle', label: 'Middle' },
  { key: 'ring', label: 'Ring' },
  { key: 'pinky', label: 'Pinky' },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  activeFilter,
  params,
  primaryHand,
  captures,
  gestureShortcuts,
  onChangeParam,
  onDownloadCapture,
  onDeleteCapture,
}) => {
  return (
    <aside
      aria-label="Hand telemetry, parameters, and captures"
      className="order-3 w-full lg:w-[320px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#1E2533] bg-[#0D1018] flex flex-col lg:h-full overflow-y-auto cv-scroll"
    >
      {/* Section 1: Hand Telemetry & 21-Keypoint Rig */}
      <section id="section-gestures" className="p-4 border-b border-[#1E2533] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            Hand Telemetry
          </h2>
          <span className="text-xs font-mono text-cyan-400 tabular-nums">
            {primaryHand ? `${Math.round(primaryHand.confidence * 100)}% conf` : 'Idle'}
          </span>
        </div>

        <div className="grid grid-cols-[104px_1fr] gap-3 items-center">
          {/* Mini 21-point SVG Hand Rig */}
          <div className="w-[104px] h-[104px] bg-[#090B10] border border-[#1E2533] rounded-md flex items-center justify-center">
            <svg
              viewBox="0 0 100 100"
              className="w-full h-full"
              aria-label="Live hand landmark diagram"
            >
              {primaryHand ? (
                <>
                  {HAND_CONNECTIONS.map(([a, b], idx) => {
                    const pa = primaryHand.landmarks[a];
                    const pb = primaryHand.landmarks[b];
                    // Normalize landmarks into 100x100 SVG box around bounding box
                    const bb = primaryHand.boundingBox;
                    const scale = 72 / Math.max(0.12, Math.max(bb.width, bb.height));
                    const cx = (bb.minX + bb.maxX) * 0.5;
                    const cy = (bb.minY + bb.maxY) * 0.5;
                    const x1 = 50 + (pa.x - cx) * scale;
                    const y1 = 50 + (pa.y - cy) * scale;
                    const x2 = 50 + (pb.x - cx) * scale;
                    const y2 = 50 + (pb.y - cy) * scale;
                    return (
                      <line
                        key={idx}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#22d3ee"
                        strokeWidth="1.5"
                      />
                    );
                  })}
                  {primaryHand.landmarks.map((lm, i) => {
                    const bb = primaryHand.boundingBox;
                    const scale = 72 / Math.max(0.12, Math.max(bb.width, bb.height));
                    const cx = (bb.minX + bb.maxX) * 0.5;
                    const cy = (bb.minY + bb.maxY) * 0.5;
                    const x = 50 + (lm.x - cx) * scale;
                    const y = 50 + (lm.y - cy) * scale;
                    const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
                    return (
                      <circle
                        key={i}
                        cx={x}
                        cy={y}
                        r={isTip ? 2.6 : 1.7}
                        fill={isTip ? '#f59e0b' : '#f8fafc'}
                      />
                    );
                  })}
                </>
              ) : (
                <text
                  x="50"
                  y="54"
                  textAnchor="middle"
                  className="fill-slate-500 text-[9px] font-mono"
                >
                  NO HAND
                </text>
              )}
            </svg>
          </div>

          {/* Tabular Numeric Metrics */}
          <dl className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Gesture</dt>
              <dd className="font-mono text-slate-100 font-medium">
                {primaryHand ? primaryHand.gestureLabel : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Pinch Gap</dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {primaryHand ? primaryHand.pinchDistance.toFixed(2) : '0.00'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Palm Tilt</dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {primaryHand ? `${Math.round(primaryHand.palmAngleDeg)}°` : '0°'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Extended</dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {primaryHand ? `${primaryHand.extendedCount} / 5` : '0 / 5'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Finger Extension Bars */}
        <div className="space-y-1.5 pt-1">
          {FINGER_LIST.map(({ key, label }) => {
            const state = primaryHand?.fingers[key];
            const extensionPct = state ? Math.round((1 - state.curl) * 100) : 0;
            return (
              <div key={key} className="grid grid-cols-[54px_1fr_34px] items-center gap-2 text-[11px]">
                <span className="text-slate-400">{label}</span>
                <div className="h-1.5 bg-[#131824] rounded-sm overflow-hidden border border-[#1E2533]">
                  <div
                    className={`h-full transition-all duration-75 ${
                      state?.extended ? 'bg-cyan-400' : 'bg-slate-600'
                    }`}
                    style={{ width: `${extensionPct}%` }}
                  />
                </div>
                <span className="font-mono text-right text-slate-400 tabular-nums">
                  {extensionPct}%
                </span>
              </div>
            );
          })}
        </div>

        {gestureShortcuts && (
          <p className="text-[11px] text-amber-300/90 pt-1">
            Shortcuts active: Peace cycles to next filter · Thumbs Up captures a frame.
          </p>
        )}
      </section>

      {/* Section 2: Filter Parameters & Calibration */}
      <section id="section-calibration" className="p-4 border-b border-[#1E2533] space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            Effect Calibration
          </h2>
          <span className="text-xs font-mono text-slate-400">
            {activeFilter.categoryLabel}
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          {activeFilter.gestureHint}
        </p>

        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="param-intensity" className="text-slate-300">
                Intensity
              </label>
              <span className="font-mono text-cyan-300 tabular-nums">
                {params.intensity}%
              </span>
            </div>
            <input
              id="param-intensity"
              type="range"
              min={0}
              max={100}
              value={params.intensity}
              onChange={(e) => onChangeParam('intensity', Number(e.target.value))}
              className="cv-slider"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="param-radius" className="text-slate-300">
                Radius / Scale
              </label>
              <span className="font-mono text-cyan-300 tabular-nums">
                {params.radius}%
              </span>
            </div>
            <input
              id="param-radius"
              type="range"
              min={0}
              max={100}
              value={params.radius}
              onChange={(e) => onChangeParam('radius', Number(e.target.value))}
              className="cv-slider"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="param-speed" className="text-slate-300">
                Reactivity / Speed
              </label>
              <span className="font-mono text-cyan-300 tabular-nums">
                {params.speed}%
              </span>
            </div>
            <input
              id="param-speed"
              type="range"
              min={0}
              max={100}
              value={params.speed}
              onChange={(e) => onChangeParam('speed', Number(e.target.value))}
              className="cv-slider"
            />
          </div>
        </div>
      </section>

      {/* Section 3: Session Captures */}
      <section id="section-captures" className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            Session Captures
          </h2>
          <span
            data-testid="captures-count"
            className="text-xs font-mono text-slate-400 tabular-nums"
          >
            {captures.length}
          </span>
        </div>

        {captures.length === 0 ? (
          <p className="text-xs text-slate-400 py-3">
            Capture a frame from the stage bar to save filtered snapshots here.
          </p>
        ) : (
          <div className="space-y-2.5">
            {captures.map((cap) => (
              <div
                key={cap.id}
                className="border border-[#1E2533] bg-[#11151E] rounded-md overflow-hidden"
              >
                <img
                  src={cap.dataUrl}
                  alt={`${cap.filterName} capture at ${cap.timestamp}`}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-video object-cover block"
                />
                <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200 truncate">
                      {cap.filterName}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {cap.gestureLabel} · {cap.timestamp}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDownloadCapture(cap)}
                      aria-label={`Download ${cap.filterName} snapshot ${cap.timestamp}`}
                      className="p-1.5 text-slate-300 hover:text-cyan-300 rounded hover:bg-[#1A2130] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCapture(cap.id)}
                      aria-label={`Delete ${cap.filterName} snapshot ${cap.timestamp}`}
                      className="p-1.5 text-slate-400 hover:text-rose-400 rounded hover:bg-[#1A2130] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </aside>
  );
};
