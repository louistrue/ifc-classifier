import * as THREE from "three";
import type { IfcAPI, IfcGeometry } from "web-ifc";
import { BatchedLayers } from "./batched-layers";
import type { Appearance } from "./element-appearance";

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
  private geometries = new Map<number, THREE.BufferGeometry>();
  private materials = new Map<string, THREE.MeshStandardMaterial>();

  constructor(
    private ifcApi: IfcAPI,
    private modelID: number,
    transform: THREE.Matrix4,
  ) {
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const elements = ifcApi.LoadAllGeometry(modelID);
    for (let i = 0; i < elements.size(); i++) {
      const element = elements.get(i);
      const parts = element.geometries;
      for (let j = 0; j < parts.size(); j++) {
        const part = parts.get(j);
        const { x, y, z, w } = part.color;
        const material = this.material(color.setRGB(x, y, z), w, w < 1);
        const geometry = this.geometry(part.geometryExpressID);
        if (!geometry.index?.count) continue;
        const mesh = new THREE.Mesh(geometry, material);
        mesh.applyMatrix4(matrix.fromArray(part.flatTransformation));
        mesh.userData = { expressID: element.expressID, modelID };
        this.originals.set(mesh, material);
        this.parts.add(mesh);
      }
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

  private geometry(id: number) {
    let geometry = this.geometries.get(id);
    if (!geometry) {
      const data = this.ifcApi.GetGeometry(this.modelID, id);
      geometry = toBufferGeometry(this.ifcApi, data);
      data.delete();
      this.geometries.set(id, geometry);
    }
    return geometry;
  }
}

/** web-ifc interleaves position and normal, three floats each. */
function toBufferGeometry(ifcApi: IfcAPI, data: IfcGeometry) {
  const vertices = ifcApi.GetVertexArray(data.GetVertexData(), data.GetVertexDataSize());
  const indices = ifcApi.GetIndexArray(data.GetIndexData(), data.GetIndexDataSize());
  const count = vertices.length / 6;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  for (let from = 0, to = 0; from < vertices.length; from += 6, to += 3) {
    for (let axis = 0; axis < 3; axis++) {
      positions[to + axis] = vertices[from + axis];
      normals[to + axis] = vertices[from + 3 + axis];
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(
    new THREE.BufferAttribute(count > 0xffff ? indices : Uint16Array.from(indices), 1),
  );
  return geometry;
}
