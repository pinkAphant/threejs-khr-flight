import React from 'react';
import { Download, Grid2x2 } from 'lucide-react';
import type { ExportForwardAxis, GarageMode, GlbValidationReport } from '../engine/vehicleSpecs';

interface GarageHeaderProps {
  mode: GarageMode;
  ditherStyle?: boolean;
  forwardAxis: ExportForwardAxis;
  exporting?: boolean;
  lastValidation: GlbValidationReport | null;
  onSetMode: (m: GarageMode) => void;
  onToggleDitherStyle?: () => void;
  onSetForwardAxis: (axis: ExportForwardAxis) => void;
  onExportGlb: () => void;
}

export const GarageHeader: React.FC<GarageHeaderProps> = ({
  mode, ditherStyle = false, forwardAxis, exporting = false, lastValidation,
  onSetMode, onToggleDitherStyle, onSetForwardAxis, onExportGlb,
}) => (
  <header className="min-h-10 shrink-0 flex items-center justify-between gap-2 py-1 pt-[max(0.25rem,env(safe-area-inset-top))] pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] bg-[#09090b] border-b border-zinc-800/80 z-30 overflow-x-auto no-scrollbar">
    <div className="flex items-center gap-2 shrink-0">
      <span className="hidden md:inline text-xs font-bold tracking-tight text-zinc-100 whitespace-nowrap">
        KHR Hangar
      </span>

      <nav aria-label="Workspace mode" className="flex items-center gap-0.5 p-0.5 rounded-md bg-zinc-900/90 border border-zinc-800/80 text-[11px] font-medium">
        {([
          { id: 'build', label: 'Build' },
          { id: 'trace', label: 'Trace' },
          { id: 'paint', label: 'Paint' },
          { id: 'test', label: 'Test' },
        ] as const).map((tab) => (
          <button
            key={tab.id} type="button" onClick={() => onSetMode(tab.id)}
            aria-pressed={mode === tab.id}
            className={`touch-target inline-flex items-center justify-center px-2.5 py-0.5 rounded whitespace-nowrap cursor-pointer transition-colors ${
              mode === tab.id
                ? tab.id === 'test' ? 'bg-emerald-400 text-zinc-950 font-semibold' : 'bg-zinc-100 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </div>

    <div className="flex items-center gap-1.5 text-[11px] shrink-0">
      {lastValidation && (
        <span
          className={`px-1.5 py-0.5 rounded font-mono text-[10px] whitespace-nowrap shrink-0 ${
            lastValidation.valid ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
          }`}
          title={lastValidation.valid ? 'Binary glTF + KHR schema valid' : lastValidation.errors.join(', ')}
        >
          {lastValidation.valid ? 'KHR✓' : 'Error'}
        </span>
      )}
      {onToggleDitherStyle && (
        <button
          type="button" onClick={onToggleDitherStyle}
          aria-pressed={ditherStyle}
          className={`touch-target inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            ditherStyle ? 'bg-amber-400/20 border-amber-400/60 text-amber-200 font-semibold' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-100'
          }`}
          title="Toggle RGB555 Bayer dither crease overlay"
        >
          <Grid2x2 className="w-3 h-3" /> Dither
        </button>
      )}
      <button
        type="button" onClick={() => onSetForwardAxis(forwardAxis === '+Z' ? '-Z' : '+Z')}
        className="touch-target inline-flex items-center justify-center px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-zinc-100 font-mono whitespace-nowrap shrink-0 cursor-pointer"
        title="Toggle +Z (glTF/Three.js/ecctrl) vs -Z (Godot/Blender/Unity)"
      >
        {forwardAxis}
      </button>
      <button
        type="button" disabled={exporting} onClick={onExportGlb}
        className="touch-target inline-flex items-center justify-center gap-1 px-2.5 py-0.5 font-semibold bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 rounded whitespace-nowrap shrink-0 cursor-pointer"
        title="Export binary .glb"
      >
        <Download className="w-3 h-3" /> {exporting ? 'Exporting…' : '.glb'}
      </button>
    </div>
  </header>
);
