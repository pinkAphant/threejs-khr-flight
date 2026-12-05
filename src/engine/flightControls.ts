import type { VehicleInput } from '@pinkaphant/ecctrl/vehicle';

export type FlightControlMode = 'VELOCITY' | 'POSITION' | 'FLIGHT' | '6DOF';
export type FlightVehicleInput = VehicleInput & {
  throttle?: number;
  strafeLeft?: boolean;
  strafeRight?: boolean;
  ascend?: boolean;
  descend?: boolean;
  boost?: boolean;
};

export type TestPadButton = 'yawLeft' | 'yawRight' | 'brake' | 'boost';
export type FlightKeyControl =
  | 'w'
  | 's'
  | 'a'
  | 'd'
  | 'q'
  | 'e'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'space'
  | 'shift'
  | 'c';

export const ZERO_STICK = { x: 0, y: 0 };

/** Explicitly clears ecctrl's persistent absolute-throttle channel on a ground reset. */
export const GROUND_RESET_MOVEMENT: FlightVehicleInput = {
  throttle: undefined,
  throttleUp: false,
  throttleDown: false,
};

function deadzoneStick(x: number, y: number, dz = 0.08): { x: number; y: number } {
  const r = Math.hypot(x, y);
  if (r <= dz) return ZERO_STICK;
  const s = (Math.min(1, r) - dz) / ((1 - dz) * r);
  return { x: x * s, y: y * s };
}

/** Resolves a digital axis so opposed inputs cancel instead of double-actuating. */
function exclusive(positive: boolean, negative: boolean): boolean {
  return positive && !negative;
}

export function buildFlightMovement(
  k: Record<FlightKeyControl, boolean>,
  mode: FlightControlMode,
  grounded: boolean,
  stick: { x: number; y: number } = ZERO_STICK,
  buttons: Partial<Record<TestPadButton, boolean>> = {}
): FlightVehicleInput {
  const j = deadzoneStick(stick.x, stick.y);
  const boostBtn = exclusive(k.shift || Boolean(buttons.boost), k.c || Boolean(buttons.brake));
  const brakeBtn = exclusive(k.c || Boolean(buttons.brake), k.shift || Boolean(buttons.boost));
  const yawLeft = exclusive(k.q || Boolean(buttons.yawLeft), k.e || Boolean(buttons.yawRight));
  const yawRight = exclusive(k.e || Boolean(buttons.yawRight), k.q || Boolean(buttons.yawLeft));

  if (mode === '6DOF') {
    const forward = exclusive(k.w, k.s);
    const backward = exclusive(k.s, k.w);
    const strafeLeft = exclusive(k.a, k.d);
    const strafeRight = exclusive(k.d, k.a);
    const hasHorizontal = forward || backward || strafeLeft || strafeRight;
    // Keyboard C is descend when used alone. The touch brake remains a distinct
    // command, and neither path can request descend and brake in the same tick.
    const descend = Boolean(k.c && !k.space && !hasHorizontal);
    const brake = Boolean(buttons.brake && !k.c && !k.space && !hasHorizontal);
    return {
      forward,
      backward,
      strafeLeft,
      strafeRight,
      ascend: exclusive(k.space, k.c),
      descend,
      brake,
      yawLeft,
      yawRight,
      pitchForward: exclusive(k.down, k.up),
      pitchBackward: exclusive(k.up, k.down),
      rollLeft: exclusive(k.left, k.right),
      rollRight: exclusive(k.right, k.left),
      boost: boostBtn,
      joystickL: ZERO_STICK,
      joystickR: j,
    };
  }

  const throttleUp = exclusive(k.space || boostBtn, brakeBtn);
  const throttleDown = exclusive(brakeBtn, k.space || boostBtn);
  const pitchForward = exclusive(k.w || k.down, k.s || k.up);
  const pitchBackward = exclusive(k.s || k.up, k.w || k.down);
  const rollLeft = exclusive(k.a || k.left, k.d || k.right);
  const rollRight = exclusive(k.d || k.right, k.a || k.left);

  if (mode === 'FLIGHT') {
    return {
      forward: grounded && throttleUp,
      backward: false,
      steerLeft: grounded && exclusive(k.q || k.a, k.e || k.d),
      steerRight: grounded && exclusive(k.e || k.d, k.q || k.a),
      brake: grounded && throttleDown,
      throttleUp,
      throttleDown,
      yawLeft,
      yawRight,
      pitchBackward,
      pitchForward,
      rollLeft: !grounded && rollLeft,
      rollRight: !grounded && rollRight,
      boost: boostBtn,
      joystickL: ZERO_STICK,
      joystickR: j,
    };
  }

  return {
    forward: grounded && exclusive(k.w || k.up, k.s || k.down),
    backward: grounded && exclusive(k.s || k.down, k.w || k.up),
    steerLeft: grounded && exclusive(k.a, k.d),
    steerRight: grounded && exclusive(k.d, k.a),
    brake: grounded && throttleDown,
    throttleUp,
    throttleDown,
    yawLeft,
    yawRight,
    pitchForward,
    pitchBackward,
    rollLeft,
    rollRight,
    boost: boostBtn,
    joystickL: ZERO_STICK,
    joystickR: j,
  };
}
