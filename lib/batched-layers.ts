import * as THREE from "three";

type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

/** What a part looks like at the moment, as the material it is drawn with. */
type Shown = THREE.MeshStandardMaterial | null;

const MAX_VERTICES = 8_000_000;
const layerKey = ({ opacity, transparent, emissive }: THREE.MeshStandardMaterial) =>
  `${opacity}|${transparent}|${emissive.getHex()}`;

/**
 * Draws many meshes with a few draw calls. The meshes stay the source of what
 * is visible and in which colour, but are not rendered themselves: `sync`
 * carries their state over to batches, one layer per opacity.
 */
export class BatchedLayers {
  private layers = new Map<string, Layer>();
  private shown = new Map<Part, Shown>();
  private center: THREE.Vector3;

  constructor(
    private parent: THREE.Object3D,
    private parts: Part[],
  ) {
    // Batches hold single precision matrices. Relative to the centre of the
    // model they stay exact for models with national grid coordinates.
    this.center = parts
      .reduce((box, { matrixWorld: { elements: e } }) => box.expandByPoint(new THREE.Vector3(e[12], e[13], e[14])), new THREE.Box3())
      .getCenter(new THREE.Vector3());
  }

  sync() {
    const changes = new Map<string, Part[]>();
    for (const part of this.parts) {
      const next = part.visible ? part.material : null;
      const last = this.shown.get(part) ?? null;
      if (next === last) continue;
      this.shown.set(part, next);
      const nextKey = next && layerKey(next);
      const lastKey = last && layerKey(last);
      if (lastKey && lastKey !== nextKey) this.layers.get(lastKey)?.hide(part);
      if (nextKey) {
        const list = changes.get(nextKey);
        if (list) list.push(part);
        else changes.set(nextKey, [part]);
      }
    }
    for (const [key, changed] of changes) {
      let parts = changed;
      let layer = this.layers.get(key);
      if (!layer || parts.some((part) => !layer!.has(part))) {
        // A new layer starts hidden, so the parts of the old one are shown again.
        parts = [...new Set([...(layer?.visibleParts() ?? []), ...parts])];
        layer?.dispose();
        layer = new Layer(this.parent, parts, this.center);
        this.layers.set(key, layer);
      }
      for (const part of parts) layer.show(part);
    }
    for (const [key, layer] of this.layers) {
      if (layer.visibleCount > 0) continue;
      layer.dispose();
      this.layers.delete(key);
    }
  }

  dispose() {
    this.layers.forEach((layer) => layer.dispose());
    this.layers.clear();
  }
}

/** Parts that differ in colour only. */
class Layer {
  private batches: THREE.BatchedMesh[] = [];
  private material: THREE.MeshStandardMaterial;
  private slots = new Map<Part, { batch: THREE.BatchedMesh; id: number }>();
  private visible = new Set<Part>();

  constructor(parent: THREE.Object3D, parts: Part[], center: THREE.Vector3) {
    this.material = parts[0].material.clone();
    this.material.color.set(0xffffff);
    // Weak tints and glass do not hide what is behind them, in other models too.
    const faint = this.material.opacity < 0.5;
    this.material.depthWrite = !faint;

    const toCenter = new THREE.Matrix4().makeTranslation(center.clone().negate());
    const matrix = new THREE.Matrix4();
    for (const chunk of chunks(parts)) {
      const batch = new THREE.BatchedMesh(chunk.parts.length, chunk.vertices, chunk.indices, this.material);
      batch.perObjectFrustumCulled = false;
      batch.frustumCulled = false;
      batch.sortObjects = this.material.transparent;
      batch.renderOrder = faint ? 1 : 0;
      batch.raycast = () => {}; // the parts are picked
      batch.matrixAutoUpdate = false;
      batch.matrixWorldAutoUpdate = false;
      batch.matrixWorld.makeTranslation(center);

      const geometryIds = new Map<string, number>();
      for (const part of chunk.parts) {
        const key = geometryKey(part);
        let geometryId = geometryIds.get(key);
        if (geometryId === undefined) {
          geometryId = batch.addGeometry(isMirrored(part) ? flipped(part.geometry) : part.geometry);
          geometryIds.set(key, geometryId);
        }
        const id = batch.addInstance(geometryId);
        batch.setMatrixAt(id, matrix.multiplyMatrices(toCenter, part.matrixWorld));
        batch.setVisibleAt(id, false);
        this.slots.set(part, { batch, id });
      }
      parent.add(batch);
      this.batches.push(batch);
    }
  }

  get visibleCount() {
    return this.visible.size;
  }

  visibleParts() {
    return this.visible;
  }

  has(part: Part) {
    return this.slots.has(part);
  }

  show(part: Part) {
    const { batch, id } = this.slots.get(part)!;
    batch.setColorAt(id, part.material.color);
    batch.setVisibleAt(id, true);
    this.visible.add(part);
  }

  hide(part: Part) {
    const slot = this.slots.get(part);
    if (!slot) return;
    slot.batch.setVisibleAt(slot.id, false);
    this.visible.delete(part);
  }

  dispose() {
    for (const batch of this.batches) {
      batch.removeFromParent();
      batch.dispose();
    }
    this.material.dispose();
  }
}

// A batch has one winding order, so mirrored parts need their triangles turned around.
const isMirrored = (part: Part) => part.matrixWorld.determinant() < 0;
const geometryKey = (part: Part) => `${part.geometry.id}|${isMirrored(part)}`;

function flipped(geometry: THREE.BufferGeometry) {
  const copy = geometry.clone();
  const index = copy.index!.array;
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  return copy;
}

/** Splits parts so that no batch outgrows what one GPU buffer can hold. */
function chunks(parts: Part[]) {
  const result: { parts: Part[]; vertices: number; indices: number }[] = [];
  let chunk = { parts: [] as Part[], vertices: 0, indices: 0 };
  let seen = new Set<string>();
  for (const part of parts) {
    const key = geometryKey(part);
    const size = part.geometry.attributes.position.count;
    if (chunk.vertices > 0 && !seen.has(key) && chunk.vertices + size > MAX_VERTICES) {
      result.push(chunk);
      chunk = { parts: [], vertices: 0, indices: 0 };
      seen = new Set();
    }
    if (!seen.has(key)) {
      seen.add(key);
      chunk.vertices += size;
      chunk.indices += part.geometry.index!.count;
    }
    chunk.parts.push(part);
  }
  result.push(chunk);
  return result;
}
