import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Paintbrush, RotateCcw } from 'lucide-react';
import type { FinishPresetId, VehicleArchetypeId, VehicleLoadout, WheelPresetId } from '../engine/vehicleSpecs';
import type { BuiltVehicleRig } from '../engine/vehicleBuilder';
import { ARCHETYPE_SPECS } from '../engine/vehicleSpecs';
import { WHEEL_LIBRARY_PRESETS } from '../engine/wheelMaker';

export interface GarageBuildDockProps {
  loadout: VehicleLoadout;
  rig: BuiltVehicleRig;
  doorsOpen: boolean;
  flipped: boolean;
  xray: boolean;
  showPhysicsOverlays: boolean;
  showIkDots: boolean;
  steerSweep: boolean;
  throttlePulse: boolean;
  dockCollapsed: boolean;
  selectedPartName: string | null;
  onUpdateLoadout: (patch: Partial<VehicleLoadout>) => void;
  onToggleDoors: () => void;
  onToggleFlip: () => void;
  onToggleXray: () => void;
  onTogglePhysics: () => void;
  onToggleIkDots: () => void;
  onToggleSteer: () => void;
  onToggleThrottle: () => void;
  onToggleDock: () => void;
  onResetOffsets: () => void;
  onSendToPaint: () => void;
}

type SubDrawer = 'archetype' | 'airframe' | 'propulsion' | 'gear';

const FINISH_OPTIONS: { id: FinishPresetId; label: string }[] = [
  { id: 'cad-harlequin', label: 'Harlequin' },
  { id: 'factory-gloss', label: 'Gloss' },
  { id: 'matte-primer', label: 'Primer' },
  { id: 'studio-flat', label: 'Flat' },
];

