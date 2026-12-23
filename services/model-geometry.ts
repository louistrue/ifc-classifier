import type { IfcAPI } from "web-ifc";

type Floats = Float32Array<ArrayBuffer>;
type Indices = Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;

export interface Shape {
  positions: Floats;
  normals: Floats;
  indices: Indices;
}

/** The geometry of a model in a form that can be passed between threads. */
export interface ModelGeometry {
  shapes: Shape[];
  /** For every part: its element, the index of its shape, RGBA and placement. */
  expressIDs: Uint32Array<ArrayBuffer>;
  shapeOf: Uint32Array<ArrayBuffer>;
  colors: Float64Array<ArrayBuffer>;
  matrices: Float64Array<ArrayBuffer>;
}

const BLOCK_BYTES = 4 * 1024 * 1024;

/**
 * Hands out arrays that share a few large buffers. A model can have a hundred
 * thousand shapes, and every buffer adds to the cost of passing them on.
 */
class Blocks {
  readonly buffers: ArrayBuffer[] = [];
  private used = BLOCK_BYTES;

  floats(length: number): Floats {
    return new Float32Array(...this.take(length * 4), length);
  }

  indices(length: number, wide: boolean): Indices {
    return wide
      ? new Uint32Array(...this.take(length * 4), length)
      : new Uint16Array(...this.take(length * 2), length);
  }

  private take(bytes: number): [ArrayBuffer, number] {
    if (bytes > BLOCK_BYTES / 4) {
      const own = new ArrayBuffer(bytes);
      this.buffers.unshift(own); // the block being filled stays last
      return [own, 0];
    }
    if (this.used + bytes > BLOCK_BYTES) {
      this.buffers.push(new ArrayBuffer(BLOCK_BYTES));
      this.used = 0;
    }
    const offset = this.used;
    this.used += Math.ceil(bytes / 4) * 4;
    return [this.buffers[this.buffers.length - 1], offset];
  }
}

/** Reads every part of a model. Parts placed from the same IFC geometry share a shape. */
export function readGeometry(api: IfcAPI, modelID: number) {
  const blocks = new Blocks();
  const shapes: Shape[] = [];
  const shapeIndex = new Map<number, number>();
  const expressIDs: number[] = [];
  const shapeOf: number[] = [];
  const colors: number[] = [];
  const matrices: number[] = [];

  const elements = api.LoadAllGeometry(modelID);
  for (let i = 0; i < elements.size(); i++) {
    const element = elements.get(i);
    const parts = element.geometries;
    for (let j = 0; j < parts.size(); j++) {
      const { geometryExpressID, color, flatTransformation } = parts.get(j);
      let index = shapeIndex.get(geometryExpressID);
      if (index === undefined) {
        index = shapes.push(readShape(api, modelID, geometryExpressID, blocks)) - 1;
        shapeIndex.set(geometryExpressID, index);
      }
      if (!shapes[index].indices.length) continue;
      expressIDs.push(element.expressID);
      shapeOf.push(index);
      colors.push(color.x, color.y, color.z, color.w);
      matrices.push(...flatTransformation);
    }
  }

  const geometry: ModelGeometry = {
    shapes,
    expressIDs: Uint32Array.from(expressIDs),
    shapeOf: Uint32Array.from(shapeOf),
    colors: Float64Array.from(colors),
    matrices: Float64Array.from(matrices),
  };
  const buffers = [
    ...blocks.buffers,
    geometry.expressIDs.buffer,
    geometry.shapeOf.buffer,
    geometry.colors.buffer,
    geometry.matrices.buffer,
  ];
  return { geometry, buffers };
}

/** web-ifc interleaves position and normal, three floats each. */
function readShape(api: IfcAPI, modelID: number, id: number, blocks: Blocks): Shape {
  const data = api.GetGeometry(modelID, id);
  const vertices = api.GetVertexArray(data.GetVertexData(), data.GetVertexDataSize());
  const triangles = api.GetIndexArray(data.GetIndexData(), data.GetIndexDataSize());
  const count = vertices.length / 6;
  const positions = blocks.floats(count * 3);
  const normals = blocks.floats(count * 3);
  for (let from = 0, to = 0; from < vertices.length; from += 6, to += 3) {
    for (let axis = 0; axis < 3; axis++) {
      positions[to + axis] = vertices[from + axis];
      normals[to + axis] = vertices[from + 3 + axis];
    }
  }
  const indices = blocks.indices(triangles.length, count > 0xffff);
  indices.set(triangles);
  data.delete();
  return { positions, normals, indices };
}
