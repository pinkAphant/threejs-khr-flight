import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';

interface CreaseEdgeOverlayProps {
  root: THREE.Object3D;
  thresholdAngle?: number;
  color?: string;
}

interface EdgeEntry {
  key: string;
  source: THREE.Mesh;
  edges: THREE.EdgesGeometry;
  line: THREE.LineSegments;
}

export const CreaseEdgeOverlay: React.FC<CreaseEdgeOverlayProps> = ({
  root,
  thresholdAngle = 26,
  color = '#07090e',
}) => {
  const material = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    [color]
  );

  const { group, entries } = useMemo(() => {
    const container = new THREE.Group();
    container.name = '__crease_edge_overlay';
    const list: EdgeEntry[] = [];
    let idx = 0;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat && (mat.name === 'Mat_Glass' || mat.name === 'Mat_MirrorPlane')) return;
      const edges = new THREE.EdgesGeometry(obj.geometry, thresholdAngle);
      const line = new THREE.LineSegments(edges, material);
      line.matrixAutoUpdate = false;
      line.raycast = () => {};
      container.add(line);
      list.push({ key: `${obj.uuid}_${idx++}`, source: obj, edges, line });
    });
    return { group: container, entries: list };
  }, [root, thresholdAngle, material]);

  useEffect(
    () => () => {
      for (const entry of entries) {
        entry.edges.dispose();
      }
      material.dispose();
    },
    [entries, material]
  );

  useFrame(() => {
    const invGroupWorld = _invOverlayWorld.copy(group.matrixWorld).invert();
    for (const entry of entries) {
      entry.line.visible = entry.source.visible;
      if (!entry.source.visible) continue;
      entry.line.matrix.multiplyMatrices(invGroupWorld, entry.source.matrixWorld);
    }
  });

  return <primitive object={group} />;
};

const _invOverlayWorld = new THREE.Matrix4();
