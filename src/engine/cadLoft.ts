import * as THREE from 'three';

export type Vec3 = readonly [number, number, number];
export type ShellFace = readonly [Vec3, Vec3, Vec3] | readonly [Vec3, Vec3, Vec3, Vec3];

/**
 * Mirrors a CCW-outward face across X (`x -> -x`) and reverses vertex order
 * so its outward normal stays strictly outward on the opposite side of the vehicle.
 */
export function mirrorFaceX(face: ShellFace): ShellFace {
  const m = (p: Vec3): Vec3 => [-p[0], p[1], p[2]];
  if (face.length === 3) return [m(face[0]), m(face[2]), m(face[1])];
  return [m(face[0]), m(face[3]), m(face[2]), m(face[1])];
}

export function mirrorFacesX(faces: readonly ShellFace[]): ShellFace[] {
  return faces.map(mirrorFaceX);
}

/**
 * Shifts world-space shared station faces into a local pivot coordinate frame (`p - origin`)
 * so hinged panels share exact world corner coordinates with adjacent static panels.
 */
export function translateFaces(faces: readonly ShellFace[], origin: Vec3): ShellFace[] {
  const shift = (p: Vec3): Vec3 => [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  return faces.map((f) =>
    f.length === 3 ? [shift(f[0]), shift(f[1]), shift(f[2])] : [shift(f[0]), shift(f[1]), shift(f[2]), shift(f[3])]
  );
}

/**
 * Builds a closed, flat-faceted 2-manifold CAD panel solid from shared-corner CCW outward faces.
 * Welds shared vertices to compute mitered inward wall offsets, cancels internal shared edges,
 * and seals only perimeter / cutout boundary edges with crisp jamb walls.
 */
export function buildQuadShellMesh(
  name: string,
  faces: readonly ShellFace[],
  thicknessM: number,
  mat: THREE.Material,
  _unusedRole?: string
): THREE.Mesh {
  const vertPos: [number, number, number][] = [];
  const vertNormAcc: [number, number, number][] = [];
  const vertFaceNormals: [number, number, number][][] = [];
  const vertByKey = new Map<string, number>();

  const getVertIdx = (p: Vec3): number => {
    const key = `${Math.round(p[0] * 20000)},${Math.round(p[1] * 20000)},${Math.round(p[2] * 20000)}`;
    const hit = vertByKey.get(key);
    if (hit !== undefined) return hit;
    const idx = vertPos.length;
    vertPos.push([p[0], p[1], p[2]]);
    vertNormAcc.push([0, 0, 0]);
    vertFaceNormals.push([]);
    vertByKey.set(key, idx);
    return idx;
  };

  interface IndexedPoly {
    ids: number[];
    nx: number;
    ny: number;
    nz: number;
  }

  const polys: IndexedPoly[] = [];

  for (const f of faces) {
    const ids = f.map(getVertIdx);
    // Newell normal for 3- or 4-gon
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < ids.length; i++) {
      const a = vertPos[ids[i]];
      const b = vertPos[ids[(i + 1) % ids.length]];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-10) continue;
    const fnx = nx / len, fny = ny / len, fnz = nz / len;
    polys.push({ ids, nx: fnx, ny: fny, nz: fnz });
    for (const id of ids) {
      vertNormAcc[id][0] += nx;
      vertNormAcc[id][1] += ny;
      vertNormAcc[id][2] += nz;
      vertFaceNormals[id].push([fnx, fny, fnz]);
    }
  }

  const wallT = Math.max(0.004, thicknessM);
  const innerPos: [number, number, number][] = vertPos.map((p, idx) => {
    const acc = vertNormAcc[idx];
    const len = Math.hypot(acc[0], acc[1], acc[2]);
    if (len < 1e-10) return [p[0], p[1] - wallT, p[2]];
    const vx = acc[0] / len, vy = acc[1] / len, vz = acc[2] / len;
    let dotSum = 0;
    const fns = vertFaceNormals[idx];
    for (const fn of fns) dotSum += Math.max(0.35, vx * fn[0] + vy * fn[1] + vz * fn[2]);
    const avgDot = fns.length > 0 ? dotSum / fns.length : 1;
    const miter = Math.min(1.55, 1 / Math.max(0.55, avgDot));
    return [p[0] - vx * wallT * miter, p[1] - vy * wallT * miter, p[2] - vz * wallT * miter];
  });

  const positions: number[] = [];
  const normals: number[] = [];

  const emitTri = (a: readonly [number, number, number], b: readonly [number, number, number], c: readonly [number, number, number]) => {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-11) return;
    nx /= len; ny /= len; nz /= len;
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };

  // Track directed half-edges so internal shared seams cancel and only true boundary edges get jamb walls
  const halfEdges = new Set<string>();
  const dirEdges: [number, number][] = [];

  for (const poly of polys) {
    const { ids } = poly;
    if (ids.length === 3) {
      const [i0, i1, i2] = ids;
      emitTri(vertPos[i0], vertPos[i1], vertPos[i2]);
      emitTri(innerPos[i0], innerPos[i2], innerPos[i1]);
    } else {
      const [i0, i1, i2, i3] = ids;
      // Split quad along shorter diagonal for clean symmetric triangulation
      const d02 = distSq(vertPos[i0], vertPos[i2]);
      const d13 = distSq(vertPos[i1], vertPos[i3]);
      if (d02 <= d13 + 1e-7) {
        emitTri(vertPos[i0], vertPos[i1], vertPos[i2]);
        emitTri(vertPos[i0], vertPos[i2], vertPos[i3]);
        emitTri(innerPos[i0], innerPos[i2], innerPos[i1]);
        emitTri(innerPos[i0], innerPos[i3], innerPos[i2]);
      } else {
        emitTri(vertPos[i0], vertPos[i1], vertPos[i3]);
        emitTri(vertPos[i1], vertPos[i2], vertPos[i3]);
        emitTri(innerPos[i0], innerPos[i3], innerPos[i1]);
        emitTri(innerPos[i1], innerPos[i3], innerPos[i2]);
      }
    }
    for (let i = 0; i < ids.length; i++) {
      const u = ids[i], v = ids[(i + 1) % ids.length];
      if (u === v) continue;
      halfEdges.add(`${u}:${v}`);
      dirEdges.push([u, v]);
    }
  }

  for (const [u, v] of dirEdges) {
    if (halfEdges.has(`${v}:${u}`)) continue;
    // Outward jamb quad along boundary edge (u -> v)
    emitTri(vertPos[u], innerPos[u], innerPos[v]);
    emitTri(vertPos[u], innerPos[v], vertPos[v]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a closed, flat-faceted polygonal arch strip (wheel-well liner or fender flare)
 * from matching N-point `innerZY` and `outerZY` polylines across `[xInner, xOuter]`.
 */
export function buildArchStripSolid(
  name: string,
  innerZY: readonly [number, number][],
  outerZY: readonly [number, number][],
  xInner: number,
  xOuter: number,
  mat: THREE.Material
): THREE.Mesh {
  const n = Math.min(innerZY.length, outerZY.length);
  const xMin = Math.min(xInner, xOuter);
  const xMax = Math.max(xInner, xOuter);
  const faces: ShellFace[] = [];

  for (let i = 0; i + 1 < n; i++) {
    const [iz0, iy0] = innerZY[i], [iz1, iy1] = innerZY[i + 1];
    const [oz0, oy0] = outerZY[i], [oz1, oy1] = outerZY[i + 1];
    const iMax0: Vec3 = [xMax, iy0, iz0], iMax1: Vec3 = [xMax, iy1, iz1];
    const iMin0: Vec3 = [xMin, iy0, iz0], iMin1: Vec3 = [xMin, iy1, iz1];
    const oMax0: Vec3 = [xMax, oy0, oz0], oMax1: Vec3 = [xMax, oy1, oz1];
    const oMin0: Vec3 = [xMin, oy0, oz0], oMin1: Vec3 = [xMin, oy1, oz1];

    faces.push(
      [iMin0, iMax0, iMax1, iMin1],
      [oMin1, oMax1, oMax0, oMin0],
      [iMax0, oMax0, oMax1, iMax1],
      [oMin0, iMin0, iMin1, oMin1]
    );
  }
  const [izS, iyS] = innerZY[0], [ozS, oyS] = outerZY[0];
  faces.push([[xMin, oyS, ozS], [xMax, oyS, ozS], [xMax, iyS, izS], [xMin, iyS, izS]]);
  const [izE, iyE] = innerZY[n - 1], [ozE, oyE] = outerZY[n - 1];
  faces.push([[xMin, iyE, izE], [xMax, iyE, izE], [xMax, oyE, ozE], [xMin, oyE, ozE]]);

  const positions: number[] = [];
  for (const [a, b, c, d] of faces as [Vec3, Vec3, Vec3, Vec3][]) {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    positions.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  ensureOutwardWinding(geo);
  geo.computeVertexNormals();
  geo.computeBoundingBox();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Lofts two lateral cross-sections (`s0.z` -> `s1.z`) across symmetric X into a closed hexahedron.
 */
export function buildLoftedCenterSolid(
  name: string,
  s0: { z: number; yBot: number; yTop: number; halfWBot: number; halfWTop: number },
  s1: { z: number; yBot: number; yTop: number; halfWBot: number; halfWTop: number },
  mat: THREE.Material
): THREE.Mesh {
  const [a, b] = s1.z >= s0.z ? [s0, s1] : [s1, s0];
  const p: Vec3[] = [
    [a.halfWBot, a.yBot, a.z],
    [-a.halfWBot, a.yBot, a.z],
    [-a.halfWTop, a.yTop, a.z],
    [a.halfWTop, a.yTop, a.z],
    [b.halfWBot, b.yBot, b.z],
    [-b.halfWBot, b.yBot, b.z],
    [-b.halfWTop, b.yTop, b.z],
    [b.halfWTop, b.yTop, b.z],
  ];
  const quads: [number, number, number, number][] = [
    [3, 2, 6, 7], // +Y top
    [0, 4, 5, 1], // -Y bottom
    [4, 7, 6, 5], // +Z front
    [0, 1, 2, 3], // -Z rear
    [0, 3, 7, 4], // +X left
    [2, 1, 5, 6], // -X right
  ];
  const positions: number[] = [];
  for (const [i0, i1, i2, i3] of quads) {
    const v0 = p[i0], v1 = p[i1], v2 = p[i2], v3 = p[i3];
    positions.push(v0[0], v0[1], v0[2], v1[0], v1[1], v1[2], v2[0], v2[1], v2[2]);
    positions.push(v0[0], v0[1], v0[2], v2[0], v2[1], v2[2], v3[0], v3[1], v3[2]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function ensureOutwardWinding(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position;
  if (!pos || pos.count < 3) return;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < pos.count; i++) {
    cx += pos.getX(i); cy += pos.getY(i); cz += pos.getZ(i);
  }
  cx /= pos.count; cy /= pos.count; cz /= pos.count;
  let vol6 = 0;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const ax = pos.getX(i) - cx, ay = pos.getY(i) - cy, az = pos.getZ(i) - cz;
    const bx = pos.getX(i + 1) - cx, by = pos.getY(i + 1) - cy, bz = pos.getZ(i + 1) - cz;
    const dx = pos.getX(i + 2) - cx, dy = pos.getY(i + 2) - cy, dz = pos.getZ(i + 2) - cz;
    vol6 += ax * (by * dz - bz * dy) + ay * (bz * dx - bx * dz) + az * (bx * dy - by * dx);
  }
  if (vol6 < 0) {
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const bx = pos.getX(i + 1), by = pos.getY(i + 1), bz = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, bx, by, bz);
    }
  }
}

function distSq(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}