export const GarageBuildDock: React.FC<GarageBuildDockProps> = ({
  loadout, rig, doorsOpen, flipped, xray, showPhysicsOverlays, showIkDots, steerSweep, throttlePulse,
  dockCollapsed, selectedPartName,
  onUpdateLoadout, onToggleDoors, onToggleFlip, onToggleXray, onTogglePhysics, onToggleIkDots,
  onToggleSteer, onToggleThrottle, onToggleDock, onResetOffsets, onSendToPaint,
}) => {
  const [drawer, setDrawer] = useState<SubDrawer>('archetype');
  const wSpec = loadout.wheelPuck;
  const updateWheel = (patch: Partial<typeof wSpec>) => onUpdateLoadout({ wheelPuck: { ...wSpec, ...patch } });
  const archetypeIds = Object.keys(ARCHETYPE_SPECS) as VehicleArchetypeId[];

  return (
    <div className="shrink-0 bg-[#0d0e12] border-t border-zinc-800/90 z-20 text-[11px] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      {/* Row 1: Quick actions and drawer tabs */}
      <div className="min-h-9 py-1 px-2.5 flex items-center justify-between gap-2 border-b border-zinc-800/60">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
          {([
            { id: 'archetype', label: 'Craft' },
            { id: 'airframe', label: 'Airframe' },
            { id: 'propulsion', label: `Thrusters (${rig.thrusters.length})` },
            { id: 'gear', label: `Gear (${rig.wheels.length})` },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setDrawer(t.id); if (dockCollapsed) onToggleDock(); }}
              className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${
                !dockCollapsed && drawer === t.id
                  ? 'bg-zinc-100 text-zinc-950 font-semibold'
                  : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t.label}
            </button>
          ))}
          <div className="w-px h-4 bg-zinc-800 mx-0.5 shrink-0" />
          <button type="button" onClick={onToggleDoors} className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${doorsOpen ? 'bg-amber-400 text-zinc-950 font-semibold' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`} title="Toggle canopy, doors, flaps & cargo ramp [D]">Canopy/Flaps [D]</button>
          <button type="button" onClick={onToggleFlip} className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${flipped ? 'bg-rose-500 text-white font-semibold' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`} title="Invert craft to inspect belly gear & thrusters [U]">Flip [U]</button>
          <button type="button" onClick={onToggleXray} className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${xray ? 'bg-indigo-500 text-white font-semibold' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`} title="X-Ray airframe skin [T]">X-Ray [T]</button>
          <button type="button" onClick={onToggleThrottle} className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${throttlePulse ? 'bg-orange-500 text-white font-semibold' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`} title="Spin rotors & preview afterburner thrust vectors [Space]">Spin [Space]</button>
          <button type="button" onClick={onToggleSteer} className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${steerSweep ? 'bg-cyan-500 text-zinc-950 font-semibold' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`} title="Sweep nosewheel / tailwheel steering [S]">Steer [S]</button>
          <button type="button" onClick={onTogglePhysics} className={`touch-target inline-flex items-center justify-center px-1.5 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${showPhysicsOverlays ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-500/40' : 'bg-zinc-900 text-zinc-500 hover:text-zinc-300'}`} title="Show CoM, Center of Thrust, Aerodynamic Center & ShapeCast gizmos">Vectors</button>
          <button type="button" onClick={onToggleIkDots} className={`touch-target inline-flex items-center justify-center px-1.5 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${showIkDots ? 'bg-fuchsia-500/25 text-fuchsia-200 border border-fuchsia-500/40' : 'bg-zinc-900 text-zinc-500 hover:text-zinc-300'}`} title="Show KHR pilot IK sockets [I]">IK</button>
          {selectedPartName && (
            <button type="button" onClick={onResetOffsets} className="touch-target inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/40 text-amber-300 whitespace-nowrap shrink-0 cursor-pointer" title="Reset part offsets">
              <RotateCcw className="w-3 h-3" /> {selectedPartName}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 font-mono text-zinc-400 shrink-0 pl-1 border-l border-zinc-800/80">
          <span className="whitespace-nowrap text-[10px]">{rig.mass.totalMassKg}kg</span>
          <button type="button" aria-label={dockCollapsed ? 'Expand build dock' : 'Collapse build dock'} onClick={onToggleDock} className="touch-target inline-flex items-center justify-center p-0.5 text-zinc-400 hover:text-zinc-100 cursor-pointer" title="Collapse/expand dock [H]">
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Row 2: Horizontal parameter drawer */}
      {!dockCollapsed && (
        <div className="min-h-10 py-1 px-2.5 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
          {drawer === 'archetype' && (
            <>
              <div className="flex items-center gap-1 shrink-0">
                {archetypeIds.map((id, idx) => (
                  <button
                    key={id}
                    type="button"
                    title={`${ARCHETYPE_SPECS[id].label} (${ARCHETYPE_SPECS[id].controlMode}) [${idx + 1}]`}
                    onClick={() => onUpdateLoadout({ archetype: id })}
                    className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded border whitespace-nowrap shrink-0 cursor-pointer ${
                      loadout.archetype === id
                        ? 'bg-amber-400 text-zinc-950 border-amber-300 font-semibold'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span className="opacity-60 font-mono mr-1">{idx + 1}</span>
                    {ARCHETYPE_SPECS[id].shortLabel}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {FINISH_OPTIONS.map((f) => (
                  <button key={f.id} type="button" onClick={() => onUpdateLoadout({ finish: f.id })} className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded border whitespace-nowrap shrink-0 cursor-pointer ${loadout.finish === f.id ? 'bg-zinc-800 text-amber-200 border-amber-400/50' : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200'}`}>
                    {f.label}
                  </button>
                ))}
                <button type="button" onClick={onSendToPaint} className="touch-target inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/40 text-indigo-200 whitespace-nowrap shrink-0 cursor-pointer" title="Load this procedural craft directly into 3D Face Paintbrush">
                  <Paintbrush className="w-3 h-3" /> Paint
                </button>
              </div>
            </>
          )}

          {drawer === 'airframe' && (
            <div className="flex items-center gap-3 w-full min-w-max">
              <label className="touch-target-y flex items-center gap-1.5 flex-1 min-w-[125px]">
                <span className="text-zinc-400 whitespace-nowrap">Wingspan</span>
                <input type="range" min={0.75} max={1.4} step={0.02} value={loadout.wingspanScale} onChange={(e) => onUpdateLoadout({ wingspanScale: Number(e.target.value) })} className="flex-1 w-20 accent-zinc-300" />
                <span className="font-mono text-zinc-200 w-9 whitespace-nowrap">{loadout.wingspanScale.toFixed(2)}×</span>
              </label>
              <label className="touch-target-y flex items-center gap-1.5 flex-1 min-w-[125px]">
                <span className="text-zinc-400 whitespace-nowrap">Fuselage</span>
                <input type="range" min={0.8} max={1.35} step={0.02} value={loadout.fuselageScale} onChange={(e) => onUpdateLoadout({ fuselageScale: Number(e.target.value) })} className="flex-1 w-16 accent-zinc-300" />
                <span className="font-mono text-zinc-200 w-9 whitespace-nowrap">{loadout.fuselageScale.toFixed(2)}×</span>
              </label>
              <label className="touch-target-y flex items-center gap-1.5 flex-1 min-w-[115px]">
                <span className="text-zinc-400 whitespace-nowrap">Clearance</span>
                <input type="range" min={0} max={0.4} step={0.01} value={loadout.rideHeightM} onChange={(e) => onUpdateLoadout({ rideHeightM: Number(e.target.value) })} className="flex-1 w-16 accent-zinc-300" />
                <span className="font-mono text-zinc-200 w-10 whitespace-nowrap">+{Math.round(loadout.rideHeightM * 100)}cm</span>
              </label>
              <label className="touch-target inline-flex items-center gap-1 text-zinc-300 whitespace-nowrap shrink-0 cursor-pointer">
                <input type="checkbox" checked={loadout.landingGear} onChange={(e) => onUpdateLoadout({ landingGear: e.target.checked })} className="accent-emerald-400" />
                Gear
              </label>
              <label className="touch-target inline-flex items-center gap-1 text-zinc-300 whitespace-nowrap shrink-0 cursor-pointer">
                <input type="checkbox" checked={loadout.wingtipPods} onChange={(e) => onUpdateLoadout({ wingtipPods: e.target.checked })} className="accent-purple-400" />
                Pods/Pylons
              </label>
              <label className="touch-target inline-flex items-center gap-1 text-orange-300 whitespace-nowrap shrink-0 cursor-pointer">
                <input type="checkbox" checked={loadout.addRcsPods} onChange={(e) => onUpdateLoadout({ addRcsPods: e.target.checked })} className="accent-orange-400" />
                0g RCS
              </label>
            </div>
          )}

          {drawer === 'propulsion' && (
            <div className="flex items-center gap-3 w-full min-w-max">
              <label className="touch-target-y flex items-center gap-1.5 flex-1 min-w-[130px]">
                <span className="text-zinc-400 whitespace-nowrap">Thrust</span>
                <input type="range" min={0.6} max={2.0} step={0.05} value={loadout.thrusterScale} onChange={(e) => onUpdateLoadout({ thrusterScale: Number(e.target.value) })} className="flex-1 w-20 accent-orange-400" />
                <span className="font-mono text-orange-300 w-10 whitespace-nowrap">{loadout.thrusterScale.toFixed(2)}×</span>
              </label>
              <label className="touch-target-y flex items-center gap-1.5 flex-1 min-w-[130px]">
                <span className="text-zinc-400 whitespace-nowrap">Afterburner</span>
                <input type="range" min={1.1} max={2.5} step={0.05} value={loadout.boostMultiplier} onChange={(e) => onUpdateLoadout({ boostMultiplier: Number(e.target.value) })} className="flex-1 w-20 accent-amber-400" />
                <span className="font-mono text-amber-300 w-10 whitespace-nowrap">{loadout.boostMultiplier.toFixed(2)}×</span>
              </label>
              <label className="touch-target-y flex items-center gap-1.5 shrink-0">
                <span className="text-zinc-400 whitespace-nowrap">Blades</span>
                <input type="range" min={2} max={6} step={1} value={loadout.rotorBladeCount} onChange={(e) => onUpdateLoadout({ rotorBladeCount: Number(e.target.value) })} className="w-20 accent-cyan-400" />
                <span className="font-mono text-cyan-300 w-8 whitespace-nowrap">{loadout.rotorBladeCount}-bl</span>
              </label>
              <label className="touch-target inline-flex items-center gap-1 text-orange-300 whitespace-nowrap shrink-0 cursor-pointer">
                <input type="checkbox" checked={loadout.addRcsPods} onChange={(e) => onUpdateLoadout({ addRcsPods: e.target.checked })} className="accent-orange-400" />
                Aux RCS / Pusher
              </label>
              <select value={loadout.seatStyle} onChange={(e) => onUpdateLoadout({ seatStyle: e.target.value as 'bucket' | 'bench' })} className="touch-target-y bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer">
                <option value="bucket">Ejection Bucket</option>
                <option value="bench">Utility Bench</option>
              </select>
            </div>
          )}

          {drawer === 'gear' && (
            <div className="flex items-center gap-2.5 w-full min-w-max">
              <label className="touch-target inline-flex items-center gap-1 text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer">
                <input type="checkbox" checked={loadout.landingGear} onChange={(e) => onUpdateLoadout({ landingGear: e.target.checked })} className="accent-emerald-400" />
                Gear Deployed
              </label>
              <select
                value={wSpec.preset ?? 'rally'}
                onChange={(e) => updateWheel({ preset: e.target.value as WheelPresetId })}
                className="touch-target-y bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-amber-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {WHEEL_LIBRARY_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <label className="touch-target-y flex items-center gap-1.5 shrink-0">
                <span className="text-zinc-400 whitespace-nowrap">Puck</span>
                <input type="range" min={5} max={20} step={1} value={wSpec.sides} onChange={(e) => updateWheel({ sides: Number(e.target.value) })} className="w-16 accent-amber-400" />
                <span className="font-mono text-amber-300 w-11 whitespace-nowrap">{wSpec.sides}-gon</span>
              </label>
              <label className="touch-target-y flex items-center gap-1.5 shrink-0">
                <span className="text-zinc-400">R</span>
                <input type="range" min={0.14} max={0.55} step={0.01} value={wSpec.radius} onChange={(e) => updateWheel({ radius: Number(e.target.value) })} className="w-16 accent-zinc-300" />
                <span className="font-mono text-zinc-200 w-10 whitespace-nowrap">{wSpec.radius.toFixed(2)}m</span>
              </label>
              <label className="touch-target-y flex items-center gap-1.5 shrink-0">
                <span className="text-zinc-400">Travel</span>
                <input type="range" min={0.08} max={0.36} step={0.01} value={loadout.suspensionTravelM} onChange={(e) => onUpdateLoadout({ suspensionTravelM: Number(e.target.value) })} className="w-16 accent-zinc-300" />
                <span className="font-mono text-zinc-200 w-10 whitespace-nowrap">{Math.round(loadout.suspensionTravelM * 100)}cm</span>
              </label>
              <div className="flex items-center gap-1 shrink-0">
                {([
                  { id: 'rwd', label: 'Main' },
                  { id: 'fwd', label: 'Nose' },
                  { id: 'awd', label: 'All-Wheel' },
                ] as const).map((dt) => (
                  <button key={dt.id} type="button" onClick={() => onUpdateLoadout({ drivetrain: dt.id })} className={`touch-target inline-flex items-center justify-center px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${loadout.drivetrain === dt.id ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-500/50 font-semibold' : 'bg-zinc-900 text-zinc-400 border border-zinc-800'}`}>
                    {dt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
