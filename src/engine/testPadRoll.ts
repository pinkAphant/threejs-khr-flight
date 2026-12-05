import type { FlightControlMode, FlightVehicleInput } from './flightControls';

export type TestPadTouchButton = 'yawLeft' | 'yawRight' | 'rollLeft' | 'rollRight' | 'brake' | 'boost';

/** Adds touch roll holds to the shared movement result, preserving keyboard and runway semantics. */
export function applyTestPadRoll(
  input: FlightVehicleInput,
  mode: FlightControlMode,
  grounded: boolean,
  buttons: Partial<Record<TestPadTouchButton, boolean>>
): FlightVehicleInput {
  const left = Boolean(input.rollLeft || buttons.rollLeft);
  const right = Boolean(input.rollRight || buttons.rollRight);
  const allowRoll = mode !== 'FLIGHT' || !grounded;
  return {
    ...input,
    rollLeft: allowRoll && left && !right,
    rollRight: allowRoll && right && !left,
  };
}
