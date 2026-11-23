import React from 'react';
import { Search, X } from 'lucide-react';
import { FILTER_CATEGORIES } from '../cv/effectsCatalog';
import type {
  DemoGestureMode,
  DemoSceneId,
  FilterCategory,
  FilterDefinition,
  FilterId,
  InputSourceMode,
} from '../cv/types';

interface FilterSidebarProps {
  filters: FilterDefinition[];
  totalCount: number;
  selectedFilterId: FilterId;
  activeCategory: 'all' | FilterCategory;
  searchQuery: string;
  inputMode: InputSourceMode;
  demoGestureMode: DemoGestureMode;
  demoScene: DemoSceneId;
  onSelectFilter: (id: FilterId) => void;
  onSelectCategory: (cat: 'all' | FilterCategory) => void;
  onSearchChange: (q: string) => void;
  onChangeDemoGesture: (mode: DemoGestureMode) => void;
  onChangeDemoScene: (scene: DemoSceneId) => void;
}

const DEMO_GESTURE_OPTIONS: { id: DemoGestureMode; label: string }[] = [
  { id: 'auto', label: 'Auto Cycle' },
  { id: 'open_palm', label: 'Open Palm' },
  { id: 'pinch', label: 'Pinch' },
  { id: 'spread', label: 'Spread' },
  { id: 'point', label: 'Point' },
  { id: 'peace', label: 'Peace' },
  { id: 'fist', label: 'Fist' },
  { id: 'thumbs_up', label: 'Thumbs Up' },
];

export const FilterSidebar: React.FC<FilterSidebarProps> = ({
  filters,
  totalCount,
  selectedFilterId,
  activeCategory,
  searchQuery,
  inputMode,
  demoGestureMode,
  demoScene,
  onSelectFilter,
  onSelectCategory,
  onSearchChange,
  onChangeDemoGesture,
  onChangeDemoScene,
}) => {
  return (
    <aside
      id="section-effects"
      aria-label="Visual effects catalog and input rig"
      className="order-2 lg:order-1 w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#1E2533] bg-[#0D1018] flex flex-col lg:h-full overflow-hidden"
    >
      {/* Demo Rig Configuration (shown when Demo Rig is active) */}
      {inputMode === 'demo' && (
        <div className="p-4 border-b border-[#1E2533] space-y-3 shrink-0">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
              Demo Rig Controls
            </h2>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              Interactive
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#131824] rounded-md border border-[#1E2533]">
            <button
              type="button"
              onClick={() => onChangeDemoScene('optical_desk')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                demoScene === 'optical_desk'
                  ? 'bg-[#1E2636] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Optical Desk
            </button>
            <button
              type="button"
              onClick={() => onChangeDemoScene('atrium')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                demoScene === 'atrium'
                  ? 'bg-[#1E2636] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Atrium Scene
            </button>
          </div>

          <div>
            <label
              htmlFor="demo-gesture-select"
              className="block text-xs text-slate-400 mb-1.5"
            >
              Simulated Hand Pose
            </label>
            <select
              id="demo-gesture-select"
              value={demoGestureMode}
              onChange={(e) => onChangeDemoGesture(e.target.value as DemoGestureMode)}
              className="w-full bg-[#131824] border border-[#1E2533] rounded-md px-3 py-2 text-xs text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            >
              {DEMO_GESTURE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Search & Category Filter */}
      <div className="p-4 border-b border-[#1E2533] space-y-3 shrink-0">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            Visual Effects
          </h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {filters.length} / {totalCount}
          </span>
        </div>

        <div className="relative">
          <label htmlFor="filter-search" className="sr-only">
            Search visual effects
          </label>
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="filter-search"
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter 24 effects..."
            className="w-full bg-[#131824] border border-[#1E2533] rounded-md pl-8 pr-8 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear filter search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Segmented Category Bar (Single Row) */}
        <div
          role="tablist"
          aria-label="Effect categories"
          className="grid grid-cols-5 gap-0.5 p-1 bg-[#131824] rounded-md border border-[#1E2533]"
        >
          {FILTER_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectCategory(cat.id)}
                className={`px-1 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap text-center cursor-pointer ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat.id === 'ar' ? 'AR' : cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Effects List */}
      <div className="flex-1 overflow-y-auto cv-scroll p-3 space-y-1.5 max-h-[340px] lg:max-h-none">
        {filters.length === 0 ? (
          <div className="py-8 px-4 text-center space-y-2">
            <p className="text-xs text-slate-400">No effects match your search.</p>
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onSelectCategory('all');
              }}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Show all effects
            </button>
          </div>
        ) : (
          filters.map((effect, idx) => {
            const isActive = effect.id === selectedFilterId;
            return (
              <button
                key={effect.id}
                type="button"
                onClick={() => onSelectFilter(effect.id)}
                aria-current={isActive ? 'true' : undefined}
                className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  isActive
                    ? 'bg-[#161E2E] border-cyan-500/60 text-slate-100'
                    : 'bg-[#11151E] border-[#1E2533] text-slate-300 hover:bg-[#151A26] hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium truncate">{effect.name}</span>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                    {String(idx + 1).padStart(2, '0')} · {effect.categoryLabel}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1 line-clamp-1">
                  {effect.description}
                </p>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
