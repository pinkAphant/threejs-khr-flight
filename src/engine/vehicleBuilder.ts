import * as THREE from 'three';
import type { KhrDroneConfig, KhrFlightConfig } from '@khr3/core';
import {
  ARCHETYPE_SPECS,
  resolvePanelColor,
  type ChassisColliderBox,
  type EcctrlPropellerMeta,
  type EcctrlWheelMeta,
  type FinishPresetId,
  type KhrJointSpec,
  type MassSummary,
  type PartOffsetMap,
  type VehicleArchetypeId,
  type VehicleLoadout,
} from './vehicleSpecs';
import { computeCompositeMass, disposeObjectTree, type PartMassItem } from './massInertia';
import { buildWheelPuckGroup } from './wheelMaker';

export interface VacantSocketPreview {
  name: string;
  position: [number, number, number];
  size: [number, number, number];
}

export interface BuiltVehicleRig {
  archetype?: VehicleArchetypeId;
  root: THREE.Group;
  chassisGroup: THREE.Group;
  partsByName: Map<string, THREE.Object3D>;
  joints: KhrJointSpec[];
  wheels: EcctrlWheelMeta[];
  thrusters: EcctrlPropellerMeta[];
  mass: MassSummary;
  engineHp: number;
  chassisBoxSize: [number, number, number];
  chassisBoxCenter: [number, number, number];
  chassisColliders: ChassisColliderBox[];
  aeroCenter?: [number, number, number];
  droneTune?: Partial<KhrDroneConfig>;
  flightTune?: Partial<KhrFlightConfig>;
  ikDots: { name: string; position: [number, number, number]; color: number }[];
  vacantSockets?: VacantSocketPreview[];
  dispose: () => void;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function makeMat(
  name: string,
  color: number,
  flatShading: boolean,
  opts?: { roughness?: number; metalness?: number; transparent?: boolean; opacity?: number; emissive?: number }
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name,
    color,
    roughness: opts?.roughness ?? 0.48,
    metalness: opts?.metalness ?? 0.2,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
    emissive: opts?.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts?.emissive ? 0.65 : 0,
    flatShading,
    side: opts?.transparent ? THREE.DoubleSide : THREE.FrontSide,
  });
}

