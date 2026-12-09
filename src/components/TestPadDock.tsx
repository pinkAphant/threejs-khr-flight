import React from 'react';
import { ChevronDown, ChevronUp, Crosshair, DoorOpen, Flame, Gamepad2, Gauge, Orbit, RotateCcw, Wind } from 'lucide-react';
import type { FlightEnvironmentMode } from '../engine/vehicleSpecs';

export interface TestPadDockProps {
  envMode: FlightEnvironmentMode;
  hasTailRotor: boolean;
  tailRotorOut: boolean;
  doorsOpen: boolean;
  dockCollapsed: boolean;
  touchControlsOn?: boolean;
  hasImportedCar?: boolean;
  hasTracedCar?: boolean;
  testSource?: 'procedural' | 'imported' | 'traced';
  onSetTestSource?: (src: 'procedural' | 'imported' | 'traced') => void;
  telemetryRef: React.Ref<HTMLSpanElement>;
  onToggleEnvMode: () => void;
  onToggleTailRotorOut: () => void;
  onToggleDoors: () => void;
  onFireSlug: () => void;
  onResetPad: () => void;
  onToggleDock: () => void;
  onToggleTouchControls?: () => void;
}

export const TestPadDock: React.FC<TestPadDockProps> = ({
  envMode,
  hasTailRotor,
  tailRotorOut,
  doorsOpen,
  dockCollapsed,
  touchControlsOn = false,
  hasImportedCar = false,
  hasTracedCar = false,
  testSource = 'procedural',
  onSetTestSource,
  telemetryRef,
  onToggleEnvMode,
  onToggleTailRotorOut,
  onToggleDoors,
  onFireSlug,
  onResetPad,
  onToggleDock,
  onToggleTouchControls,
}) => (
  <div className="shrink-0 bg-[#0d0e12] border-t border-zinc-800/90 z-20 text-[11px] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
    <div className="min-h-9 py-1 px-2.5 flex items-center justify-between gap-2 border-b border-zinc-800/60">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold whitespace-nowrap shrink-0">
          <Gauge className="w-3 h-3" /> Flight Range
        </span>

        {/* 1g Atmosphere vs 0g Vacuum Toggle */}
        <button
          type="button"
          onClick={onToggleEnvMode}
          className={`touch-target inline-flex items-center justify-center gap-1 px-2.5 py-0.5 rounded border font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            envMode === '0g-vacuum'
              ? 'bg-violet-500/25 border-violet-400/60 text-violet-200'
              : 'bg-sky-500/20 border-sky-400/50 text-sky-200'
          }`}
          title="Switch between 1g Runway Atmosphere (9.81 m/s² + Wing Lift) and 0g Orbital Vacuum (6DOF RCS)"
        >
          {envMode === '0g-vacuum' ? <Orbit className="w-3 h-3" /> : <Wind className="w-3 h-3" />}
          {envMode === '0g-vacuum' ? '0g Vacuum' : '1g Atmosphere'}
        </button>

        {(hasImportedCar || hasTracedCar) && onSetTestSource && (
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded bg-zinc-900 border border-zinc-800 shrink-0">
            {hasImportedCar && (
              <button
                type="button"
                onClick={() => onSetTestSource('imported')}
                className={`px-2 py-0.5 rounded cursor-pointer ${testSource === 'imported' ? 'bg-amber-400 text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-100'}`}
              >
                Painted
              </button>
            )}
            {hasTracedCar && (
              <button
                type="button"
                onClick={() => onSetTestSource('traced')}
                className={`px-2 py-0.5 rounded cursor-pointer ${testSource === 'traced' ? 'bg-cyan-400 text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-100'}`}
              >
                Traced
              </button>
            )}
            <button
              type="button"
              onClick={() => onSetTestSource('procedural')}
              className={`px-2 py-0.5 rounded cursor-pointer ${testSource === 'procedural' ? 'bg-zinc-200 text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-zinc-100'}`}
            >
              Hangar
            </button>
          </div>
        )}

        <div className="w-px h-4 bg-zinc-800 mx-0.5 shrink-0" />

        {hasTailRotor && (
          <button
            type="button"
            onClick={onToggleTailRotorOut}
            className={`touch-target inline-flex items-center justify-center gap-1 px-2.5 py-0.5 rounded border font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tailRotorOut
                ? 'bg-rose-600 border-rose-400 text-white'
                : 'bg-rose-500/15 hover:bg-rose-500/30 border-rose-500/45 text-rose-200'
            }`}
            title="Shoot out / restore the Helicopter anti-torque tail rotor to test real Rapier main-rotor spinout [X]"
          >
            <Flame className="w-3 h-3" /> {tailRotorOut ? 'Repair Tail Rotor [X]' : 'Shoot Tail Rotor [X]'}
          </button>
        )}

        <button
          type="button"
          onClick={onToggleDoors}
          className={`touch-target inline-flex items-center justify-center gap-1 px-2.5 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            doorsOpen ? 'bg-amber-400 text-zinc-950 font-semibold' : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
          }`}
          title="Actuate Canopy / Doors / Flaps / Cargo Ramp via KHR revolute motors [O]"
        >
          <DoorOpen className="w-3 h-3" /> Canopy/Flaps [O]
        </button>

        <button
          type="button"
          onClick={onFireSlug}
          className="touch-target inline-flex items-center justify-center gap-1 px-2.5 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          title="Fire 75 m/s kinetic slug at breakaway pylons/doors [F]"
        >
          <Crosshair className="w-3 h-3 text-cyan-300" /> Kinetic Slug [F]
        </button>

        <button
          type="button"
          onClick={onResetPad}
          className="touch-target inline-flex items-center justify-center gap-1 px-2.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/80 text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          title="Respawn craft on runway / orbital cradle [R]"
        >
          <RotateCcw className="w-3 h-3" /> Respawn [R]
        </button>

        {onToggleTouchControls && (
          <button
            type="button"
            onClick={onToggleTouchControls}
            className={`touch-target inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              touchControlsOn ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 font-semibold' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Gamepad2 className="w-3 h-3" /> Touch
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 font-mono text-zinc-300 shrink-0 pl-2 border-l border-zinc-800/80">
        <span ref={telemetryRef} className="inline-block max-w-[34vw] sm:max-w-[310px] md:max-w-none truncate whitespace-nowrap text-[10px] text-cyan-300" />
        <button
          type="button"
          aria-label={dockCollapsed ? 'Expand test range dock' : 'Collapse test range dock'}
          onClick={onToggleDock}
          className="touch-target inline-flex items-center justify-center p-0.5 text-zinc-400 hover:text-zinc-100 cursor-pointer"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>

    {!dockCollapsed && (
      <div className="min-h-10 py-1 px-2.5 flex items-center justify-between gap-3 overflow-x-auto no-scrollbar text-zinc-400">
        <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
          <span><kbd className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-cyan-300">Space</kbd> Throttle / Climb</span>
          <span>·</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-orange-300">Shift</kbd> MAX Boost</span>
          <span>·</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-zinc-200">WASD / Arrows</kbd> Pitch &amp; Roll / 6DOF</span>
          <span>·</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-zinc-200">Q/E</kbd> Yaw</span>
          <span>·</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-amber-300">C</kbd> Brake / Descend</span>
        </div>

        <div className="hidden lg:flex items-center gap-2 text-[10px] font-mono text-zinc-500 whitespace-nowrap shrink-0">
          <span>Ambient → On → Max Plumes</span>
          <span>·</span>
          <span>Runway + Helipad + Rings</span>
          <span>·</span>
          <span className="text-cyan-400/80">OMI_vehicle_thruster</span>
        </div>
      </div>
    )}
  </div>
);

export default TestPadDock;
