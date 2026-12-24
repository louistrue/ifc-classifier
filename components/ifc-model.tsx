"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { invalidate, useFrame, useThree } from "@react-three/fiber";
import {
  buildClassificationTints,
  elementAppearance,
} from "@/lib/element-appearance";
import { ModelMeshes } from "@/lib/model-meshes";
import {
  useIFCContext,
  LoadedModelData,
} from "@/context/ifc-context";
import * as THREE from "three";

interface IFCModelProps {
  modelData: LoadedModelData;
  outlineLayer: number; // New prop for the outline layer number
}

export function IFCModel({ modelData, outlineLayer }: IFCModelProps) {
  const { scene, camera, controls } = useThree(); // Get controls directly
  const meshesRef = useRef<ModelMeshes | null>(null);

  const {
    parser,
    occurrenceLookups,
    setSpatialTreeForModel,
    setElementProperties,
    selectedElement,
    selectedElements,
    highlightedClassificationCode,
    highlightedElements,
    previewingRuleId,
    setModelIDForLoadedModel,
    setAvailableCategoriesForModel,
    classifications,
    showAllClassificationColors,
    userHiddenElements,
    hiddenModelIds,
    setRawBufferForModel,
    baseCoordinationMatrix,
    setBaseCoordinationMatrix,
    getElementPropertiesCached,
  } = useIFCContext();

  const [internalApiIdForEffects, setInternalApiIdForEffects] = useState<
    number | null
  >(null);
  const [
    modelMeshesProcessedForInitialView,
    setModelMeshesProcessedForInitialView,
  ] = useState(false);

  // New material for selected elements (simple color change)
  const selectionMaterial = useMemo(() => {
    return new THREE.MeshStandardMaterial({
      color: 0xffaa00, // Bright orange for selection
      emissive: 0x332200, // Slight emissive quality
      transparent: true,
      opacity: 0.85, // Slightly more opaque than general highlight
      side: THREE.DoubleSide, // Ensure it's visible from all angles
      depthTest: true, // Standard depth testing
    });
  }, []);

  useEffect(() => () => selectionMaterial.dispose(), [selectionMaterial]);

  // Load this specific IFC model
  useEffect(() => {
    if (!modelData.url || !parser) return;
    setModelMeshesProcessedForInitialView(false); // <<< RESET FLAG FOR NEW MODEL LOAD

    // The model can be removed at any point while the worker reads it
    let cancelled = false;
    let openModelID: number | null = null;

    const loadThisModel = async () => {
      try {
        console.log(
          `IFCModel (${modelData.id}): Loading from URL:`,
          modelData.url
        );
        const { modelID, file, types, coordination } = await parser.open(modelData.url);
        if (cancelled) {
          parser.close(modelID);
          return;
        }
        openModelID = modelID;
        console.log(
          `IFCModel (${modelData.id}): Opened. Internal IFC Model ID:`,
          modelID
        );
        setRawBufferForModel(modelData.id, file);
        setModelIDForLoadedModel(modelData.id, modelID);
        setAvailableCategoriesForModel(modelID, types.map(([code]) => String(code)));

        const transform = new THREE.Matrix4();
        if (baseCoordinationMatrix) {
          const base = new THREE.Matrix4().fromArray(baseCoordinationMatrix);
          transform.multiplyMatrices(base.invert(), new THREE.Matrix4().fromArray(coordination));
        } else {
          setBaseCoordinationMatrix(coordination);
        }

        // Both are requested now, so that they come before what other panels ask for
        const geometryRequest = parser.geometry(modelID, transform.toArray());
        const treeRequest = parser.spatialTree(modelID);
        treeRequest.catch(() => {}); // handled below, unless the geometry fails first

        const geometry = await geometryRequest;
        if (cancelled) return;
        const meshes = new ModelMeshes(geometry, modelID, transform);
        meshes.group.name = `IFCModelGroup_${modelData.id}_${modelID}`;
        meshesRef.current = meshes;
        scene.add(meshes.group);
        setInternalApiIdForEffects(modelID);
        invalidate();

        const tree = await treeRequest;
        if (cancelled) return;
        setSpatialTreeForModel(modelID, tree);
        console.log(
          `IFCModel (${modelData.id}): Spatial structure ${tree ? "extracted" : "extraction failed or empty"}.`
        );
      } catch (error) {
        if (!cancelled) console.error(`IFCModel (${modelData.id}): Error loading:`, error);
      }
    };
    loadThisModel();

    return () => {
      cancelled = true;
      if (openModelID !== null) parser.close(openModelID);
      meshesRef.current?.dispose();
      meshesRef.current = null;
      invalidate();
    };
  }, [
    modelData.url,
    parser,
    scene,
    modelData.id,
    setModelIDForLoadedModel,
    setSpatialTreeForModel,
    setAvailableCategoriesForModel,
    setInternalApiIdForEffects,
    setRawBufferForModel,
  ]);

  // New useEffect for initial camera positioning
  useEffect(() => {
    if (meshesRef.current && internalApiIdForEffects !== null && !modelMeshesProcessedForInitialView && camera instanceof THREE.PerspectiveCamera && controls) {
      console.log(
        `IFCModel (${modelData.id}): Setting initial camera view for model ID ${internalApiIdForEffects}`
      );

      const bbox = new THREE.Box3().setFromObject(meshesRef.current.group);
      const center = bbox.getCenter(new THREE.Vector3());
      const size = bbox.getSize(new THREE.Vector3());

      const pCamera = camera as THREE.PerspectiveCamera; // Cast after check
      const maxDim = Math.max(size.x, size.y, size.z);
      const fov = pCamera.fov * (Math.PI / 180);
      let cameraZ = Math.abs(maxDim / 2 / Math.tan(fov / 2));
      cameraZ *= 1.5;

      // If maxDim is very small or zero, provide a default zoom
      if (cameraZ === 0 || !isFinite(cameraZ)) {
        cameraZ = 10; // Default distance if model is point-like or flat
      }

      pCamera.position.set(
        center.x,
        center.y + size.y * 0.25,
        center.z + cameraZ
      );
      pCamera.lookAt(center);

      // Controls type is OrbitControlsImpl from drei, but we can treat it as having target and update
      (controls as any).target.copy(center);
      (controls as any).update();

      setModelMeshesProcessedForInitialView(true);
    }
  }, [internalApiIdForEffects, modelMeshesProcessedForInitialView, camera, controls, modelData.id]);

  // Also picks up what search hides directly on the meshes
  useFrame(() => meshesRef.current?.sync());

  // Expand classification colours once per change of classifications or lookup, never per mesh/frame
  const classificationTints = useMemo(() => {
    if (internalApiIdForEffects === null || !showAllClassificationColors) {
      return undefined;
    }
    return buildClassificationTints(
      internalApiIdForEffects,
      classifications,
      occurrenceLookups,
    );
  }, [
    internalApiIdForEffects,
    showAllClassificationColors,
    classifications,
    occurrenceLookups,
  ]);

  const appearanceOf = useMemo(() => {
    if (internalApiIdForEffects === null) return null;
    return elementAppearance(internalApiIdForEffects, {
      classifications,
      highlightedClassificationCode,
      previewElements: previewingRuleId ? highlightedElements : null,
      showAllClassificationColors,
      userHiddenElements,
      selectedElements,
      occurrenceLookup: occurrenceLookups,
      precomputedTints: classificationTints,
    });
  }, [
    internalApiIdForEffects,
    classifications,
    highlightedClassificationCode,
    previewingRuleId,
    highlightedElements,
    showAllClassificationColors,
    userHiddenElements,
    selectedElements,
    occurrenceLookups,
    classificationTints,
  ]);

  // Colours and visibility of the elements
  useEffect(() => {
    const meshes = meshesRef.current;
    if (!meshes || !appearanceOf) return;

    const modelHidden = hiddenModelIds.includes(modelData.id);
    meshes.group.visible = !modelHidden;
    if (!modelHidden) {
      meshes.apply(appearanceOf, selectionMaterial);
    }
    invalidate();
  }, [
    appearanceOf,
    selectionMaterial,
    hiddenModelIds,
    modelData.id,
  ]);

  // Properties of the selected element
  useEffect(() => {
    if (!selectedElement || internalApiIdForEffects === null || selectedElement.modelID !== internalApiIdForEffects) {
      setElementProperties(null);
      return;
    }
    let cancelled = false; // an answer for a former selection comes too late
    getElementPropertiesCached(internalApiIdForEffects, selectedElement.expressID).then((props) => {
      if (!cancelled) setElementProperties(props ?? { error: "Failed to fetch properties" });
    });
    return () => {
      cancelled = true;
    };
  }, [selectedElement, internalApiIdForEffects, setElementProperties, getElementPropertiesCached]);

  return null;
}