function addBox(
  parent: THREE.Object3D,
  name: string,
  size: [number, number, number],
  pos: [number, number, number],
  mat: THREE.Material,
  rot?: [number, number, number]
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(size[0], size[1], size[2]);
  const g = geo.toNonIndexed();
  geo.dispose();
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addCyl(
  parent: THREE.Object3D,
  name: string,
  rTop: number,
  rBot: number,
  height: number,
  segs: number,
  pos: [number, number, number],
  mat: THREE.Material,
  rot?: [number, number, number]
): THREE.Mesh {
  const raw = new THREE.CylinderGeometry(rTop, rBot, height, segs);
  const g = raw.toNonIndexed();
  raw.dispose();
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/**
 * Builds a tapered lofted prism along Z (`z0` -> `z1`) with cross-section half-widths/heights,
 * giving aircraft fuselages, noses, tail booms, and swept wings crisp faceted CAD lines.
 */
function buildTaperedSectionGeo(
  w0: number,
  h0: number,
  y0: number,
  z0: number,
  w1: number,
  h1: number,
  y1: number,
  z1: number,
  x0 = 0,
  x1 = 0
): THREE.BufferGeometry {
  // 8 corners: back (z0) & front (z1), octagonal/chamfered or box
  const p = [
    // z0 ring (0..3): BL, BR, TR, TL (+X is Left, -X is Right)
    [x0 + w0 * 0.5, y0 - h0 * 0.5, z0],
    [x0 - w0 * 0.5, y0 - h0 * 0.5, z0],
    [x0 - w0 * 0.42, y0 + h0 * 0.5, z0],
    [x0 + w0 * 0.42, y0 + h0 * 0.5, z0],
    // z1 ring (4..7)
    [x1 + w1 * 0.5, y1 - h1 * 0.5, z1],
    [x1 - w1 * 0.5, y1 - h1 * 0.5, z1],
    [x1 - w1 * 0.42, y1 + h1 * 0.5, z1],
    [x1 + w1 * 0.42, y1 + h1 * 0.5, z1],
  ] as const;

  const quads: [number, number, number, number][] = [
    [0, 1, 2, 3], // z0 cap (facing -Z)
    [7, 6, 5, 4], // z1 cap (facing +Z)
    [3, 2, 6, 7], // top (+Y)
    [0, 4, 5, 1], // bottom (-Y)
    [0, 3, 7, 4], // left (+X)
    [2, 1, 5, 6], // right (-X)
  ];

  const pos: number[] = [];
  const nrm: number[] = [];
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  const centroid = new THREE.Vector3((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
  const mid = new THREE.Vector3();

  const pushTri = (ia: number, ib: number, ic: number) => {
    va.set(p[ia][0], p[ia][1], p[ia][2]);
    vb.set(p[ib][0], p[ib][1], p[ib][2]);
    vc.set(p[ic][0], p[ic][1], p[ic][2]);
    e1.subVectors(vb, va);
    e2.subVectors(vc, va);
    fn.crossVectors(e1, e2);
    if (fn.lengthSq() < 1e-10) return;
    fn.normalize();
    mid.copy(va).add(vb).add(vc).multiplyScalar(1 / 3).sub(centroid);
    if (fn.dot(mid) < 0) {
      fn.negate();
      pos.push(va.x, va.y, va.z, vc.x, vc.y, vc.z, vb.x, vb.y, vb.z);
    } else {
      pos.push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z);
    }
    nrm.push(fn.x, fn.y, fn.z, fn.x, fn.y, fn.z, fn.x, fn.y, fn.z);
  };

  for (const [a, b, c, d] of quads) {
    pushTri(a, b, c);
    pushTri(a, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return geo;
}

/**
 * Builds a swept trapezoidal wing panel from root `(xRoot, zRootLead, zRootTrail, thickRoot)`
 * to tip `(xTip, zTipLead, zTipTrail, thickTip)` with dihedral `dihedralY`.
 */
function buildSweptWingGeo(
  xRoot: number,
  zRootLead: number,
  zRootTrail: number,
  tRoot: number,
  xTip: number,
  zTipLead: number,
  zTipTrail: number,
  tTip: number,
  dihedralY = 0
): THREE.BufferGeometry {
  const p = [
    [xRoot, -tRoot * 0.45, zRootTrail],
    [xRoot, -tRoot * 0.45, zRootLead],
    [xRoot, tRoot * 0.55, zRootLead],
    [xRoot, tRoot * 0.55, zRootTrail],
    [xTip, dihedralY - tTip * 0.45, zTipTrail],
    [xTip, dihedralY - tTip * 0.45, zTipLead],
    [xTip, dihedralY + tTip * 0.55, zTipLead],
    [xTip, dihedralY + tTip * 0.55, zTipTrail],
  ] as const;

  const centroid = new THREE.Vector3(
    (xRoot + xTip) * 0.5,
    dihedralY * 0.5,
    (zRootLead + zRootTrail + zTipLead + zTipTrail) * 0.25
  );
  const quads: [number, number, number, number][] = [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [3, 2, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [0, 3, 7, 4],
  ];

  const pos: number[] = [];
  const nrm: number[] = [];
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3(), mid = new THREE.Vector3();

  const pushTri = (ia: number, ib: number, ic: number) => {
    va.set(p[ia][0], p[ia][1], p[ia][2]);
    vb.set(p[ib][0], p[ib][1], p[ib][2]);
    vc.set(p[ic][0], p[ic][1], p[ic][2]);
    e1.subVectors(vb, va);
    e2.subVectors(vc, va);
    fn.crossVectors(e1, e2);
    if (fn.lengthSq() < 1e-10) return;
    fn.normalize();
    mid.copy(va).add(vb).add(vc).multiplyScalar(1 / 3).sub(centroid);
    if (fn.dot(mid) < 0) {
      fn.negate();
      pos.push(va.x, va.y, va.z, vc.x, vc.y, vc.z, vb.x, vb.y, vb.z);
    } else {
      pos.push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z);
    }
    nrm.push(fn.x, fn.y, fn.z, fn.x, fn.y, fn.z, fn.x, fn.y, fn.z);
  };

  for (const [a, b, c, d] of quads) {
    pushTri(a, b, c);
    pushTri(a, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return geo;
}

/**
 * Builds a spinning rotor / propeller assembly whose shaft is local `+Y` (matching `<ThrustPropeller>`).
 */
function buildSpinningRotorGroup(
  name: string,
  radius: number,
  bladeCount: number,
  hubMat: THREE.Material,
  bladeMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  g.name = name;

  const bladeGroup = new THREE.Group();
  bladeGroup.name = `${name}_blade`;
  g.add(bladeGroup);

  addCyl(bladeGroup, `${name}_hub`, radius * 0.11, radius * 0.14, Math.max(0.06, radius * 0.14), 8, [0, 0, 0], hubMat);

  const count = Math.max(2, Math.min(6, Math.round(bladeCount)));
  const chord = Math.max(0.055, radius * 0.12);
  const thick = Math.max(0.014, radius * 0.022);
  const len = radius * 0.92;
  for (let i = 0; i < count; i++) {
    const yaw = (i * Math.PI * 2) / count;
    const arm = new THREE.Group();
    arm.rotation.y = yaw;
    addBox(arm, `${name}_b${i}`, [chord, thick, len], [0, 0, len * 0.52], bladeMat, [0, 0, 0.12]);
    bladeGroup.add(arm);
  }
  return g;
}

/**
 * Builds a static rocket bell / turbofan / RCS nozzle oriented so local `+Y` is the thrust direction
 * and local `-Y` is the open nozzle bell exit (where exhaust plumes emerge!).
 */
function buildBoosterNozzleGroup(
  name: string,
  exitRadius: number,
  length: number,
  bellMat: THREE.Material,
  coreMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  // Bell widens toward -Y (exhaust exit) and narrows toward +Y (combustion throat)
  addCyl(g, `${name}_bell`, exitRadius * 0.52, exitRadius, length, 10, [0, -length * 0.35, 0], bellMat);
  addCyl(g, `${name}_throat`, exitRadius * 0.58, exitRadius * 0.58, length * 0.38, 10, [0, length * 0.12, 0], bellMat);
  addCyl(g, `${name}_core`, exitRadius * 0.42, exitRadius * 0.72, 0.03, 10, [0, -length * 0.78, 0], coreMat);
  return g;
}

export function buildProceduralVehicle(
  loadout: VehicleLoadout,
  offsets: PartOffsetMap = {}
): BuiltVehicleRig {
  const spec = ARCHETYPE_SPECS[loadout.archetype] ?? ARCHETYPE_SPECS.helicopter;
  const flat = loadout.finish !== 'factory-gloss';
  const fS = loadout.fuselageScale;
  const wS = loadout.wingspanScale;
  const liftY = loadout.rideHeightM;
  const tScale = loadout.thrusterScale;
  const boostMult = loadout.boostMultiplier;

  const root = new THREE.Group();
  root.name = `KHR_${spec.id.replace(/-/g, '_')}`;

  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'Chassis';
  root.add(chassisGroup);

  const partsByName = new Map<string, THREE.Object3D>();
  const joints: KhrJointSpec[] = [];
  const wheels: EcctrlWheelMeta[] = [];
  const thrusters: EcctrlPropellerMeta[] = [];
  const chassisColliders: ChassisColliderBox[] = [];
  const ikDots: { name: string; position: [number, number, number]; color: number }[] = [];
  const vacantSockets: VacantSocketPreview[] = [];
  const massItems: PartMassItem[] = [];

  const mats = {
    chassis: makeMat('Mat_Chassis', resolvePanelColor('chassis', loadout.finish), flat, { roughness: 0.65 }),
    nose: makeMat('Mat_Nose', resolvePanelColor('nose_cone', loadout.finish), flat),
    mid: makeMat('Mat_Fuselage', resolvePanelColor('fuselage_mid', loadout.finish), flat),
    tail: makeMat('Mat_TailBoom', resolvePanelColor('tail_boom', loadout.finish), flat),
    wing: makeMat('Mat_Wing', resolvePanelColor('wing_main', loadout.finish), flat),
    flap: makeMat('Mat_Flap', resolvePanelColor('wing_flap', loadout.finish), flat),
    fin: makeMat('Mat_Fin', resolvePanelColor('tail_fin', loadout.finish), flat),
    canopyFrame: makeMat('Mat_CanopyFrame', resolvePanelColor('canopy_frame', loadout.finish), flat),
    ramp: makeMat('Mat_Ramp', resolvePanelColor('cargo_ramp', loadout.finish), flat),
    glass: makeMat('Mat_Glass', 0x7dd3fc, flat, { roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.34 }),
    hub: makeMat('Mat_RotorHub', resolvePanelColor('rotor_hub', loadout.finish), flat, { metalness: 0.5 }),
    blade: makeMat('Mat_RotorBlade', resolvePanelColor('rotor_blade', loadout.finish), flat, { metalness: 0.35 }),
    bell: makeMat('Mat_NozzleBell', resolvePanelColor('nozzle_bell', loadout.finish), flat, { metalness: 0.65, roughness: 0.35 }),
    core: makeMat('Mat_NozzleCore', 0x38bdf8, flat, { emissive: 0x0284c7 }),
    rcs: makeMat('Mat_RcsPod', resolvePanelColor('rcs_pod', loadout.finish), flat, { metalness: 0.5 }),
    strut: makeMat('Mat_Strut', resolvePanelColor('skid_strut', loadout.finish), flat, { metalness: 0.45 }),
    pylon: makeMat('Mat_Pylon', resolvePanelColor('pylon_pod', loadout.finish), flat),
    seat: makeMat('Mat_Seat', resolvePanelColor('interior_seat', loadout.finish), flat),
    dash: makeMat('Mat_Dash', resolvePanelColor('interior_dash', loadout.finish), flat),
    stick: makeMat('Mat_Stick', resolvePanelColor('interior_stick', loadout.finish), flat),
    engine: makeMat('Mat_Engine', resolvePanelColor('engine', loadout.finish), flat, { metalness: 0.4 }),
    tank: makeMat('Mat_FuelTank', resolvePanelColor('fuel_tank', loadout.finish), flat),
  };

  const registerPart = (obj: THREE.Object3D, massKg: number, center: [number, number, number], articulated = false) => {
    const off = offsets[obj.name];
    if (off) obj.position.set(obj.position.x + off[0], obj.position.y + off[1], obj.position.z + off[2]);
    partsByName.set(obj.name, obj);
    massItems.push({ massKg, center, articulated });
  };

  const addSocket = (name: string, pos: [number, number, number], color: number) => {
    const s = new THREE.Object3D();
    s.name = name;
    s.position.set(pos[0], pos[1], pos[2]);
    chassisGroup.add(s);
    ikDots.push({ name, position: [r3(pos[0]), r3(pos[1]), r3(pos[2])], color });
  };

  const addGearWheel = (
    name: string,
    wx: number,
    wy: number,
    wz: number,
    steer: boolean,
    drive: boolean,
    scaleR = 1.0
  ) => {
    if (!loadout.landingGear) return;
    const r = r3(loadout.wheelPuck.radius * scaleR);
    const w = r3(loadout.wheelPuck.width * scaleR);
    const side: 1 | -1 = wx >= 0 ? 1 : -1;
    const wg = buildWheelPuckGroup({ ...loadout.wheelPuck, radius: r, width: w }, side, name, flat);
    wg.position.set(wx, wy, wz);
    root.add(wg);
    partsByName.set(name, wg);
    const travel = r3(loadout.suspensionTravelM);
    const isNose = steer && !drive;
    const driveMain = loadout.drivetrain === 'rwd' || loadout.drivetrain === 'awd';
    const driveNose = loadout.drivetrain === 'fwd' || loadout.drivetrain === 'awd';
    const driveWheel = isNose ? driveNose : driveMain;
    wheels.push({
      name,
      position: [r3(wx), r3(wy), r3(wz)],
      radius: r,
      width: w,
      travel,
      sag: r3(Math.min(travel * 0.35, 0.1)),
      steer,
      drive: driveWheel,
      brake: true,
      driveTorqueWeight: driveWheel ? 1 : 0,
      tireGripFactor: 1.45,
    });
  };

  const addThrusterNode = (
    meta: EcctrlPropellerMeta,
    node: THREE.Object3D
  ) => {
    node.position.set(meta.position[0], meta.position[1], meta.position[2]);
    node.rotation.set(meta.rotation[0], meta.rotation[1], meta.rotation[2]);
    const off = offsets[meta.name];
    if (off) {
      node.position.x += off[0];
      node.position.y += off[1];
      node.position.z += off[2];
      meta.position = [r3(node.position.x), r3(node.position.y), r3(node.position.z)];
    }
    chassisGroup.add(node);
    partsByName.set(meta.name, node);
    thrusters.push(meta);
  };

  const addPilotCockpit = (xSeat: number, ySeat: number, zSeat: number, dual = false) => {
    const isBench = dual && loadout.seatStyle === 'bench';
    if (isBench) {
      const spanW = Math.abs(xSeat) * 2 + 0.44;
      const bGrp = new THREE.Group();
      bGrp.name = 'seat_bench';
      bGrp.position.set(0, ySeat, zSeat);
      addBox(bGrp, 'seat_bench_cushion', [spanW, 0.08, 0.44], [0, 0, 0], mats.seat);
      addBox(bGrp, 'seat_bench_back', [spanW - 0.04, 0.56, 0.08], [0, 0.28, -0.18], mats.seat, [-0.14, 0, 0]);
      chassisGroup.add(bGrp);
      registerPart(bGrp, 34, [0, ySeat + 0.15, zSeat]);
      addSocket('Socket_Seat', [xSeat, ySeat + 0.12, zSeat], 0xe879f9);
      addSocket('IK_Hips_Pilot', [xSeat, ySeat + 0.12, zSeat], 0xe879f9);
      addSocket('IK_Hips_Copilot', [-xSeat, ySeat + 0.12, zSeat], 0xe879f9);
    } else {
      const seats = dual ? [xSeat, -xSeat] : [0];
      seats.forEach((sx, idx) => {
        const sGrp = new THREE.Group();
        sGrp.name = idx === 0 ? 'seat_fl' : 'seat_fr';
        sGrp.position.set(sx, ySeat, zSeat);
        const backH = loadout.seatStyle === 'bench' ? 0.46 : 0.58;
        addBox(sGrp, `${sGrp.name}_cushion`, [0.42, 0.08, 0.44], [0, 0, 0], mats.seat);
        addBox(sGrp, `${sGrp.name}_back`, [0.4, backH, 0.08], [0, backH * 0.5, -0.18], mats.seat, [-0.14, 0, 0]);
        if (loadout.seatStyle === 'bucket') {
          addBox(sGrp, `${sGrp.name}_headrest`, [0.24, 0.16, 0.09], [0, backH + 0.08, -0.22], mats.seat);
        }
        chassisGroup.add(sGrp);
        registerPart(sGrp, 18, [sx, ySeat + 0.15, zSeat]);
        if (idx === 0) {
          addSocket('Socket_Seat', [sx, ySeat + 0.12, zSeat], 0xe879f9);
          addSocket('IK_Hips_Pilot', [sx, ySeat + 0.12, zSeat], 0xe879f9);
        } else {
          addSocket('IK_Hips_Copilot', [sx, ySeat + 0.12, zSeat], 0xe879f9);
        }
      });
    }

    const stick = new THREE.Group();
    stick.name = 'steering_wheel';
    stick.position.set(dual ? xSeat : 0, ySeat + 0.22, zSeat + 0.36);
    addCyl(stick, 'flight_stick_shaft', 0.018, 0.022, 0.28, 6, [0, 0, 0], mats.stick, [0.15, 0, 0]);
    addBox(stick, 'flight_stick_grip', [0.16, 0.05, 0.05], [0, 0.14, 0.02], mats.stick);
    chassisGroup.add(stick);
    registerPart(stick, 4, [stick.position.x, stick.position.y, stick.position.z]);
    addSocket('IK_Hand_Yoke_L', [stick.position.x + 0.07, stick.position.y + 0.14, stick.position.z], 0x38bdf8);
    addSocket('IK_Hand_Yoke_R', [stick.position.x - 0.07, stick.position.y + 0.14, stick.position.z], 0x38bdf8);
    addSocket('Socket_Exit', [1.45, ySeat + 0.2, zSeat], 0x4ade80);
  };

  let chassisBoxSize: [number, number, number] = [1.8, 1.2, 5.0];
  let chassisBoxCenter: [number, number, number] = [0, 1.0, 0];
  let aeroCenter: [number, number, number] | undefined;
  let droneTune: Partial<KhrDroneConfig> | undefined;
  let flightTune: Partial<KhrFlightConfig> | undefined;

  // ============================================================================
  // 1. HELICOPTER (Main Overhead Rotor + Stabilizing Side Anti-Torque Tail Rotor)
  // ============================================================================
  if (spec.id === 'helicopter') {
    const baseY = 0.58 + liftY;
    // Bubble nose + cabin + engine deck + tail boom
    const nose = new THREE.Mesh(
      buildTaperedSectionGeo(1.28 * wS, 0.96, baseY + 0.42, 0.45 * fS, 0.72 * wS, 0.52, baseY + 0.24, 1.95 * fS),
      mats.nose
    );
    nose.name = 'heli_nose';
    nose.castShadow = true;
    chassisGroup.add(nose);
    registerPart(nose, 120, [0, baseY + 0.34, 1.2 * fS]);

    const cabin = new THREE.Mesh(
      buildTaperedSectionGeo(1.36 * wS, 1.12, baseY + 0.52, -0.95 * fS, 1.28 * wS, 0.96, baseY + 0.42, 0.45 * fS),
      mats.mid
    );
    cabin.name = 'heli_cabin';
    cabin.castShadow = true;
    chassisGroup.add(cabin);
    registerPart(cabin, 260, [0, baseY + 0.48, -0.25 * fS]);

    // Bubble canopy glass
    const glass = new THREE.Mesh(
      buildTaperedSectionGeo(1.18 * wS, 0.56, baseY + 0.86, 0.35 * fS, 0.68 * wS, 0.32, baseY + 0.52, 1.75 * fS),
      mats.glass
    );
    glass.name = 'canopy_glass';
    chassisGroup.add(glass);
    registerPart(glass, 26, [0, baseY + 0.72, 1.05 * fS]);

    // Top turboshaft doghouse + mast
    addBox(chassisGroup, 'engine', [0.74 * wS, 0.38, 1.35 * fS], [0, baseY + 1.22, -0.35 * fS], mats.engine);
    addCyl(chassisGroup, 'rotor_mast', 0.08, 0.11, 0.46, 8, [0, baseY + 1.56, -0.1 * fS], mats.strut);
    addBox(chassisGroup, 'fuel_tank', [0.86 * wS, 0.34, 0.85 * fS], [0, baseY + 0.24, -0.45 * fS], mats.tank);

    // Tapered tail boom + swept vertical fin
    const boom = new THREE.Mesh(
      buildTaperedSectionGeo(0.32, 0.34, baseY + 0.76, -3.75 * fS, 0.68, 0.62, baseY + 0.68, -0.95 * fS),
      mats.tail
    );
    boom.name = 'tail_boom';
    boom.castShadow = true;
    chassisGroup.add(boom);
    registerPart(boom, 95, [0, baseY + 0.72, -2.35 * fS]);

    const vFin = new THREE.Group();
    vFin.name = 'tail_fin_v';
    vFin.position.set(0, baseY + 1.12, -3.68 * fS);
    addBox(vFin, 'tail_fin_v_mesh', [0.1, 1.05, 0.52], [0, 0, 0], mats.fin, [-0.22, 0, 0]);
    chassisGroup.add(vFin);
    registerPart(vFin, 18, [0, baseY + 1.12, -3.68 * fS], true);
    joints.push({
      nodeName: 'tail_fin_v',
      connectedNodeName: 'Chassis',
      role: 'static_part',
      kind: 'fixed',
      axis: [0, 1, 0],
      limits: [0, 0],
      stiffness: 0,
      damping: 0,
      massKg: 18,
      breakawayImpulseNs: 1800,
      colliderSize: [0.12, 1.02, 0.56],
    });

    const hStab = new THREE.Group();
    hStab.name = 'tail_stabilizer_h';
    hStab.position.set(0, baseY + 0.78, -3.1 * fS);
    addBox(hStab, 'tail_stabilizer_h_mesh', [1.15 * wS, 0.06, 0.28], [0, 0, 0], mats.fin);
    chassisGroup.add(hStab);
    registerPart(hStab, 10, [0, baseY + 0.78, -3.1 * fS], true);
    joints.push({
      nodeName: 'tail_stabilizer_h',
      connectedNodeName: 'Chassis',
      role: 'static_part',
      kind: 'fixed',
      axis: [0, 1, 0],
      limits: [0, 0],
      stiffness: 0,
      damping: 0,
      massKg: 10,
      breakawayImpulseNs: 1500,
      colliderSize: [1.15 * wS, 0.08, 0.28],
    });

    // Breakaway landing skids + struts (flush to belly, high above runway wheel contact)
    for (const s of [1, -1] as const) {
      const sideTag = s > 0 ? 'l' : 'r';
      const skidName = `skid_${sideTag}`;
      const sx = s * 0.86 * wS;
      const skidGrp = new THREE.Group();
      skidGrp.name = skidName;
      skidGrp.position.set(sx, 0.32, 0.15 * fS);
      addCyl(skidGrp, `skid_tube_${sideTag}`, 0.045, 0.045, 2.75 * fS, 8, [0, -0.02, 0], mats.strut, [Math.PI / 2, 0, 0]);
      addBox(skidGrp, `skid_strut_f_${sideTag}`, [0.06, 0.44, 0.06], [-sx * 0.18, 0.16, 0.6 * fS], mats.strut, [0, 0, -s * 0.35]);
      addBox(skidGrp, `skid_strut_r_${sideTag}`, [0.06, 0.44, 0.06], [-sx * 0.18, 0.16, -0.7 * fS], mats.strut, [0, 0, -s * 0.35]);
      chassisGroup.add(skidGrp);
      registerPart(skidGrp, 22, [sx, 0.38, 0.15 * fS], true);
      joints.push({
        nodeName: skidName,
        connectedNodeName: 'Chassis',
        role: 'static_part',
        kind: 'fixed',
        axis: [0, 1, 0],
        limits: [0, 0],
        stiffness: 0,
        damping: 0,
        massKg: 22,
        breakawayImpulseNs: 3200,
        colliderSize: [0.14, 0.26, 2.75 * fS],
      });
    }
    // Ground handling wheels on skids
    addGearWheel('wheel_fl', 0.88 * wS, loadout.wheelPuck.radius, 0.85 * fS, true, false, 0.75);
    addGearWheel('wheel_fr', -0.88 * wS, loadout.wheelPuck.radius, 0.85 * fS, true, false, 0.75);
    addGearWheel('wheel_rl', 0.88 * wS, loadout.wheelPuck.radius, -0.65 * fS, false, true, 0.75);
    addGearWheel('wheel_rr', -0.88 * wS, loadout.wheelPuck.radius, -0.65 * fS, false, true, 0.75);

    // Stub-wing weapon/sensor pylons mounted flush at Socket_Pylon_L/R (breakaway!)
    for (const s of [1, -1] as const) {
      const socketName = s > 0 ? 'Socket_Pylon_L' : 'Socket_Pylon_R';
      const mountPos: [number, number, number] = [r3(s * 0.66 * wS), r3(baseY + 0.38), r3(-0.15 * fS)];
      addSocket(socketName, mountPos, 0x38bdf8);
      if (loadout.wingtipPods) {
        const pName = s > 0 ? 'pylon_l' : 'pylon_r';
        const pGrp = new THREE.Group();
        pGrp.name = pName;
        pGrp.position.set(...mountPos);
        addBox(pGrp, `${pName}_wing`, [0.72 * wS, 0.08, 0.42], [s * 0.36 * wS, 0, 0], mats.wing);
        addCyl(pGrp, `${pName}_pod`, 0.13, 0.13, 0.95, 8, [s * 0.64 * wS, -0.14, 0.05], mats.pylon, [Math.PI / 2, 0, 0]);
        chassisGroup.add(pGrp);
        registerPart(pGrp, 28, [pGrp.position.x + s * 0.42 * wS, pGrp.position.y, pGrp.position.z], true);
        joints.push({
          nodeName: pName,
          connectedNodeName: 'Chassis',
          role: 'bumper',
          kind: 'fixed',
          axis: [0, 1, 0],
          limits: [0, 0],
          stiffness: 0,
          damping: 0,
          massKg: 28,
          breakawayImpulseNs: 1600,
          colliderSize: [0.75 * wS, 0.28, 0.95],
        });
      } else {
        vacantSockets.push({ name: socketName, position: mountPos, size: [r3(0.72 * wS), 0.24, 0.85] });
      }
    }

    // Hinged Left & Right Cockpit Doors
    for (const s of [1, -1] as const) {
      const dName = s > 0 ? 'door_fl' : 'door_fr';
      const dGrp = new THREE.Group();
      dGrp.name = dName;
      dGrp.position.set(s * 0.66 * wS, baseY + 0.48, 0.52 * fS);
      addBox(dGrp, `${dName}_panel`, [0.06, 0.72, 0.84], [0, 0, -0.42], mats.canopyFrame);
      chassisGroup.add(dGrp);
      registerPart(dGrp, 18, [dGrp.position.x, dGrp.position.y, dGrp.position.z - 0.42], true);
      joints.push({
        nodeName: dName,
        connectedNodeName: 'Chassis',
        role: s > 0 ? 'door_fl' : 'door_fr',
        kind: 'revolute',
        axis: [0, 1, 0],
        limits: s > 0 ? [-1.15, 0] : [0, 1.15],
        stiffness: 70,
        damping: 14,
        massKg: 18,
        breakawayImpulseNs: 1900,
        colliderSize: [0.08, 0.72, 0.84],
      });
    }

    addPilotCockpit(0.32 * wS, baseY + 0.18, 0.35 * fS, true);

    // MAIN OVERHEAD ROTOR (+Y lift + strong +Y shaft reaction torque `torqueRatio = 0.22`)
    const mainRotorPos: [number, number, number] = [0, r3(baseY + 1.78), r3(-0.1 * fS)];
    const mainRotorGrp = buildSpinningRotorGroup('main_rotor', 3.1 * wS, loadout.rotorBladeCount, mats.hub, mats.blade);
    addThrusterNode(
      {
        name: 'main_rotor',
        position: mainRotorPos,
        rotation: [0, 0, 0],
        maxThrust: Math.round(19500 * tScale),
        torqueRatio: 0.22,
        invertThrust: false,
        invertTorque: false,
        spinVisual: true,
        boostMultiplier: boostMult,
        idleSpin: 0.18,
        roleTag: 'main_rotor',
      },
      mainRotorGrp
    );

    // SIDE ANTI-TORQUE TAIL ROTOR at z = -3.68 * fS:
    // Rotated -90 deg around Z -> local +Y points along +X (`+1, 0, 0`), creating `r_z * F_x = (-3.68) * (+3600) < 0` (-Y anti-torque!)
    // Shoot this out in the Test Range (`[X]`) and the helicopter spins out violently from `main_rotor`'s +Y reaction torque!
    const tailRotorPos: [number, number, number] = [0.14, r3(baseY + 1.24), r3(-3.68 * fS)];
    const tailRotorGrp = buildSpinningRotorGroup('tail_rotor', 0.62, 4, mats.hub, mats.blade);
    addThrusterNode(
      {
        name: 'tail_rotor',
        position: tailRotorPos,
        rotation: [0, 0, -Math.PI / 2],
        maxThrust: Math.round(3600 * tScale),
        torqueRatio: 0.02,
        invertThrust: false,
        invertTorque: false,
        spinVisual: true,
        boostMultiplier: boostMult,
        idleSpin: 0.22,
        roleTag: 'tail_rotor',
      },
      tailRotorGrp
    );

    chassisBoxSize = [r3(1.42 * wS), 1.18, r3(3.4 * fS)];
    chassisBoxCenter = [0, r3(baseY + 0.56), r3(0.1 * fS)];
    chassisColliders.push(
      { name: 'Hull_Col', size: chassisBoxSize, center: chassisBoxCenter },
      { name: 'TailBoom_Col', size: [0.38, 0.44, r3(2.6 * fS)], center: [0, r3(baseY + 0.74), r3(-2.35 * fS)] }
    );
    droneTune = {
      controlMode: 'VELOCITY',
      maxYawRate: 2.4,
      maxHorizSpeed: 36,
      maxVertSpeed: 11,
      maxTiltAngle: 0.62,
      airDragFactor: 0.18,
      TILT_P: 16,
      TILT_D: 3.4,
      YAW_VEL_P: 5.5,
      HORIZ_VEL_P: 1.3,
      VERT_VEL_P: 2.4,
    };
  }

  // ============================================================================
  // 2. HEAVY QUADROTOR DRONE (4 Counter-Rotating Propellers + Belly Cargo Ramp)
  // ============================================================================
  else if (spec.id === 'quad-drone') {
    const baseY = 0.52 + liftY;
    const core = new THREE.Mesh(
      buildTaperedSectionGeo(0.96 * wS, 0.46, baseY + 0.22, -0.88 * fS, 0.78 * wS, 0.36, baseY + 0.2, 0.98 * fS),
      mats.mid
    );
    core.name = 'drone_core';
    core.castShadow = true;
    chassisGroup.add(core);
    registerPart(core, 110, [0, baseY + 0.22, 0]);

    addBox(chassisGroup, 'drone_battery_deck', [0.62 * wS, 0.18, 1.1 * fS], [0, baseY + 0.48, -0.05 * fS], mats.nose);
    addCyl(chassisGroup, 'gimbal_turret', 0.16, 0.14, 0.24, 10, [0, baseY - 0.04, 0.62 * fS], mats.canopyFrame);
    addSocket('Socket_Seat', [0, baseY + 0.58, 0], 0xe879f9);
    addSocket('Socket_Exit', [1.2, baseY + 0.2, 0], 0x4ade80);

    // Hinged Belly Cargo Bay Ramp
    const ramp = new THREE.Group();
    ramp.name = 'cargo_ramp';
    ramp.position.set(0, baseY + 0.04, -0.82 * fS);
    addBox(ramp, 'cargo_ramp_leaf', [0.68 * wS, 0.05, 0.72 * fS], [0, 0, 0.36 * fS], mats.ramp);
    chassisGroup.add(ramp);
    registerPart(ramp, 16, [0, baseY + 0.04, -0.46 * fS], true);
    joints.push({
      nodeName: 'cargo_ramp',
      connectedNodeName: 'Chassis',
      role: 'cargo_ramp',
      kind: 'revolute',
      axis: [1, 0, 0],
      limits: [-0.95, 0],
      stiffness: 65,
      damping: 12,
      massKg: 16,
      breakawayImpulseNs: 1800,
      colliderSize: [0.68 * wS, 0.06, 0.72 * fS],
    });

    const armX = 1.18 * wS;
    const armZ = 1.12 * fS;
    const corners: [string, number, number, boolean][] = [
      ['rotor_fl', armX, armZ, true],
      ['rotor_fr', -armX, armZ, false],
      ['rotor_rl', armX, -armZ, false],
      ['rotor_rr', -armX, -armZ, true],
    ];
    for (const [rName, rx, rz, invTorque] of corners) {
      const yaw = Math.atan2(rx, rz);
      const len = Math.hypot(rx, rz);
      addBox(chassisGroup, `${rName}_arm`, [0.1, 0.09, len], [rx * 0.5, baseY + 0.24, rz * 0.5], mats.chassis, [0, yaw, 0]);
      addCyl(chassisGroup, `${rName}_leg`, 0.035, 0.028, 0.42, 6, [rx * 0.78, baseY - 0.02, rz * 0.78], mats.strut);
      addGearWheel(`wheel_${rName.slice(-2)}`, rx * 0.78, loadout.wheelPuck.radius * 0.65, rz * 0.78, rz > 0, true, 0.65);

      const rg = buildSpinningRotorGroup(rName, 0.76 * wS, loadout.rotorBladeCount, mats.hub, mats.blade);
      addThrusterNode(
        {
          name: rName,
          position: [r3(rx), r3(baseY + 0.34), r3(rz)],
          rotation: [0, 0, 0],
          maxThrust: Math.round(2200 * tScale),
          torqueRatio: 0.55,
          invertThrust: false,
          invertTorque: invTorque,
          spinVisual: true,
          boostMultiplier: boostMult,
          idleSpin: 0.14,
          roleTag: 'propeller',
        },
        rg
      );
    }

    // Optional forward pusher booster pod on tactical drone!
    if (loadout.wingtipPods || loadout.addRcsPods) {
      const pusher = buildBoosterNozzleGroup('aft_booster', 0.16, 0.32, mats.bell, mats.core);
      addThrusterNode(
        {
          name: 'aft_booster',
          position: [0, r3(baseY + 0.24), r3(-1.02 * fS)],
          rotation: [Math.PI / 2, 0, 0],
          maxThrust: Math.round(1800 * tScale),
          torqueRatio: 0,
          invertThrust: false,
          invertTorque: false,
          spinVisual: false,
          boostMultiplier: boostMult,
          roleTag: 'booster',
        },
        pusher
      );
    }

    chassisBoxSize = [r3(1.55 * wS), 0.54, r3(1.65 * fS)];
    chassisBoxCenter = [0, r3(baseY + 0.24), 0];
    chassisColliders.push({ name: 'DroneCore_Col', size: chassisBoxSize, center: chassisBoxCenter });
    droneTune = {
      controlMode: 'VELOCITY',
      maxYawRate: 2.8,
      maxHorizSpeed: 34,
      maxVertSpeed: 12,
      maxTiltAngle: Math.PI / 4,
      airDragFactor: 0.2,
      TILT_P: 16,
      TILT_D: 3.2,
      YAW_VEL_P: 4.5,
      HORIZ_VEL_P: 1.3,
      VERT_VEL_P: 2.4,
    };
  }

  // ============================================================================
  // 3. STOL BUSH PROP PLANE ("FLIGHT" mode + Nose Tractor Prop + Tundra Gear)
  // ============================================================================
  else if (spec.id === 'prop-plane') {
    const baseY = 0.68 + liftY;
    // Engine cowling + cabin + tapered tailcone
    const cowl = new THREE.Mesh(
      buildTaperedSectionGeo(1.12, 0.88, baseY + 0.34, 0.95 * fS, 0.82, 0.68, baseY + 0.32, 2.35 * fS),
      mats.nose
    );
    cowl.name = 'engine_cowling';
    cowl.castShadow = true;
    chassisGroup.add(cowl);
    registerPart(cowl, 145, [0, baseY + 0.34, 1.65 * fS]);

    const cabin = new THREE.Mesh(
      buildTaperedSectionGeo(1.16, 1.08, baseY + 0.44, -0.75 * fS, 1.12, 0.88, baseY + 0.34, 0.95 * fS),
      mats.mid
    );
    cabin.name = 'cabin_fuselage';
    cabin.castShadow = true;
    chassisGroup.add(cabin);
    registerPart(cabin, 210, [0, baseY + 0.42, 0.1 * fS]);

    const windshield = new THREE.Mesh(
      buildTaperedSectionGeo(1.08, 0.44, baseY + 0.82, 0.25 * fS, 0.98, 0.14, baseY + 0.58, 1.02 * fS),
      mats.glass
    );
    windshield.name = 'windshield_glass';
    chassisGroup.add(windshield);
    registerPart(windshield, 18, [0, baseY + 0.72, 0.62 * fS]);

    const tailcone = new THREE.Mesh(
      buildTaperedSectionGeo(0.26, 0.32, baseY + 0.48, -3.25 * fS, 1.16, 1.02, baseY + 0.44, -0.75 * fS),
      mats.tail
    );
    tailcone.name = 'tailcone';
    tailcone.castShadow = true;
    chassisGroup.add(tailcone);
    registerPart(tailcone, 110, [0, baseY + 0.46, -2.0 * fS]);

    // High STOL Wings (+X Left, -X Right) + Wing Struts + Breakaway Wing/Pylon + Hinged Flaps
    const halfSpan = 4.3 * wS;
    for (const s of [1, -1] as const) {
      const sideTag = s > 0 ? 'l' : 'r';
      const rootX = s * 0.54;
      const wGeo = buildSweptWingGeo(
        0,
        0.72 * fS,
        -0.48 * fS,
        0.16,
        s * (halfSpan - 0.54),
        0.58 * fS,
        -0.36 * fS,
        0.11,
        0.14
      );
      const wName = `wing_${sideTag}`;
      const wGrp = new THREE.Group();
      wGrp.name = wName;
      wGrp.position.set(rootX, baseY + 0.96, 0);
      const wMesh = new THREE.Mesh(wGeo, mats.wing);
      wMesh.name = `${wName}_panel`;
      wMesh.castShadow = true;
      wGrp.add(wMesh);
      chassisGroup.add(wGrp);
      registerPart(wGrp, 58, [s * halfSpan * 0.5, baseY + 1.0, 0.1 * fS], true);
      joints.push({
        nodeName: wName,
        connectedNodeName: 'Chassis',
        role: 'static_part',
        kind: 'fixed',
        axis: [0, 1, 0],
        limits: [0, 0],
        stiffness: 0,
        damping: 0,
        massKg: 58,
        breakawayImpulseNs: 2800,
        colliderSize: [r3(halfSpan - 0.54), 0.18, r3(1.15 * fS)],
      });

      const pylonSocket = s > 0 ? 'Socket_Pylon_L' : 'Socket_Pylon_R';
      const pylonPos: [number, number, number] = [r3(s * halfSpan * 0.44), r3(baseY + 0.88), r3(0.1 * fS)];
      addSocket(pylonSocket, pylonPos, 0x38bdf8);
      if (loadout.wingtipPods) {
        const pName = `pylon_${sideTag}`;
        const pGrp = new THREE.Group();
        pGrp.name = pName;
        pGrp.position.set(...pylonPos);
        addCyl(pGrp, `${pName}_pod`, 0.11, 0.11, 0.85, 8, [0, -0.1, 0], mats.pylon, [Math.PI / 2, 0, 0]);
        chassisGroup.add(pGrp);
        registerPart(pGrp, 14, [pylonPos[0], pylonPos[1] - 0.1, pylonPos[2]], true);
        joints.push({
          nodeName: pName,
          connectedNodeName: 'Chassis',
          role: 'bumper',
          kind: 'fixed',
          axis: [0, 1, 0],
          limits: [0, 0],
          stiffness: 0,
          damping: 0,
          massKg: 14,
          breakawayImpulseNs: 1400,
          colliderSize: [0.22, 0.22, 0.85],
        });
      } else {
        vacantSockets.push({ name: pylonSocket, position: pylonPos, size: [0.22, 0.22, 0.85] });
      }

      // Diagonal lift strut
      addBox(
        chassisGroup,
        `wing_strut_${sideTag}`,
        [halfSpan * 0.52, 0.045, 0.07],
        [s * halfSpan * 0.36, baseY + 0.48, 0.18 * fS],
        mats.strut,
        [0, 0, s * 0.42]
      );

      // Hinged Aileron / Flap (revolute joint around X!)
      const fName = `flap_${sideTag}`;
      const fGrp = new THREE.Group();
      const flapChord = 0.32 * fS;
      const flapCenterZ = -flapChord * 0.5;
      fGrp.name = fName;
      fGrp.position.set(s * halfSpan * 0.56, baseY + 1.02, -0.44 * fS);
      addBox(fGrp, `${fName}_surface`, [halfSpan * 0.55, 0.05, flapChord], [0, 0, flapCenterZ], mats.flap);
      chassisGroup.add(fGrp);
      registerPart(fGrp, 12, [fGrp.position.x, fGrp.position.y, fGrp.position.z + flapCenterZ], true);
      joints.push({
        nodeName: fName,
        connectedNodeName: 'Chassis',
        role: s > 0 ? 'flap_l' : 'flap_r',
        kind: 'revolute',
        axis: [1, 0, 0],
        limits: [-0.55, 0.35],
        stiffness: 144000,
        damping: 360,
        driveMode: 'force',
        massKg: 12,
        breakawayImpulseNs: 1600,
        colliderSize: [halfSpan * 0.55, 0.06, flapChord],
      });

      // Hinged Cockpit Doors
      const dName = s > 0 ? 'door_fl' : 'door_fr';
      const dGrp = new THREE.Group();
      dGrp.name = dName;
      dGrp.position.set(s * 0.59, baseY + 0.38, 0.55 * fS);
      addBox(dGrp, `${dName}_leaf`, [0.05, 0.68, 0.78], [0, 0, -0.39], mats.canopyFrame);
      chassisGroup.add(dGrp);
      registerPart(dGrp, 16, [dGrp.position.x, dGrp.position.y, dGrp.position.z - 0.39], true);
      joints.push({
        nodeName: dName,
        connectedNodeName: 'Chassis',
        role: s > 0 ? 'door_fl' : 'door_fr',
        kind: 'revolute',
        axis: [0, 1, 0],
        limits: s > 0 ? [-1.1, 0] : [0, 1.1],
        stiffness: 70,
        damping: 14,
        massKg: 16,
        breakawayImpulseNs: 1800,
        colliderSize: [0.07, 0.68, 0.78],
      });
    }

    // Breakaway Empennage (Vertical Fin + Horizontal Tailplane)
    const vStab = new THREE.Group();
    vStab.name = 'v_stabilizer';
    vStab.position.set(0, baseY + 0.96, -3.02 * fS);
    addBox(vStab, 'v_stabilizer_mesh', [0.09, 1.05, 0.78], [0, 0, 0], mats.fin, [-0.24, 0, 0]);
    chassisGroup.add(vStab);
    registerPart(vStab, 20, [0, baseY + 0.96, -3.02 * fS], true);
    joints.push({
      nodeName: 'v_stabilizer',
      connectedNodeName: 'Chassis',
      role: 'static_part',
      kind: 'fixed',
      axis: [0, 1, 0],
      limits: [0, 0],
      stiffness: 0,
      damping: 0,
      massKg: 20,
      breakawayImpulseNs: 1800,
      colliderSize: [0.12, 1.05, 0.82],
    });

    const hStab = new THREE.Group();
    hStab.name = 'h_stabilizer';
    hStab.position.set(0, baseY + 0.54, -3.05 * fS);
    addBox(hStab, 'h_stabilizer_mesh', [2.5 * wS, 0.07, 0.58], [0, 0, 0], mats.fin);
    chassisGroup.add(hStab);
    registerPart(hStab, 16, [0, baseY + 0.54, -3.05 * fS], true);
    joints.push({
      nodeName: 'h_stabilizer',
      connectedNodeName: 'Chassis',
      role: 'static_part',
      kind: 'fixed',
      axis: [0, 1, 0],
      limits: [0, 0],
      stiffness: 0,
      damping: 0,
      massKg: 16,
      breakawayImpulseNs: 1800,
      colliderSize: [2.5 * wS, 0.08, 0.58],
    });

    // Tricycle Tundra Landing Gear (<ShapeCastWheel>) + breakaway upper gear struts
    for (const s of [1, -1] as const) {
      const gName = s > 0 ? 'gear_strut_ml' : 'gear_strut_mr';
      const gGrp = new THREE.Group();
      gGrp.name = gName;
      gGrp.position.set(s * 0.85 * wS, baseY + 0.04, -0.18 * fS);
      addBox(gGrp, `${gName}_leg`, [0.56 * wS, 0.08, 0.1], [0, -0.04, 0], mats.strut, [0, 0, -s * 0.35]);
      chassisGroup.add(gGrp);
      registerPart(gGrp, 12, [gGrp.position.x, gGrp.position.y, gGrp.position.z], true);
      joints.push({
        nodeName: gName,
        connectedNodeName: 'Chassis',
        role: 'static_part',
        kind: 'fixed',
        axis: [0, 1, 0],
        limits: [0, 0],
        stiffness: 0,
        damping: 0,
        massKg: 12,
        breakawayImpulseNs: 2800,
        colliderSize: [0.56 * wS, 0.14, 0.14],
      });
    }
    addGearWheel('wheel_nose', 0, loadout.wheelPuck.radius * 0.9, 1.75 * fS, true, false, 0.9);
    addGearWheel('wheel_ml', 1.12 * wS, loadout.wheelPuck.radius * 1.18, -0.18 * fS, false, true, 1.18);
    addGearWheel('wheel_mr', -1.12 * wS, loadout.wheelPuck.radius * 1.18, -0.18 * fS, false, true, 1.18);

    addPilotCockpit(0.26, baseY + 0.14, 0.15 * fS, true);

    // Nose Tractor Propeller: rotated +90 deg around X -> local +Y pulls along +Z!
    const propGrp = buildSpinningRotorGroup('nose_prop', 1.02, Math.max(2, Math.min(4, loadout.rotorBladeCount)), mats.hub, mats.blade);
    addThrusterNode(
      {
        name: 'nose_prop',
        position: [0, r3(baseY + 0.32), r3(2.46 * fS)],
        rotation: [Math.PI / 2, 0, 0],
        maxThrust: Math.round(6800 * tScale),
        torqueRatio: 0.08,
        invertThrust: false,
        invertTorque: false,
        spinVisual: true,
        boostMultiplier: boostMult,
        idleSpin: 0.16,
        roleTag: 'propeller',
      },
      propGrp
    );

    chassisBoxSize = [1.22, 0.98, r3(4.8 * fS)];
    chassisBoxCenter = [0, r3(baseY + 0.44), r3(-0.3 * fS)];
    chassisColliders.push(
      { name: 'Fuselage_Col', size: chassisBoxSize, center: chassisBoxCenter },
      { name: 'Wing_Col', size: [r3(halfSpan * 1.85), 0.16, 1.05], center: [0, r3(baseY + 0.98), r3(0.12 * fS)] }
    );
    aeroCenter = [0, r3(baseY + 0.72), r3(-0.18 * fS)];
    flightTune = {
      ...spec.flightTune,
      // Span-only editing scales area quadratically while chord and aspect ratio stay fixed.
      wingArea: r3((spec.flightTune?.wingArea ?? 16.8) * wS * wS),
      aeroCenterOffset: aeroCenter,
    };
  }

  // ============================================================================
  // 4. SUPERSONIC DELTA JET / SPACEPLANE ("FLIGHT" mode + Static Twin Jet Bells)
  // ============================================================================
  else if (spec.id === 'supersonic-jet') {
    const baseY = 0.62 + liftY;
    // Radome nose + blended fuselage + twin intake nacelles
    const radome = new THREE.Mesh(
      buildTaperedSectionGeo(1.05, 0.68, baseY + 0.28, 1.2 * fS, 0.18, 0.16, baseY + 0.18, 3.85 * fS),
      mats.nose
    );
    radome.name = 'jet_radome';
    radome.castShadow = true;
    chassisGroup.add(radome);
    registerPart(radome, 165, [0, baseY + 0.24, 2.5 * fS]);

    const body = new THREE.Mesh(
      buildTaperedSectionGeo(1.68, 0.76, baseY + 0.34, -3.1 * fS, 1.15, 0.72, baseY + 0.3, 1.2 * fS),
      mats.mid
    );
    body.name = 'jet_fuselage';
    body.castShadow = true;
    chassisGroup.add(body);
    registerPart(body, 520, [0, baseY + 0.32, -0.95 * fS]);

    // Hinged Clamshell Bubble Canopy (revolute joint!)
    const canopy = new THREE.Group();
    canopy.name = 'canopy';
    canopy.position.set(0, baseY + 0.66, 0.35 * fS);
    const cGlass = new THREE.Mesh(
      buildTaperedSectionGeo(0.76, 0.42, 0.14, 0, 0.44, 0.18, 0.02, 1.85 * fS),
      mats.glass
    );
    cGlass.name = 'canopy_bubble';
    canopy.add(cGlass);
    addBox(canopy, 'canopy_bow', [0.78, 0.06, 0.08], [0, 0.16, 0.05], mats.canopyFrame);
    chassisGroup.add(canopy);
    registerPart(canopy, 28, [0, baseY + 0.78, 1.15 * fS], true);
    joints.push({
      nodeName: 'canopy',
      connectedNodeName: 'Chassis',
      role: 'canopy',
      kind: 'revolute',
      axis: [1, 0, 0],
      limits: [-0.85, 0],
      stiffness: 85,
      damping: 16,
      massKg: 28,
      breakawayImpulseNs: 2400,
      colliderSize: [0.76, 0.42, 1.85 * fS],
    });

    // Breakaway Swept Delta Wings + Canted Twin Tails + Wingtip Pylons
    const halfSpan = 3.4 * wS;
    for (const s of [1, -1] as const) {
      const sideTag = s > 0 ? 'l' : 'r';
      const deltaGeo = buildSweptWingGeo(
        0,
        0.85 * fS,
        -2.95 * fS,
        0.15,
        s * (halfSpan - 0.76),
        -1.55 * fS,
        -2.85 * fS,
        0.07,
        -0.04
      );
      const dwName = `delta_wing_${sideTag}`;
      const dGrp = new THREE.Group();
      dGrp.name = dwName;
      dGrp.position.set(s * 0.76, baseY + 0.28, 0);
      const dWing = new THREE.Mesh(deltaGeo, mats.wing);
      dWing.name = `${dwName}_panel`;
      dWing.castShadow = true;
      dGrp.add(dWing);
      chassisGroup.add(dGrp);
      registerPart(dGrp, 95, [s * halfSpan * 0.5, baseY + 0.28, -1.5 * fS], true);
      joints.push({
        nodeName: dwName,
        connectedNodeName: 'Chassis',
        role: 'static_part',
        kind: 'fixed',
        axis: [0, 1, 0],
        limits: [0, 0],
        stiffness: 0,
        damping: 0,
        massKg: 95,
        breakawayImpulseNs: 3200,
        colliderSize: [r3(halfSpan - 0.76), 0.16, r3(3.2 * fS)],
      });

      // Breakaway Canted vertical tail
      const ctName = `canted_tail_${sideTag}`;
      const ctGrp = new THREE.Group();
      ctGrp.name = ctName;
      ctGrp.position.set(s * 0.68, baseY + 0.88, -2.55 * fS);
      addBox(ctGrp, `${ctName}_mesh`, [0.08, 1.08, 0.92], [0, 0, 0], mats.fin, [-0.28, 0, -s * 0.26]);
      chassisGroup.add(ctGrp);
      registerPart(ctGrp, 24, [ctGrp.position.x, ctGrp.position.y, ctGrp.position.z], true);
      joints.push({
        nodeName: ctName,
        connectedNodeName: 'Chassis',
        role: 'static_part',
        kind: 'fixed',
        axis: [0, 1, 0],
        limits: [0, 0],
        stiffness: 0,
        damping: 0,
        massKg: 24,
        breakawayImpulseNs: 2200,
        colliderSize: [0.32, 1.08, 0.96],
      });

      const pylonSocket = s > 0 ? 'Socket_Pylon_L' : 'Socket_Pylon_R';
      const pylonPos: [number, number, number] = [r3(s * halfSpan), r3(baseY + 0.24), r3(-2.15 * fS)];
      addSocket(pylonSocket, pylonPos, 0x38bdf8);
      if (loadout.wingtipPods) {
        const railName = `wingtip_rail_${sideTag}`;
        const railGrp = new THREE.Group();
        railGrp.name = railName;
        railGrp.position.set(...pylonPos);
        addCyl(railGrp, `${railName}_body`, 0.055, 0.055, 1.35, 8, [0, 0, 0], mats.pylon, [Math.PI / 2, 0, 0]);
        chassisGroup.add(railGrp);
        registerPart(railGrp, 18, pylonPos, true);
        joints.push({
          nodeName: railName,
          connectedNodeName: 'Chassis',
          role: 'bumper',
          kind: 'fixed',
          axis: [0, 1, 0],
          limits: [0, 0],
          stiffness: 0,
          damping: 0,
          massKg: 18,
          breakawayImpulseNs: 1400,
          colliderSize: [0.14, 0.14, 1.35],
        });
      } else {
        vacantSockets.push({ name: pylonSocket, position: pylonPos, size: [0.16, 0.16, 1.35] });
      }
    }

    // Tricycle Landing Gear
    addGearWheel('wheel_nose', 0, loadout.wheelPuck.radius * 0.85, 2.05 * fS, true, false, 0.85);
    addGearWheel('wheel_ml', 1.18 * wS, loadout.wheelPuck.radius, -1.15 * fS, false, true, 1.0);
    addGearWheel('wheel_mr', -1.18 * wS, loadout.wheelPuck.radius, -1.15 * fS, false, true, 1.0);

    addPilotCockpit(0, baseY + 0.18, 0.95 * fS, false);

    // Twin Afterburning Turbofan Nozzles (`spinVisual = false`, `torqueRatio = 0`, `rotation = [+Math.PI / 2, 0, 0]`)
    for (const s of [1, -1] as const) {
      const nName = s > 0 ? 'jet_nozzle_l' : 'jet_nozzle_r';
      const bell = buildBoosterNozzleGroup(nName, 0.32, 0.58, mats.bell, mats.core);
      addThrusterNode(
        {
          name: nName,
          position: [r3(s * 0.44), r3(baseY + 0.34), r3(-3.32 * fS)],
          rotation: [Math.PI / 2, 0, 0],
          maxThrust: Math.round(9200 * tScale),
          torqueRatio: 0,
          invertThrust: false,
          invertTorque: false,
          spinVisual: false,
          boostMultiplier: boostMult,
          roleTag: 'booster',
        },
        bell
      );
    }

    // Optional RCS attitude thrusters so Spaceplane ALSO maneuvers in 0g Vacuum!
    if (loadout.addRcsPods) {
      const rcsSpecs: [string, [number, number, number], [number, number, number]][] = [
        ['rcs_nose_up', [0, baseY + 0.08, 2.85 * fS], [0, 0, 0]],
        ['rcs_nose_dn', [0, baseY + 0.42, 2.85 * fS], [Math.PI, 0, 0]],
        ['rcs_tail_up', [0, baseY + 0.12, -2.85 * fS], [0, 0, 0]],
        ['rcs_tail_dn', [0, baseY + 0.58, -2.85 * fS], [Math.PI, 0, 0]],
        ['rcs_nose_l', [-0.42, baseY + 0.26, 2.65 * fS], [0, 0, -Math.PI / 2]],
        ['rcs_nose_r', [0.42, baseY + 0.26, 2.65 * fS], [0, 0, Math.PI / 2]],
        ['rcs_wing_l_up', [halfSpan * 0.85, baseY + 0.2, -2.1 * fS], [0, 0, 0]],
        ['rcs_wing_r_up', [-halfSpan * 0.85, baseY + 0.2, -2.1 * fS], [0, 0, 0]],
      ];
      for (const [rName, rPos, rRot] of rcsSpecs) {
        const pod = buildBoosterNozzleGroup(rName, 0.065, 0.14, mats.rcs, mats.core);
        addThrusterNode(
          {
            name: rName,
            position: [r3(rPos[0]), r3(rPos[1]), r3(rPos[2])],
            rotation: rRot,
            maxThrust: Math.round(1400 * tScale),
            torqueRatio: 0,
            invertThrust: false,
            invertTorque: false,
            spinVisual: false,
            boostMultiplier: 1.2,
            roleTag: 'rcs',
          },
          pod
        );
      }
    }

    chassisBoxSize = [1.68, 0.78, r3(6.2 * fS)];
    chassisBoxCenter = [0, r3(baseY + 0.34), r3(-0.35 * fS)];
    chassisColliders.push(
      { name: 'JetBody_Col', size: chassisBoxSize, center: chassisBoxCenter },
      { name: 'DeltaWing_Col', size: [r3(halfSpan * 1.85), 0.18, r3(2.6 * fS)], center: [0, r3(baseY + 0.28), r3(-1.8 * fS)] }
    );
    aeroCenter = [0, r3(baseY + 0.32), r3(-0.55 * fS)];
    flightTune = {
      ...spec.flightTune,
      wingArea: r3((spec.flightTune?.wingArea ?? 22) * wS * wS),
      aeroCenterOffset: aeroCenter,
    };
  }

  // ============================================================================
  // 5. 6DOF ORBITAL STARFIGHTER (Main Rocket Bells + Retro + 12 Point-Anywhere RCS)
  // ============================================================================
  else if (spec.id === 'starfighter') {
    const baseY = 0.72 + liftY;
    const hull = new THREE.Mesh(
      buildTaperedSectionGeo(1.75, 0.88, baseY + 0.36, -2.85 * fS, 1.05, 0.62, baseY + 0.32, 1.35 * fS),
      mats.mid
    );
    hull.name = 'starfighter_hull';
    hull.castShadow = true;
    chassisGroup.add(hull);
    registerPart(hull, 460, [0, baseY + 0.35, -0.75 * fS]);

    // Twin forward mandibles
    for (const s of [1, -1] as const) {
      const mMesh = new THREE.Mesh(
        buildTaperedSectionGeo(0.42, 0.38, baseY + 0.28, 1.15 * fS, 0.18, 0.2, baseY + 0.24, 3.25 * fS, s * 0.44, s * 0.32),
        mats.nose
      );
      mMesh.name = `mandible_${s > 0 ? 'l' : 'r'}`;
      mMesh.castShadow = true;
      chassisGroup.add(mMesh);
      registerPart(mMesh, 65, [s * 0.38, baseY + 0.26, 2.2 * fS]);
    }

    // Hinged Armored Canopy
    const canopy = new THREE.Group();
    canopy.name = 'canopy';
    canopy.position.set(0, baseY + 0.68, 0.05 * fS);
    const cGlass = new THREE.Mesh(
      buildTaperedSectionGeo(0.84, 0.42, 0.12, 0, 0.56, 0.18, 0.02, 1.55 * fS),
      mats.glass
    );
    cGlass.name = 'starfighter_canopy_glass';
    canopy.add(cGlass);
    addBox(canopy, 'starfighter_canopy_frame', [0.86, 0.07, 0.12], [0, 0.18, 0.1], mats.canopyFrame);
    chassisGroup.add(canopy);
    registerPart(canopy, 32, [0, baseY + 0.78, 0.8 * fS], true);
    joints.push({
      nodeName: 'canopy',
      connectedNodeName: 'Chassis',
      role: 'canopy',
      kind: 'revolute',
      axis: [1, 0, 0],
      limits: [-0.9, 0],
      stiffness: 85,
      damping: 16,
      massKg: 32,
      breakawayImpulseNs: 2600,
      colliderSize: [0.86, 0.42, 1.55 * fS],
    });

    // Breakaway Swept X-Sponsons + Wingtip RCS Pods + Socket_Pylon_*
    const halfSpan = 2.8 * wS;
    for (const s of [1, -1] as const) {
      const sideTag = s > 0 ? 'l' : 'r';
      const wGeo = buildSweptWingGeo(
        0,
        0.35 * fS,
        -2.45 * fS,
        0.18,
        s * (halfSpan - 0.82),
        -0.75 * fS,
        -2.15 * fS,
        0.1,
        0.08
      );
      const spName = `sponson_${sideTag}`;
      const spGrp = new THREE.Group();
      spGrp.name = spName;
      spGrp.position.set(s * 0.82, baseY + 0.34, 0);
      const wing = new THREE.Mesh(wGeo, mats.wing);
      wing.name = `${spName}_panel`;
      wing.castShadow = true;
      spGrp.add(wing);
      chassisGroup.add(spGrp);
      registerPart(spGrp, 78, [s * halfSpan * 0.55, baseY + 0.36, -1.2 * fS], true);
      joints.push({
        nodeName: spName,
        connectedNodeName: 'Chassis',
        role: 'static_part',
        kind: 'fixed',
        axis: [0, 1, 0],
        limits: [0, 0],
        stiffness: 0,
        damping: 0,
        massKg: 78,
        breakawayImpulseNs: 3200,
        colliderSize: [r3(halfSpan - 0.82), 0.2, r3(2.4 * fS)],
      });

      addCyl(chassisGroup, `rcs_boom_${sideTag}`, 0.12, 0.12, 1.55, 8, [s * halfSpan, baseY + 0.42, -1.45 * fS], mats.tail, [Math.PI / 2, 0, 0]);

      const pylonSocket = s > 0 ? 'Socket_Pylon_L' : 'Socket_Pylon_R';
      const pylonPos: [number, number, number] = [r3(s * halfSpan * 0.65), r3(baseY + 0.28), r3(-1.3 * fS)];
      addSocket(pylonSocket, pylonPos, 0x38bdf8);
      if (loadout.wingtipPods) {
        const pName = `pylon_${sideTag}`;
        const pGrp = new THREE.Group();
        pGrp.name = pName;
        pGrp.position.set(...pylonPos);
        addCyl(pGrp, `${pName}_pod`, 0.11, 0.11, 0.95, 8, [0, -0.1, 0], mats.pylon, [Math.PI / 2, 0, 0]);
        chassisGroup.add(pGrp);
        registerPart(pGrp, 18, [pylonPos[0], pylonPos[1] - 0.1, pylonPos[2]], true);
        joints.push({
          nodeName: pName,
          connectedNodeName: 'Chassis',
          role: 'bumper',
          kind: 'fixed',
          axis: [0, 1, 0],
          limits: [0, 0],
          stiffness: 0,
          damping: 0,
          massKg: 18,
          breakawayImpulseNs: 1600,
          colliderSize: [0.22, 0.22, 0.95],
        });
      } else {
        vacantSockets.push({ name: pylonSocket, position: pylonPos, size: [0.22, 0.22, 0.95] });
      }
    }

    addGearWheel('wheel_nose', 0, loadout.wheelPuck.radius * 0.85, 1.85 * fS, true, false, 0.85);
    addGearWheel('wheel_ml', 1.25 * wS, loadout.wheelPuck.radius, -1.35 * fS, false, true, 1.0);
    addGearWheel('wheel_mr', -1.25 * wS, loadout.wheelPuck.radius, -1.35 * fS, false, true, 1.0);

    addPilotCockpit(0, baseY + 0.18, 0.65 * fS, false);

    // 2 Main Aft Fusion Rocket Bells (+Z thrust) + 2 Forward Retro Brakes (-Z thrust)
    for (const s of [1, -1] as const) {
      const aftName = s > 0 ? 'main_bell_l' : 'main_bell_r';
      const aftBell = buildBoosterNozzleGroup(aftName, 0.38, 0.68, mats.bell, mats.core);
      addThrusterNode(
        {
          name: aftName,
          position: [r3(s * 0.52), r3(baseY + 0.36), r3(-3.12 * fS)],
          rotation: [Math.PI / 2, 0, 0],
          maxThrust: Math.round(11500 * tScale),
          torqueRatio: 0,
          invertThrust: false,
          invertTorque: false,
          spinVisual: false,
          boostMultiplier: boostMult,
          roleTag: 'booster',
        },
        aftBell
      );

      const retroName = s > 0 ? 'retro_nozzle_l' : 'retro_nozzle_r';
      const retroBell = buildBoosterNozzleGroup(retroName, 0.14, 0.26, mats.rcs, mats.core);
      addThrusterNode(
        {
          name: retroName,
          position: [r3(s * 0.36), r3(baseY + 0.26), r3(3.28 * fS)],
          rotation: [-Math.PI / 2, 0, 0],
          maxThrust: Math.round(5200 * tScale),
          torqueRatio: 0,
          invertThrust: false,
          invertTorque: false,
          spinVisual: false,
          boostMultiplier: 1.35,
          roleTag: 'rcs',
        },
        retroBell
      );
    }

    // 12 Point-Anywhere 6DOF RCS Thrusters (Pitch +/-X, Yaw +/-Y, Roll +/-Z, Strafe +/-X, Ascend/Descend +/-Y)
    const rcsQuads: [string, [number, number, number], [number, number, number]][] = [
      // Nose dorsal/ventral (pitch + vertical translation)
      ['rcs_fore_up', [0, baseY + 0.08, 2.55 * fS], [0, 0, 0]],
      ['rcs_fore_dn', [0, baseY + 0.56, 2.55 * fS], [Math.PI, 0, 0]],
      // Aft dorsal/ventral
      ['rcs_aft_up', [0, baseY + 0.06, -2.55 * fS], [0, 0, 0]],
      ['rcs_aft_dn', [0, baseY + 0.68, -2.55 * fS], [Math.PI, 0, 0]],
      // Nose port/starboard (yaw + lateral strafe: -90 Z pushes +X left; +90 Z pushes -X right)
      ['rcs_fore_push_l', [-0.52, baseY + 0.28, 2.45 * fS], [0, 0, -Math.PI / 2]],
      ['rcs_fore_push_r', [0.52, baseY + 0.28, 2.45 * fS], [0, 0, Math.PI / 2]],
      // Aft port/starboard
      ['rcs_aft_push_l', [-0.88, baseY + 0.36, -2.45 * fS], [0, 0, -Math.PI / 2]],
      ['rcs_aft_push_r', [0.88, baseY + 0.36, -2.45 * fS], [0, 0, Math.PI / 2]],
      // Wingtip roll couples
      ['rcs_wing_l_up', [halfSpan, baseY + 0.28, -1.45 * fS], [0, 0, 0]],
      ['rcs_wing_l_dn', [halfSpan, baseY + 0.56, -1.45 * fS], [Math.PI, 0, 0]],
      ['rcs_wing_r_up', [-halfSpan, baseY + 0.28, -1.45 * fS], [0, 0, 0]],
      ['rcs_wing_r_dn', [-halfSpan, baseY + 0.56, -1.45 * fS], [Math.PI, 0, 0]],
    ];
    for (const [rName, rPos, rRot] of rcsQuads) {
      const pod = buildBoosterNozzleGroup(rName, 0.08, 0.16, mats.rcs, mats.core);
      addThrusterNode(
        {
          name: rName,
          position: [r3(rPos[0]), r3(rPos[1]), r3(rPos[2])],
          rotation: rRot,
          maxThrust: Math.round(2800 * tScale),
          torqueRatio: 0,
          invertThrust: false,
          invertTorque: false,
          spinVisual: false,
          boostMultiplier: 1.4,
          roleTag: 'rcs',
        },
        pod
      );
    }

    chassisBoxSize = [1.78, 0.88, r3(5.8 * fS)];
    chassisBoxCenter = [0, r3(baseY + 0.36), r3(-0.15 * fS)];
    chassisColliders.push(
      { name: 'StarfighterHull_Col', size: chassisBoxSize, center: chassisBoxCenter },
      { name: 'StarfighterWings_Col', size: [r3(halfSpan * 2), 0.22, r3(1.8 * fS)], center: [0, r3(baseY + 0.38), r3(-1.4 * fS)] }
    );
    flightTune = { ...spec.flightTune };
  }

  // ============================================================================
  // 6. WEARABLE TWIN-BELL ROCKET JETPACK (Compact Harness + Vector Rocket Bells)
  // ============================================================================
  else {
    const baseY = 0.48 + liftY;
    // Backplate + twin cryo propellant cylinders + dorsal avionics cowl
    addBox(chassisGroup, 'jetpack_backplate', [0.54 * wS, 0.78, 0.14 * fS], [0, baseY + 0.52, 0.08 * fS], mats.chassis);
    addBox(chassisGroup, 'jetpack_cowl', [0.58 * wS, 0.24, 0.32 * fS], [0, baseY + 0.92, -0.06 * fS], mats.nose);

    for (const s of [1, -1] as const) {
      addCyl(chassisGroup, `cryo_tank_${s > 0 ? 'l' : 'r'}`, 0.14 * wS, 0.14 * wS, 0.78, 10, [s * 0.19 * wS, baseY + 0.52, -0.1 * fS], mats.tank);
      addBox(chassisGroup, `stand_leg_${s > 0 ? 'l' : 'r'}`, [0.06, 0.36, 0.42], [s * 0.32 * wS, 0.18, 0.02], mats.strut);
    }
    registerPart(chassisGroup.getObjectByName('jetpack_backplate')!, 68, [0, baseY + 0.52, -0.04 * fS]);

    // Hinged Left & Right Pilot Control Arms
    for (const s of [1, -1] as const) {
      const aName = s > 0 ? 'door_fl' : 'door_fr';
      const arm = new THREE.Group();
      arm.name = aName;
      arm.position.set(s * 0.32 * wS, baseY + 0.62, 0.14 * fS);
      addBox(arm, `${aName}_boom`, [0.05, 0.05, 0.46], [0, 0, 0.23], mats.canopyFrame);
      addCyl(arm, `${aName}_grip`, 0.02, 0.02, 0.14, 6, [0, 0.06, 0.44], mats.stick);
      chassisGroup.add(arm);
      registerPart(arm, 6, [arm.position.x, arm.position.y, arm.position.z + 0.23], true);
      joints.push({
        nodeName: aName,
        connectedNodeName: 'Chassis',
        role: s > 0 ? 'door_fl' : 'door_fr',
        kind: 'revolute',
        axis: [1, 0, 0],
        limits: [-0.65, 0.35],
        stiffness: 60,
        damping: 12,
        massKg: 6,
        breakawayImpulseNs: 1200,
        colliderSize: [0.08, 0.12, 0.46],
      });
      addSocket(s > 0 ? 'IK_Hand_Yoke_L' : 'IK_Hand_Yoke_R', [s * 0.32 * wS, baseY + 0.68, 0.58 * fS], 0x38bdf8);
    }
    addSocket('Socket_Seat', [0, baseY + 0.48, 0.24 * fS], 0xe879f9);
    addSocket('IK_Hips_Pilot', [0, baseY + 0.48, 0.24 * fS], 0xe879f9);
    addSocket('Socket_Exit', [0.85, baseY + 0.3, 0.24 * fS], 0x4ade80);

    addGearWheel('wheel_fl', 0.36 * wS, loadout.wheelPuck.radius * 0.55, 0.24, true, false, 0.55);
    addGearWheel('wheel_fr', -0.36 * wS, loadout.wheelPuck.radius * 0.55, 0.24, true, false, 0.55);
    addGearWheel('wheel_rl', 0.36 * wS, loadout.wheelPuck.radius * 0.55, -0.24, false, true, 0.55);
    addGearWheel('wheel_rr', -0.36 * wS, loadout.wheelPuck.radius * 0.55, -0.24, false, true, 0.55);

    // Twin Main Lift/Cruise Rocket Bells + 4 Attitude RCS Nozzles (enabling full 1g hover AND 0g 6DOF!)
    for (const s of [1, -1] as const) {
      const bName = s > 0 ? 'jetpack_bell_l' : 'jetpack_bell_r';
      const bell = buildBoosterNozzleGroup(bName, 0.15, 0.32, mats.bell, mats.core);
      addThrusterNode(
        {
          name: bName,
          position: [r3(s * 0.42 * wS), r3(baseY + 0.32), r3(-0.14 * fS)],
          rotation: [0.12, 0, -s * 0.08], // slight outward + forward cant for roll/lift stability
          maxThrust: Math.round(1400 * tScale),
          torqueRatio: 0,
          invertThrust: false,
          invertTorque: false,
          spinVisual: false,
          boostMultiplier: boostMult,
          roleTag: 'booster',
        },
        bell
      );
    }

    const jpRcs: [string, [number, number, number], [number, number, number]][] = [
      ['jp_aft_push', [0, baseY + 0.72, -0.26 * fS], [Math.PI / 2, 0, 0]],
      ['jp_fore_retro', [0, baseY + 0.88, 0.14 * fS], [-Math.PI / 2, 0, 0]],
      ['jp_yaw_l', [-0.34 * wS, baseY + 0.86, -0.18 * fS], [0, 0, -Math.PI / 2]],
      ['jp_yaw_r', [0.34 * wS, baseY + 0.86, -0.18 * fS], [0, 0, Math.PI / 2]],
      ['jp_pitch_f', [0, baseY + 0.24, 0.32 * fS], [0, 0, 0]],
      ['jp_pitch_r', [0, baseY + 0.24, -0.36 * fS], [0, 0, 0]],
    ];
    for (const [rName, rPos, rRot] of jpRcs) {
      const pod = buildBoosterNozzleGroup(rName, 0.055, 0.12, mats.rcs, mats.core);
      addThrusterNode(
        {
          name: rName,
          position: [r3(rPos[0]), r3(rPos[1]), r3(rPos[2])],
          rotation: rRot,
          maxThrust: Math.round(520 * tScale),
          torqueRatio: 0,
          invertThrust: false,
          invertTorque: false,
          spinVisual: false,
          boostMultiplier: 1.35,
          roleTag: 'rcs',
        },
        pod
      );
    }

    chassisBoxSize = [r3(0.82 * wS), 0.92, r3(0.68 * fS)];
    chassisBoxCenter = [0, r3(baseY + 0.52), 0];
    chassisColliders.push({ name: 'Jetpack_Col', size: chassisBoxSize, center: chassisBoxCenter });
    droneTune = {
      controlMode: 'VELOCITY',
      maxYawRate: 3.0,
      maxHorizSpeed: 28,
      maxVertSpeed: 12,
      maxTiltAngle: 0.65,
      airDragFactor: 0.18,
      TILT_P: 15,
      TILT_D: 3.2,
      YAW_VEL_P: 4.5,
      HORIZ_VEL_P: 1.4,
      VERT_VEL_P: 2.5,
    };
    flightTune = { ...spec.flightTune };
  }

  const mass = computeCompositeMass(
    massItems.length > 0 ? massItems : [{ massKg: spec.baseMassKg, center: chassisBoxCenter }]
  );

  return {
    archetype: spec.id,
    root,
    chassisGroup,
    partsByName,
    joints,
    wheels,
    thrusters,
    mass,
    engineHp: spec.engineHp,
    chassisBoxSize,
    chassisBoxCenter,
    chassisColliders,
    ...(aeroCenter ? { aeroCenter } : {}),
    ...(droneTune ? { droneTune } : {}),
    ...(flightTune ? { flightTune } : {}),
    ikDots,
    vacantSockets,
    dispose: () => disposeObjectTree(root),
  };
}
