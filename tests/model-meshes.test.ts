import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import * as THREE from "three";
import { IfcAPI, IFCWALL, IFCWINDOW, Properties } from "web-ifc";
import { ModelMeshes } from "../lib/model-meshes";
import { IFCElementExtractor } from "../services/ifc-element-extractor";
import { getAllElementProperties } from "../services/ifc-properties";
import { readGeometry } from "../services/model-geometry";
import { propertyNames } from "../services/property-names";

const api = new IfcAPI();
let model: number;
let windows: number[];

const idsOf = (type: number) => Array.from(api.GetLineIDsWithType(model, type));
const meshesFor = (transform: THREE.Matrix4) =>
  new ModelMeshes(readGeometry(api, model).geometry, model, transform);
const meshesOf = (meshes: ModelMeshes, id: number) =>
  meshes.parts.children.filter((mesh) => mesh.userData.expressID === id) as THREE.Mesh[];
const looks = (meshes: THREE.Mesh[]) =>
  new Set(meshes.map(({ material }) => {
    const { color, opacity } = material as THREE.MeshStandardMaterial;
    return `${color.getHexString()} ${opacity.toFixed(1)}`;
  }));

before(async () => {
  await api.Init();
  model = api.OpenModel(new Uint8Array(readFileSync(new URL("fixtures/sample.ifc", import.meta.url))));
  windows = idsOf(IFCWINDOW);
});

test("instances of one type share geometry and materials", () => {
  const meshes = meshesFor(new THREE.Matrix4());
  const [first, second] = windows.map((id) => meshesOf(meshes, id));
  assert.equal(first.length, 4);
  first.forEach((mesh, i) => {
    assert.equal(mesh.geometry, second[i].geometry);
    assert.equal(mesh.material, second[i].material);
    assert.notDeepEqual(mesh.matrixWorld, second[i].matrixWorld);
  });
});

test("every part of an element gets its own material back", () => {
  const meshes = meshesFor(new THREE.Matrix4());
  const selected = new THREE.MeshStandardMaterial();
  const parts = meshesOf(meshes, windows[0]);
  const before = parts.map((mesh) => mesh.material);
  assert.equal(looks(parts).size, 3);

  meshes.apply(() => ({ visible: true, material: { color: "#ff0000", opacity: 0.9 } }), selected);
  assert.deepEqual([...looks(parts)], ["ff0000 0.9"]);
  meshes.apply(() => ({ visible: true, material: "selected" }), selected);
  assert.ok(parts.every((mesh) => mesh.material === selected));
  meshes.apply((id) => ({ visible: id !== windows[0], material: "original" }), selected);
  assert.deepEqual(parts.map((mesh) => mesh.material), before);
  assert.ok(parts.every((mesh) => !mesh.visible));
  assert.ok(meshesOf(meshes, windows[1]).every((mesh) => mesh.visible));
});

test("meshes can be picked where the model says they are, in a moved group too", () => {
  const meshes = meshesFor(new THREE.Matrix4().makeTranslation(100, 0, 0));
  new THREE.Scene().add(meshes.group);
  meshes.sync();
  const wall = idsOf(IFCWALL)[0];
  const box = new THREE.Box3().setFromObject(meshesOf(meshes, wall)[0]);
  assert.ok(box.min.x > 90);
  const centre = box.getCenter(new THREE.Vector3());
  const ray = new THREE.Raycaster(
    centre.clone().add(new THREE.Vector3(0, 100, 0)),
    new THREE.Vector3(0, -1, 0),
  );
  assert.ok(ray.intersectObject(meshes.group).some((hit) => hit.object.userData.expressID === wall));
});

const batchesOf = (meshes: ModelMeshes) =>
  meshes.group.children.filter((child) => child instanceof THREE.BatchedMesh) as THREE.BatchedMesh[];
const visibleIn = (batch: THREE.BatchedMesh) =>
  Array.from({ length: batch.instanceCount }, (_, id) => id).filter((id) => batch.getVisibleAt(id));

test("everything is drawn once, in one batch per opacity", () => {
  const meshes = meshesFor(new THREE.Matrix4());
  const drawn = () => batchesOf(meshes).reduce((sum, batch) => sum + visibleIn(batch).length, 0);
  const selected = new THREE.MeshStandardMaterial({ opacity: 0.85, transparent: true });
  const total = meshes.parts.children.length;
  meshes.sync();
  assert.equal(batchesOf(meshes).length, 2); // solid and glass
  assert.equal(drawn(), total);

  meshes.apply((id) => ({ visible: true, material: id === windows[0] ? "selected" : "original" }), selected);
  meshes.sync();
  assert.equal(batchesOf(meshes).length, 3);
  assert.equal(drawn(), total);

  meshes.apply((id) => ({ visible: true, material: windows.slice(0, 2).includes(id) ? "selected" : "original" }), selected);
  meshes.sync();
  assert.equal(drawn(), total, "the first stays when a second is selected");

  meshes.apply((id) => ({ visible: id !== windows[0], material: "original" }), selected);
  meshes.sync();
  assert.equal(batchesOf(meshes).length, 2);
  assert.equal(drawn(), total - 4);

  meshes.apply(() => ({ visible: true, material: { color: "#ff0000", opacity: 0.9 } }), selected);
  meshes.sync();
  const [batch, ...others] = batchesOf(meshes);
  assert.equal(others.length, 0);
  const color = new THREE.Color();
  for (const id of visibleIn(batch)) {
    batch.getColorAt(id, color);
    assert.equal(color.getHexString(), "ff0000");
  }
  meshes.dispose();
  assert.equal(batchesOf(meshes).length, 0);
});

