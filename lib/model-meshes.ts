import * as THREE from "three";
import { BatchedLayers } from "./batched-layers";
import type { Appearance } from "./element-appearance";
import type { ModelGeometry, Shape } from "@/services/model-geometry";

/**
 * The meshes of one model. Elements placed from the same IFC geometry share
 * one buffer, and meshes that look the same share one material. The meshes are
 * there to be picked, measured, coloured and hidden. What is drawn are batches
 * of them, which `sync` brings up to date.
 */
export class ModelMeshes {
  readonly group = new THREE.Group();
  /** Not visible, so the renderer skips the meshes. Their own flags count. */
  readonly parts = new THREE.Group();
  private batches: BatchedLayers;
  private originals = new Map<
    THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>,
    THREE.MeshStandardMaterial
  >();
  private geometries: THREE.BufferGeometry[];
  private materials = new Map<string, THREE.MeshStandardMaterial>();

  constructor(
    { shapes, expressIDs, shapeOf, colors, matrices }: ModelGeometry,
    modelID: number,
    transform: THREE.Matrix4,
  ) {
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    this.geometries = shapes.map(toBufferGeometry);
    for (let i = 0; i < expressIDs.length; i++) {
      const [x, y, z, w] = colors.subarray(i * 4, i * 4 + 4);
      const material = this.material(color.setRGB(x, y, z), w, w < 1);
      const mesh = new THREE.Mesh(this.geometries[shapeOf[i]], material);
      mesh.applyMatrix4(matrix.fromArray(matrices, i * 16));
      mesh.userData = { expressID: expressIDs[i], modelID };
      this.originals.set(mesh, material);
      this.parts.add(mesh);
    }
    this.parts.visible = false;
    this.group.add(this.parts);
    this.group.applyMatrix4(transform);

    // Models do not move, so their matrices need not be computed for every frame.
    this.group.updateMatrixWorld(true);
    this.group.traverse((object) => {
      object.matrixAutoUpdate = false;
      object.matrixWorldAutoUpdate = false;
    });
    this.batches = new BatchedLayers(this.group, Array.from(this.originals.keys()));
  }

  apply(appearanceOf: (expressID: number) => Appearance, selected: THREE.MeshStandardMaterial) {
    const color = new THREE.Color();
    for (const [mesh, original] of this.originals) {
      const { visible, material } = appearanceOf(mesh.userData.expressID);
      mesh.visible = visible;
      if (material === "original") mesh.material = original;
      else if (material === "selected") mesh.material = selected;
      else mesh.material = this.material(color.set(material.color), material.opacity, true);
    }
  }

  /** To be called before a frame is drawn. */
  sync() {
    this.batches.sync();
  }

  dispose() {
    this.batches.dispose();
    this.geometries.forEach((geometry) => geometry.dispose());
    this.materials.forEach((material) => material.dispose());
    this.group.removeFromParent();
  }

  private material(color: THREE.Color, opacity: number, transparent: boolean) {
    const key = `${color.r}|${color.g}|${color.b}|${opacity}|${transparent}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        color: color.clone(),
        side: THREE.DoubleSide,
        transparent,
        opacity,
      });
      this.materials.set(key, material);
    }
    return material;
  }
}

function toBufferGeometry({ positions, normals, indices }: Shape) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}
