import React from 'react';
import { Camera, Cpu } from 'lucide-react';
import type { InputSourceMode } from '../cv/types';

export type WorkspaceFocusSection = 'effects' | 'gestures' | 'calibration' | 'captures';

interface TopBarProps {
  inputMode: InputSourceMode;
  cameraLoading: boolean;
  onToggleInputMode: () => void;
  onSelectSection: (section: WorkspaceFocusSection) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  inputMode,
  cameraLoading,
  onToggleInputMode,
  onSelectSection,
}) => {
  return (
    <header className="flex items-center justify-between gap-8 px-6 h-14 border-b border-[#1E2533] bg-[#0B0E15] shrink-0">
      {/* Zone 1: Single-line brand wordmark */}
      <a
        href="#top"
        className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded"
      >
        OptixLab CV
      </a>

      {/* Zone 2: 4 concise single-line navigation links */}
      <nav aria-label="Workspace sections" className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
        <button
          type="button"
          onClick={() => onSelectSection('effects')}
          className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded px-1 py-0.5"
        >
          Effects
        </button>
        <button
          type="button"
          onClick={() => onSelectSection('gestures')}
          className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded px-1 py-0.5"
        >
          Gestures
        </button>
        <button
          type="button"
          onClick={() => onSelectSection('calibration')}
          className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded px-1 py-0.5"
        >
          Calibration
        </button>
        <button
          type="button"
          onClick={() => onSelectSection('captures')}
          className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded px-1 py-0.5"
        >
          Captures
        </button>
      </nav>

      {/* Zone 3: 1 primary action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onToggleInputMode}
          disabled={cameraLoading}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
        >
          {inputMode === 'webcam' ? (
            <>
              <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Use Demo Rig</span>
            </>
          ) : (
            <>
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{cameraLoading ? 'Starting Camera...' : 'Enable Camera'}</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