test("batches place their parts where the meshes are, far from the origin and mirrored too", () => {
  const far = new THREE.Matrix4().makeTranslation(2_600_000, 0, 1_200_000).scale(new THREE.Vector3(-1, 1, 1));
  const meshes = meshesFor(far);
  meshes.sync();
  const expected = new THREE.Box3().setFromObject(meshes.parts);
  const actual = new THREE.Box3();
  const matrix = new THREE.Matrix4();
  const box = new THREE.Box3();
  let facingOut = 0;
  for (const batch of batchesOf(meshes)) {
    for (const id of visibleIn(batch)) {
      batch.getMatrixAt(id, matrix);
      assert.ok(Math.abs(matrix.elements[12]) < 1000, "relative to the model");
      batch.getBoundingBoxAt(batch.getGeometryIdAt(id), box);
      actual.union(box.applyMatrix4(matrix).applyMatrix4(batch.matrixWorld));
      if (matrix.determinant() < 0) facingOut += windingAgreesWithNormals(batch, batch.getGeometryIdAt(id)) ? 0 : 1;
    }
  }
  assert.ok(actual.min.distanceTo(expected.min) < 0.01 && actual.max.distanceTo(expected.max) < 0.01);
  assert.equal(facingOut, meshes.parts.children.length);
});

/** Whether the first triangle turns the way its normals point, before any mirroring. */
function windingAgreesWithNormals(batch: THREE.BatchedMesh, geometryId: number) {
  const { start } = batch.getGeometryRangeAt(geometryId)!;
  const { position, normal } = batch.geometry.attributes;
  const [a, b, c] = [0, 1, 2].map((i) =>
    new THREE.Vector3().fromBufferAttribute(position, batch.geometry.index!.getX(start + i)));
  const n = new THREE.Vector3().fromBufferAttribute(normal, batch.geometry.index!.getX(start));
  return b.sub(a).cross(c.sub(a)).dot(n) > 0;
}

test("property names are the sets and properties of the model", () => {
  assert.deepEqual(propertyNames(api, model).sort(), [
    "Identity Data.Iden property 0",
    "Identity Data.Iden property 1",
    "Pset_Common.Pset property 0",
    "Pset_Common.Pset property 1",
  ]);
});

test("the properties of an element leave out its geometry", async () => {
  api.properties ??= new Properties(api);
  const { ifcType, attributes, propertySets } = await getAllElementProperties(api, model, windows[0]);
  assert.equal(ifcType?.toUpperCase(), "IFCWINDOW");
  assert.match(attributes.Name.value, /^Window /);
  assert.equal(attributes.Representation, undefined);
  assert.equal(Object.keys(propertySets["Pset_Common"]).length, 2);
  assert.equal(propertySets["Element Attributes"].Name, attributes.Name.value);
  const typeSet = Object.keys(propertySets).find((name) => name.startsWith("Type Attributes"));
  assert.equal(typeSet, "Type Attributes: Window type 0");
});

test("the element list has every line with its type", () => {
  const elements = IFCElementExtractor.getAllElements(api, model);
  assert.equal(elements.length, api.GetAllLines(model).size());
  assert.deepEqual(
    elements.filter((element) => element.type.toUpperCase() === "IFCWINDOW").map((element) => element.expressID).sort(),
    windows.toSorted(),
  );
});

test("objects are the project, spatial elements, products and types", () => {
  const counts: Record<string, number> = {};
  for (const { type } of IFCElementExtractor.getObjects(api, model)) {
    counts[type.toUpperCase()] = (counts[type.toUpperCase()] ?? 0) + 1;
  }
  assert.deepEqual(counts, {
    IFCPROJECT: 1,
    IFCSITE: 1,
    IFCBUILDING: 1,
    IFCBUILDINGSTOREY: 2,
    IFCWALL: 4,
    IFCWINDOW: 4,
    IFCPIPESEGMENT: 4,
    IFCWINDOWTYPE: 1,
  });
});

test("a line that cannot be read does not stop the search for objects", () => {
  const { expressID: unreadable } = IFCElementExtractor.getAllElements(api, model).find(
    (element) => windows.includes(element.expressID),
  )!;
  const partial = Object.create(api) as IfcAPI;
  partial.GetLine = (id, expressID, ...rest) => {
    if (expressID === unreadable) throw new Error("unreadable");
    return api.GetLine(id, expressID as number, ...rest);
  };
  const found = IFCElementExtractor.getObjects(partial, model).map((element) => element.expressID);
  assert.ok(!found.includes(unreadable));
  assert.ok(windows.every((id) => id === unreadable || found.includes(id)));
});
