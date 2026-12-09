import * as THREE from 'three';
import type { ArchetypeGeometryResult, VehicleBuildContext } from '../cad/buildContext';
import {
  buildAeroPodAssembly,
  buildAirfoilTailSurface,
  buildArticulatedRotorAssembly,
  buildDetailedCockpit,
  buildTubularSkidGear,
} from '../cad/cadAeroParts';
import {
  buildHullStationBulkhead,
  buildIndexedCraftHull,
  extractHullPanel,
  HULL_STRIPS,
  type HullStationSpec,
} from '../cad/cadHull';
import { buildChamferBox, qMm, revolveProfile, sweepTube } from '../cad/cadOps';

/**
 * Light Scout Rotorcraft — 8-station integer-snapped click-clack teardrop pod,
 * faceted canopy frame & flush multi-pane glass, hinged side doors, dorsal turboshaft
 * intake doghouse + twin stainless exhaust ducts, 4-station tapered tail boom + T-tail,
 * swashplate main rotor + tail anti-torque rotor, tubular bowed skids, and breakaway stub-wing pods.
 */
export function buildHelicopterArchetype(ctx: VehicleBuildContext): ArchetypeGeometryResult {
  const {
    loadout,
    mats,
    fS,
    wS,
    liftY,
    tScale,
    boostMult,
    chassisGroup,
    joints,
    chassisColliders,
    vacantSockets,
    registerPart,
    addSocket,
    addGearWheel,
    addThrusterNode,
  } = ctx;

  const baseY = qMm(0.56 + liftY);
  const wallT = 0.018;

  // 8-station teardrop scout cabin (`z = -1.36 .. +1.64 * fS`)
  const cabinStations: HullStationSpec[] = [
    // s0: Aft tail-boom collar ring
    {
      z: -1.36 * fS,
      yBot: baseY + 0.34,
      yChineLow: baseY + 0.44,
      yBelt: baseY + 0.58,
      yShoulder: baseY + 0.76,
      yCrown: baseY + 0.88,
      wBelly: 0.2,
      wChineLow: 0.28,
      wBelt: 0.32,
      wShoulder: 0.27,
      wCrown: 0.16,
    },
    // s1: Aft clamshell / engine firewall
    {
      z: -0.78 * fS,
      yBot: baseY + 0.1,
      yChineLow: baseY + 0.26,
      yBelt: baseY + 0.56,
      yShoulder: baseY + 0.96,
      yCrown: baseY + 1.18,
      wBelly: 0.38,
      wChineLow: 0.56,
      wBelt: 0.64,
      wShoulder: 0.54,
      wCrown: 0.34,
    },
    // s2: Rear cabin / mast bulkhead
    {
      z: -0.18 * fS,
      yBot: baseY + 0.04,
      yChineLow: baseY + 0.22,
      yBelt: baseY + 0.58,
      yShoulder: baseY + 1.06,
      yCrown: baseY + 1.28,
      wBelly: 0.48,
      wChineLow: 0.68,
      wBelt: 0.76,
      wShoulder: 0.64,
      wCrown: 0.4,
    },
    // s3: Door forward hinge pillar (`A-pillar`)
    {
      z: 0.66 * fS,
      yBot: baseY + 0.05,
      yChineLow: baseY + 0.22,
      yBelt: baseY + 0.56,
      yShoulder: baseY + 1.0,
      yCrown: baseY + 1.22,
      wBelly: 0.46,
      wChineLow: 0.66,
      wBelt: 0.74,
      wShoulder: 0.6,
      wCrown: 0.36,
    },
    // s4: Forward canopy bow
    {
      z: 1.18 * fS,
      yBot: baseY + 0.12,
      yChineLow: baseY + 0.26,
      yBelt: baseY + 0.5,
      yShoulder: baseY + 0.82,
      yCrown: baseY + 0.96,
      wBelly: 0.34,
      wChineLow: 0.5,
      wBelt: 0.58,
      wShoulder: 0.45,
      wCrown: 0.25,
    },
    // s5: Chin radome / pitot nose cap
    {
      z: 1.56 * fS,
      yBot: baseY + 0.24,
      yChineLow: baseY + 0.32,
      yBelt: baseY + 0.44,
      yShoulder: baseY + 0.58,
      yCrown: baseY + 0.66,
      wBelly: 0.16,
      wChineLow: 0.25,
      wBelt: 0.3,
      wShoulder: 0.22,
      wCrown: 0.12,
    },
    // s6: Nose tip cap ring
    {
      z: 1.72 * fS,
      yBot: baseY + 0.33,
      yChineLow: baseY + 0.37,
      yBelt: baseY + 0.43,
      yShoulder: baseY + 0.49,
      yCrown: baseY + 0.52,
      wBelly: 0.06,
      wChineLow: 0.1,
      wBelt: 0.12,
      wShoulder: 0.09,
      wCrown: 0.05,
    },
  ];

  const hull = buildIndexedCraftHull(cabinStations);

  // 1. Lower structural belly tub & aft clamshell (`s0..s3` lower + aft `s0..s1` full + `s1..s2` sides)
  const bellyTub = extractHullPanel(
    hull,
    'cabin_belly_tub',
    [
      { s0: 0, s1: 1, strips: HULL_STRIPS.ALL },
      { s0: 1, s1: 2, strips: HULL_STRIPS.SIDES_AND_BELLY },
      { s0: 2, s1: 4, strips: HULL_STRIPS.LOWER_BELLY_ONLY },
    ],
    wallT,
    mats.chassis
  );
  chassisGroup.add(bellyTub);
  chassisGroup.add(buildHullStationBulkhead(hull, 'cabin_aft_collar', 0, false, 0.014, mats.chassis));
  registerPart(bellyTub, 210, [0, qMm(baseY + 0.34), qMm(-0.22 * fS)]);

  // 2. Dorsal roof deck & mast saddle (`s1..s3` upper deck)
  const roofDeck = extractHullPanel(
    hull,
    'cabin_roof_deck',
    [{ s0: 1, s1: 3, strips: HULL_STRIPS.UPPER_DECK }],
    wallT,
    mats.fore
  );
  chassisGroup.add(roofDeck);
  registerPart(roofDeck, 65, [0, qMm(baseY + 1.18), qMm(0.05 * fS)]);

  // 3. Forward nose chin & avionics lower cheek fairing (`s3..s4` side cheeks + `s4..s5` lower tub + `s5..s6` nose cap)
  const noseChin = extractHullPanel(
    hull,
    'nose_chin_fairing',
    [
      { s0: 3, s1: 4, strips: [3, 8] },
      { s0: 4, s1: 5, strips: HULL_STRIPS.LOWER_TUB },
      { s0: 5, s1: 6, strips: HULL_STRIPS.ALL },
    ],
    wallT,
    mats.nose
  );
  chassisGroup.add(noseChin);
  chassisGroup.add(buildHullStationBulkhead(hull, 'nose_radome_cap', 6, true, 0.014, mats.radomeTip));
  registerPart(noseChin, 42, [0, qMm(baseY + 0.36), qMm(1.38 * fS)]);

  // Under-nose electro-optical FLIR sensor turret
  const flirGroup = new THREE.Group();
  flirGroup.name = 'nose_sensor_turret';
  flirGroup.position.set(0, qMm(baseY + 0.16), qMm(1.34 * fS));
  flirGroup.add(
    revolveProfile(
      'flir_gimbal_ball',
      [
        [0, 0.11],
        [0.09, 0.085],
        [0.115, 0],
        [0.09, -0.085],
        [0, -0.11],
      ],
      12,
      mats.radomeTip
    )
  );
  flirGroup.add(buildChamferBox('flir_lens_window', [0.09, 0.065, 0.04], 0.008, mats.mfd, { pos: [0, -0.01, 0.1] }));
  chassisGroup.add(flirGroup);

  // 4. Flush multi-pane canopy greenhouse (`s3..s5` upper & side glass clicking into `s3`, `s4`, `s5`, `s6`!)
  const canopyGlass = extractHullPanel(
    hull,
    'canopy_glass',
    [
      { s0: 3, s1: 4, strips: HULL_STRIPS.CANOPY_WIDE },
      { s0: 4, s1: 5, strips: HULL_STRIPS.CANOPY_WIDE },
    ],
    0.008,
    mats.glass
  );
  // External center windshield mullion seated proud along the dorsal crown `s3 -> s4 -> s5`
  const p3 = hull.point(3, 0);
  const p4 = hull.point(4, 0);
  const p5 = hull.point(5, 0);
  const canopyBow = sweepTube(
    'canopy_center_mullion',
    [
      [p3[0], qMm(p3[1] + 0.014), qMm(p3[2] + 0.014)],
      [p4[0], qMm(p4[1] + 0.014), qMm(p4[2] + 0.012)],
      [p5[0], qMm(p5[1] + 0.014), qMm(p5[2] - 0.016)],
    ],
    0.016,
    4,
    6,
    mats.canopyFrame
  );
  chassisGroup.add(canopyGlass, canopyBow);

  // 5. Left & Right Hinged Scout Cabin Doors (`s2..s3`, strips `2,3` & `8,9`, exact `s3` forward A-pillar hinge!)
  for (const s of [1, -1] as const) {
    const dName = s > 0 ? 'door_fl' : 'door_fr';
    const hingePt = hull.point(3, s > 0 ? 3 : 9);
    const doorPivot: [number, number, number] = [hingePt[0], hingePt[1], hingePt[2]];
    const doorGroup = new THREE.Group();
    doorGroup.name = dName;
    doorGroup.position.set(...doorPivot);

    // Lower solid door skin (`strip 3` port / `strip 8` stbd) + upper window glass (`strip 2` / `strip 9`)
    const lowerDoor = extractHullPanel(
      hull,
      `${dName}_lower`,
      [{ s0: 2, s1: 3, strips: s > 0 ? [3] : [8] }],
      wallT,
      mats.door,
      doorPivot
    );
    const doorWindow = extractHullPanel(
      hull,
      `${dName}_window`,
      [{ s0: 2, s1: 3, strips: s > 0 ? [2] : [9] }],
      0.008,
      mats.glass,
      doorPivot
    );
    doorGroup.add(lowerDoor, doorWindow);
    chassisGroup.add(doorGroup);
    registerPart(doorGroup, 18, [doorPivot[0], doorPivot[1], qMm(doorPivot[2] - 0.36 * fS)], true);

    joints.push({
      nodeName: dName,
      connectedNodeName: 'Chassis',
      role: s > 0 ? 'door_fl' : 'door_fr',
      kind: 'revolute',
      axis: [0, 1, 0],
      limits: s > 0 ? [-1.18, 0] : [0, 1.18],
      stiffness: 65,
      damping: 12,
      massKg: 18,
      breakawayImpulseNs: 2200,
      colliderSize: [0.12, 0.82, qMm(0.82 * fS)],
    });
  }

  // 6. Dorsal Turboshaft Doghouse Fairing + Twin Angled Exhaust Stacks + Precision Rotor Mast
  const mastYTop = qMm(baseY + 1.72);
  const mastHeight = qMm(mastYTop - (baseY + 1.24));
  const doghouse = new THREE.Group();
  doghouse.name = 'turboshaft_doghouse';
  doghouse.position.set(0, qMm(baseY + 1.32), qMm(-0.42 * fS));
  doghouse.add(buildChamferBox('doghouse_cowl', [0.58, 0.28, 1.18 * fS], 0.055, mats.spine));
  doghouse.add(buildChamferBox('doghouse_intake_scoop', [0.42, 0.16, 0.34 * fS], 0.035, mats.intake, { pos: [0, 0.08, 0.48 * fS] }));
  for (const s of [1, -1] as const) {
    const exhaust = revolveProfile(
      `turboshaft_exhaust_${s > 0 ? 'l' : 'r'}`,
      [
        [0.055, 0.16],
        [0.082, 0.16],
        [0.088, -0.08],
        [0.075, -0.18],
        [0, -0.18],
      ],
      10,
      mats.bell,
      {
        pos: [s * 0.24, 0.06, -0.52 * fS],
        rot: [-1.18, 0, -s * 0.34],
      }
    );
    doghouse.add(exhaust);
  }
  chassisGroup.add(doghouse);
  registerPart(doghouse, 95, [0, qMm(baseY + 1.34), qMm(-0.48 * fS)]);

  // Rotor mast whose exact top face meets `main_rotor` hub Y (`mastYTop`) within 0.0 mm!
  const mastMesh = revolveProfile(
    'rotor_mast',
    [
      [0, mastHeight * 0.5],
      [0.068, mastHeight * 0.5],
      [0.068, -mastHeight * 0.15],
      [0.115, -mastHeight * 0.35],
      [0.135, -mastHeight * 0.5],
      [0, -mastHeight * 0.5],
    ],
    12,
    mats.hub,
    { pos: [0, qMm(baseY + 1.24 + mastHeight * 0.5), qMm(-0.12 * fS)] }
  );
  chassisGroup.add(mastMesh);

  // 7. Breakaway Tapering Tail Boom (`tail_boom`) + Airfoil Vertical Fin + T-Tail Horizontal Stabilizer
  const boomRootZ = qMm(-1.36 * fS);
  const boomLen = qMm(2.68 * fS);
  const tailBoom = new THREE.Group();
  tailBoom.name = 'tail_boom';
  tailBoom.position.set(0, qMm(baseY + 0.62), boomRootZ);

  const boomHull = buildIndexedCraftHull([
    {
      z: -boomLen,
      yBot: -0.05,
      yChineLow: -0.02,
      yBelt: 0.03,
      yShoulder: 0.09,
      yCrown: 0.13,
      wBelly: 0.05,
      wChineLow: 0.08,
      wBelt: 0.095,
      wShoulder: 0.08,
      wCrown: 0.05,
    },
    {
      z: -boomLen * 0.52,
      yBot: -0.11,
      yChineLow: -0.05,
      yBelt: 0.03,
      yShoulder: 0.13,
      yCrown: 0.19,
      wBelly: 0.09,
      wChineLow: 0.14,
      wBelt: 0.165,
      wShoulder: 0.14,
      wCrown: 0.085,
    },
    {
      z: 0,
      yBot: -0.24,
      yChineLow: -0.14,
      yBelt: 0.0,
      yShoulder: 0.16,
      yCrown: 0.25,
      wBelly: 0.16,
      wChineLow: 0.23,
      wBelt: 0.27,
      wShoulder: 0.22,
      wCrown: 0.13,
    },
  ]);
  const boomTube = extractHullPanel(boomHull, 'tail_boom_skin', [{ s0: 0, s1: 2, strips: HULL_STRIPS.ALL }], 0.014, mats.tail);
  const boomTipCap = buildHullStationBulkhead(boomHull, 'tail_boom_cap', 0, false, 0.012, mats.tail);

  const vFinUpper = buildAirfoilTailSurface({
    name: 'tail_vfin_upper',
    vertical: true,
    span: 0.88,
    rootChord: 0.56,
    tipChord: 0.28,
    sweepBack: 0.34,
    mat: mats.fin,
    tipMat: mats.wingTip,
  });
  vFinUpper.position.set(0, 0.08, qMm(-boomLen + 0.24));

  const vFinVentral = buildAirfoilTailSurface({
    name: 'tail_vfin_ventral',
    vertical: true,
    cantAngleRad: Math.PI,
    span: 0.36,
    rootChord: 0.42,
    tipChord: 0.2,
    sweepBack: 0.18,
    mat: mats.fin,
  });
  vFinVentral.position.set(0, -0.04, qMm(-boomLen + 0.24));

  const hStabR = buildAirfoilTailSurface({
    name: 'tail_hstab_l',
    vertical: false,
    span: 0.72 * wS,
    rootChord: 0.34,
    tipChord: 0.22,
    sweepBack: 0.12,
    mat: mats.fin,
    tipMat: mats.wingTip,
  });
  hStabR.position.set(0.04, 0.88, qMm(-boomLen - 0.04));

  const hStabL = buildAirfoilTailSurface({
    name: 'tail_hstab_r',
    vertical: false,
    span: -0.72 * wS,
    rootChord: 0.34,
    tipChord: 0.22,
    sweepBack: 0.12,
    mat: mats.fin,
    tipMat: mats.wingTip,
  });
  hStabL.position.set(-0.04, 0.88, qMm(-boomLen - 0.04));

  tailBoom.add(boomTube, boomTipCap, vFinUpper, vFinVentral, hStabR, hStabL);
  chassisGroup.add(tailBoom);
  registerPart(tailBoom, 72, [0, qMm(baseY + 0.68), qMm(boomRootZ - boomLen * 0.5)], true);

  joints.push({
    nodeName: 'tail_boom',
    connectedNodeName: 'Chassis',
    role: 'bumper',
    kind: 'fixed',
    axis: [0, 1, 0],
    limits: [0, 0],
    stiffness: 0,
    damping: 0,
    massKg: 72,
    breakawayImpulseNs: 3400,
    colliderSize: [0.46, 0.86, boomLen],
  });

  // 8. Tubular Landing Skids + 4 Contact Caster Wheels
  for (const s of [1, -1] as const) {
    const skid = buildTubularSkidGear({
      name: `skid_${s > 0 ? 'l' : 'r'}`,
      side: s,
      length: qMm(2.64 * fS),
      strutHeight: qMm(baseY + 0.12),
      inwardCant: 0.34 * wS,
      mats,
    });
    skid.position.set(qMm(s * 0.82 * wS), 0.04, qMm(0.14 * fS));
    chassisGroup.add(skid);
  }
  const skidWheelScale = 0.36;
  const skidWheelY = qMm(loadout.wheelPuck.radius * skidWheelScale);
  const skidWheelX = qMm(0.82 * wS + 0.036 + loadout.wheelPuck.width * skidWheelScale * 0.5 + 0.012);
  addGearWheel('wheel_fl', skidWheelX, skidWheelY, 0.64 * fS, true, false, skidWheelScale);
  addGearWheel('wheel_fr', -skidWheelX, skidWheelY, 0.64 * fS, true, false, skidWheelScale);
  addGearWheel('wheel_rl', skidWheelX, skidWheelY, -0.34 * fS, false, true, skidWheelScale);
  addGearWheel('wheel_rr', -skidWheelX, skidWheelY, -0.34 * fS, false, true, skidWheelScale);

  // 9. Optional Breakaway Stub-Wing Pylons & Ordnance Pods (`pylon_pod_l`, `pylon_pod_r`)
  for (const s of [1, -1] as const) {
    const sockName = s > 0 ? 'Socket_Pylon_L' : 'Socket_Pylon_R';
    const sockPos: [number, number, number] = [qMm(s * 1.18 * wS), qMm(baseY + 0.38), qMm(-0.14 * fS)];
    addSocket(sockName, sockPos, 0x38bdf8);
    if (loadout.wingtipPods) {
      const stubWing = buildChamferBox(`stub_wing_${s > 0 ? 'l' : 'r'}`, [0.62 * wS, 0.075, 0.42], 0.02, mats.wing, {
        pos: [s * 0.92 * wS, baseY + 0.54, -0.14 * fS],
        rot: [0, 0, -s * 0.08],
      });
      chassisGroup.add(stubWing);

      const podName = `pylon_pod_${s > 0 ? 'l' : 'r'}`;
      const podGrp = buildAeroPodAssembly({
        name: podName,
        radius: 0.14,
        length: 0.92,
        strutHeight: 0.1,
        mats,
      });
      podGrp.position.set(...sockPos);
      chassisGroup.add(podGrp);
      registerPart(podGrp, 26, sockPos, true);
      joints.push({
        nodeName: podName,
        connectedNodeName: 'Chassis',
        role: 'bumper',
        kind: 'fixed',
        axis: [0, 1, 0],
        limits: [0, 0],
        stiffness: 0,
        damping: 0,
        massKg: 26,
        breakawayImpulseNs: 1500,
        colliderSize: [0.3, 0.32, 0.92],
      });
    } else {
      vacantSockets.push({ name: sockName, position: sockPos, size: [0.3, 0.32, 0.92] });
    }
  }

  // 10. Dual-Seat Scout Cockpit Interior
  buildDetailedCockpit({
    chassisGroup,
    xSeat: 0.25,
    ySeat: baseY + 0.18,
    zSeat: 0.32 * fS,
    dual: true,
    seatStyle: loadout.seatStyle,
    mats,
    registerPart,
    addSocket,
  });

  // 11. Main Swashplate Rotor (`main_rotor`) & Anti-Torque Tail Rotor (`tail_rotor`)
  const mainRotorPos: [number, number, number] = [0, mastYTop, qMm(-0.12 * fS)];
  const mainRotor = buildArticulatedRotorAssembly({
    name: 'main_rotor',
    bladeCount: loadout.rotorBladeCount,
    radius: qMm(2.68 * wS),
    chord: 0.22,
    mats,
    hasSwashplate: true,
    spinnerHeight: 0.19,
  });
  addThrusterNode(
    {
      name: 'main_rotor',
      position: mainRotorPos,
      rotation: [0, 0, 0],
      maxThrust: Math.round(16500 * tScale),
      torqueRatio: 0.16,
      invertThrust: false,
      invertTorque: false,
      spinVisual: true,
      boostMultiplier: boostMult,
      idleSpin: 18,
      roleTag: 'main_rotor',
    },
    mainRotor
  );

  const tailRotorZ = qMm(boomRootZ - boomLen + 0.18);
  const tailRotorPos: [number, number, number] = [0.16, qMm(baseY + 0.88), tailRotorZ];
  const tailRotor = buildArticulatedRotorAssembly({
    name: 'tail_rotor',
    bladeCount: 4,
    radius: 0.56,
    chord: 0.095,
    mats,
    hasSwashplate: false,
    spinnerHeight: 0.09,
  });
  addThrusterNode(
    {
      name: 'tail_rotor',
      position: tailRotorPos,
      rotation: [0, 0, -Math.PI / 2],
      maxThrust: Math.round(2800 * tScale),
      torqueRatio: 0.02,
      invertThrust: false,
      invertTorque: true,
      spinVisual: true,
      boostMultiplier: 1.4,
      idleSpin: 32,
      roleTag: 'tail_rotor',
    },
    tailRotor
  );

  const chassisBoxSize: [number, number, number] = [qMm(1.52 * wS), 1.32, qMm(3.05 * fS)];
  const chassisBoxCenter: [number, number, number] = [0, qMm(baseY + 0.68), qMm(0.1 * fS)];
  chassisColliders.push(
    { name: 'HeliCabin_Col', size: chassisBoxSize, center: chassisBoxCenter },
    { name: 'HeliSkid_L_Col', size: [0.16, 0.16, qMm(2.4 * fS)], center: [qMm(0.82 * wS), qMm(skidWheelY + 0.08), qMm(0.12 * fS)] },
    { name: 'HeliSkid_R_Col', size: [0.16, 0.16, qMm(2.4 * fS)], center: [qMm(-0.82 * wS), qMm(skidWheelY + 0.08), qMm(0.12 * fS)] }
  );

  return {
    chassisBoxSize,
    chassisBoxCenter,
    droneTune: {
      controlMode: 'VELOCITY',
      maxYawRate: 2.6,
      maxHorizSpeed: 32,
      maxVertSpeed: 11,
      maxTiltAngle: 0.52,
      airDragFactor: 0.12,
      TILT_P: 13.5,
      TILT_D: 3.1,
      YAW_VEL_P: 5.2,
      HORIZ_VEL_P: 1.35,
      VERT_VEL_P: 2.3,
    },
  };
}
