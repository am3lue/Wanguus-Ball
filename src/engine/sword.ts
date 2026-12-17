// Procedural low-poly sword for the blast morph: blade points along +Y,
// guard at the origin, grip and pommel below. Unit height is ~1.38, scaled
// per instance in the engine to ~14–17 mm so the silhouette reads clearly as
// a sword while flying across the screen.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function createSwordGeometry(): THREE.BufferGeometry {
  const blade = new THREE.ConeGeometry(0.16, 1.0, 4, 1);
  blade.rotateY(Math.PI / 4);
  blade.translate(0, 0.07 + 0.5, 0);

  const guard = new THREE.BoxGeometry(0.52, 0.09, 0.15);
  guard.translate(0, 0.025, 0);

  const grip = new THREE.BoxGeometry(0.085, 0.3, 0.085);
  grip.translate(0, -0.17, 0);

  const pommel = new THREE.ConeGeometry(0.11, 0.16, 4, 1);
  pommel.rotateY(Math.PI / 4);
  pommel.rotateX(Math.PI); // point down
  pommel.translate(0, -0.4, 0);

  const merged = mergeGeometries([blade, guard, grip, pommel], false);
  if (!merged) throw new Error('failed to build sword geometry');
  blade.dispose();
  guard.dispose();
  grip.dispose();
  pommel.dispose();
  // Non-indexed with recomputed normals gives crisp faceted blade planes.
  const flat = merged.index ? merged.toNonIndexed() : merged;
  if (flat !== merged) merged.dispose();
  flat.computeVertexNormals();
  return flat;
}
