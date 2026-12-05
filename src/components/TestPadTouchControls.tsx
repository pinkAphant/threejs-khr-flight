import React from 'react';
import { Crosshair, DoorOpen, RotateCcw } from 'lucide-react';
import { Joystick, VirtualButton } from '@pinkaphant/ecctrl/input';
import type { TestPadTouchButton as TestPadButton } from '../engine/testPadRoll';

export interface TestPadTouchControlsProps {
  showYaw: boolean;
  showRoll: boolean;
  doorsOpen: boolean;
  onToggleDoors: () => void;
  onFireSlug: () => void;
  onResetPad: () => void;
}

const holdButtons: { id: TestPadButton; label: string }[] = [
  { id: 'yawLeft', label: 'Yaw L' },
  { id: 'yawRight', label: 'Yaw R' },
  { id: 'rollLeft', label: 'Roll L' },
  { id: 'rollRight', label: 'Roll R' },
  { id: 'brake', label: 'Brake' },
  { id: 'boost', label: 'Boost' },
];

const actionBtn = 'min-w-[44px] min-h-[44px] px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1 select-none touch-none active:scale-95 pointer-events-auto cursor-pointer';
const relative: React.CSSProperties = { position: 'relative', left: 'auto', right: 'auto', bottom: 'auto', top: 'auto' };

export const TestPadTouchControls: React.FC<TestPadTouchControlsProps> = ({ showYaw, showRoll, doorsOpen, onToggleDoors, onFireSlug, onResetPad }) => (
  <div className="absolute inset-0 z-10 pointer-events-none select-none">
    <div className="pointer-events-auto absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))]">
      <Joystick joystickWrapperStyle={relative} />
    </div>
    <div className="absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] right-[max(0.75rem,env(safe-area-inset-right))] flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={onToggleDoors} className={`${actionBtn} ${doorsOpen ? 'bg-amber-400 text-zinc-950 border-amber-300' : 'bg-zinc-950/75 border-zinc-700/80 text-zinc-100'}`}><DoorOpen className="w-3.5 h-3.5" /> Doors</button>
        <button type="button" onClick={onFireSlug} className={`${actionBtn} bg-cyan-500/25 border-cyan-400/70 text-cyan-100`}><Crosshair className="w-3.5 h-3.5" /> Fire</button>
        <button type="button" onClick={onResetPad} className={`${actionBtn} bg-zinc-950/75 border-zinc-700/80 text-zinc-200`}><RotateCcw className="w-3.5 h-3.5" /> Reset</button>
      </div>
      <div className="pointer-events-auto flex flex-wrap justify-end items-center gap-1.5 max-w-[15.5rem]">
        {holdButtons.filter((b) => (showYaw || !b.id.startsWith('yaw')) && (showRoll || !b.id.startsWith('roll'))).map((b) => (
          <VirtualButton key={b.id} id={b.id} label={b.label} buttonWrapperStyle={relative} />
        ))}
      </div>
    </div>
  </div>
);
