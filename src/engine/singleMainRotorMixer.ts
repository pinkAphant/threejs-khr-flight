import type { EcctrlVehicleHandle } from '@pinkaphant/ecctrl/vehicle';

const installed = new WeakSet<EcctrlVehicleHandle>();
const noop = () => {};

type MutableAllocationPotential = {
  sync?: () => boolean;
  ax: number;
  az: number;
};

/**
 * Allocates a conventional helicopter's pitch/roll stabilization to cyclic and
 * yaw anti-torque to its tail rotor. The controller's generic feed-forward mixer
 * otherwise tries to cancel main-rotor roll leverage with the tail rotor's tiny
 * roll leverage, saturating tail thrust before its yaw term is applied.
 *
 * Only allocation potentials are masked. Authored rotor transforms, physical
 * thrust application points, shaft torque, and Rapier impulses are unchanged.
 */
export function installSingleMainRotorMixerPolicy(vehicle: EcctrlVehicleHandle): () => void {
  if (installed.has(vehicle)) return noop;
  const propellers = [...vehicle.propellersInfo.values()].map((entry) => entry.current);
  if (!propellers.some((p) => p.name === 'main_rotor') || !propellers.some((p) => p.name === 'tail_rotor')) return noop;

  installed.add(vehicle);
  const originals = propellers.map((raw) => {
    const p = raw as unknown as MutableAllocationPotential;
    return {
      p,
      sync: p.sync,
      ax: p.ax,
      az: p.az,
    };
  });

  for (const { p, sync } of originals) {
    if (!sync) continue;
    p.sync = () => {
      const result = sync();
      p.ax = 0;
      p.az = 0;
      return result;
    };
  }

  return () => {
    for (const { p, sync, ax, az } of originals) {
      p.sync = sync;
      p.ax = ax;
      p.az = az;
    }
    installed.delete(vehicle);
  };
}
