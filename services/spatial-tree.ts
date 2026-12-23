import {
  IFCBUILDINGSTOREY,
  IFCPROJECT,
  IFCRELAGGREGATES,
  IFCRELCONTAINEDINSPATIALSTRUCTURE,
  type IfcAPI,
} from "web-ifc";
import type { SpatialStructureNode } from "@/context/ifc-context";

// Helper function to get properties from an IFC element
async function getElementData(
  ifcApi: IfcAPI,
  modelID: number,
  expressID: number
): Promise<Partial<SpatialStructureNode>> {
  // Not flattened: that would also read the placement and geometry of every element
  const props = await ifcApi.GetLine(modelID, expressID, false);
  const nodeData: Partial<SpatialStructureNode> = {
    expressID: props.expressID,
    type: ifcApi.GetNameFromTypeCode(props.type) || `TYPE_${props.type}`,
    Name: props.Name?.value,
    GlobalId: props.GlobalId?.value,
    // You can extract more specific properties here if needed
  };
  // Add all properties from the line for debugging or more detailed use if desired
  // for (const key in props) {
  //   if (Object.prototype.hasOwnProperty.call(props, key)) {
  //     // @ts-ignore
  //     nodeData[key] = props[key];
  //   }
  // }
  return nodeData;
}

// Cache for relationship data at model level
const modelRelationshipCache = new Map<number, {
  aggregates: Map<number, number[]>,
  contained: Map<number, number[]>,
}>();

// Cache to track if the emergency fallback has executed per storey (not just per model)
const modelFallbackExecutionCache = new Map<string, boolean>();

// Global element tracker to prevent duplication across storeys
const modelUsedElements = new Map<number, Set<number>>();

// Function to build relationship cache for the entire model (FAST!)
async function buildModelRelationshipCache(ifcApi: IfcAPI, modelID: number) {
  if (modelRelationshipCache.has(modelID)) {
    return modelRelationshipCache.get(modelID)!;
  }

  const aggregates = new Map<number, number[]>();
  const contained = new Map<number, number[]>();

  // Build aggregates cache
  try {
    const relAggregatesIDs = await ifcApi.GetLineIDsWithType(modelID, IFCRELAGGREGATES);
    for (let i = 0; i < relAggregatesIDs.size(); i++) {
      const relAggID = relAggregatesIDs.get(i);
      try {
        const relAgg = await ifcApi.GetLine(modelID, relAggID, false);
        const relatingObj = relAgg.RelatingObject;
        const relatingId =
          (typeof relatingObj?.value === "number" && relatingObj.value) ||
          (typeof relatingObj?.expressID === "number" && relatingObj.expressID) ||
          (typeof relatingObj === "number" && relatingObj) ||
          null;

        if (relatingId && relAgg.RelatedObjects && Array.isArray(relAgg.RelatedObjects)) {
          const children = relAgg.RelatedObjects
            .map((obj: any) =>
              (typeof obj?.value === "number" && obj.value) ||
              (typeof obj?.expressID === "number" && obj.expressID) ||
              (typeof obj === "number" && obj) ||
              null
            )
            .filter((id: any) => typeof id === 'number');

          if (children.length > 0) {
            aggregates.set(relatingId, children);
          }
        }
      } catch (error) {
        console.warn(`Error processing aggregate relationship ${relAggID}:`, error);
      }
    }
  } catch (error) {
    console.warn(`Error loading aggregates for model ${modelID}:`, error);
  }

  // Build contained cache
  try {
    const relContainedIDs = await ifcApi.GetLineIDsWithType(modelID, IFCRELCONTAINEDINSPATIALSTRUCTURE);
    for (let i = 0; i < relContainedIDs.size(); i++) {
      const relContID = relContainedIDs.get(i);
      try {
        const relCont = await ifcApi.GetLine(modelID, relContID, false);
        const relatingStruct = relCont.RelatingStructure;
        const relatingId =
          (typeof relatingStruct?.value === "number" && relatingStruct.value) ||
          (typeof relatingStruct?.expressID === "number" && relatingStruct.expressID) ||
          (typeof relatingStruct === "number" && relatingStruct) ||
          null;

        if (relatingId && relCont.RelatedElements && Array.isArray(relCont.RelatedElements)) {
          const children = relCont.RelatedElements
            .map((obj: any) =>
              (typeof obj?.value === "number" && obj.value) ||
              (typeof obj?.expressID === "number" && obj.expressID) ||
              (typeof obj === "number" && obj) ||
              null
            )
            .filter((id: any) => typeof id === 'number');

          if (children.length > 0) {
            contained.set(relatingId, children);
          }
        }
      } catch (error) {
        console.warn(`Error processing contained relationship ${relContID}:`, error);
      }
    }
  } catch (error) {
    console.warn(`Error loading contained relationships for model ${modelID}:`, error);
  }

  const cache = { aggregates, contained };
  modelRelationshipCache.set(modelID, cache);
  return cache;
}

// Function to clear relationship cache for a model
export function clearModelRelationshipCache(modelID: number) {
  modelRelationshipCache.delete(modelID);
  modelUsedElements.delete(modelID);
  // Clear fallback execution cache for this model (using new per-storey keys)
  const keysToDelete = Array.from(modelFallbackExecutionCache.keys()).filter(key => key.startsWith(`${modelID}-`));
  keysToDelete.forEach(key => modelFallbackExecutionCache.delete(key));
}

// Function to recursively build the spatial structure tree (OPTIMIZED!)
async function buildSpatialTree(
  ifcApi: IfcAPI,
  modelID: number,
  elementID: number,
  parentType?: string,
  cache?: { aggregates: Map<number, number[]>, contained: Map<number, number[]> }
): Promise<SpatialStructureNode | null> {
  const element = await getElementData(ifcApi, modelID, elementID);
  if (!element.type) return null;

  const node: SpatialStructureNode = {
    expressID: elementID,
    type: element.type,
    Name: element.Name,
    GlobalId: element.GlobalId,
    children: [],
    // Include other properties from element if needed
    ...element,
  };

  // Get or build cache
  if (!cache) {
    cache = await buildModelRelationshipCache(ifcApi, modelID);
  }

  // Initialize element tracker for this model
  if (!modelUsedElements.has(modelID)) {
    modelUsedElements.set(modelID, new Set());
  }
  const usedElements = modelUsedElements.get(modelID)!;

  // 1. Decomposed elements (IfcRelAggregates) - CACHED VERSION
  const aggregatedChildren = cache.aggregates.get(elementID);
  if (aggregatedChildren) {
    for (const childId of aggregatedChildren) {
      // Prevent duplicate elements in aggregation as well
      if (usedElements.has(childId)) {
        continue;
      }

      // Mark as used before processing to prevent duplication in contained elements
      usedElements.add(childId);

      const childNode = await buildSpatialTree(
        ifcApi,
        modelID,
        childId,
        element.type,
        cache
      );
      if (childNode) {
        node.children.push(childNode);
      }
    }
  }

  // 2. Contained elements (IfcRelContainedInSpatialStructure) - CACHED & OPTIMIZED

  // OPTIMIZATION: Only process contained elements for main spatial structure, not spaces
  const shouldProcessContained =
    element.type === "IFCBUILDINGSTOREY" || element.type === "IfcBuildingStorey" ||
    element.type === "IFCBUILDING" || element.type === "IfcBuilding" ||
    element.type === "IFCSITE" || element.type === "IfcSite" ||
    element.type === "IFCPROJECT" || element.type === "IfcProject";

  if (shouldProcessContained) {
    const containedChildren = cache.contained.get(elementID);
    if (containedChildren) {

      for (const childExpressID of containedChildren) {
        // Prevent duplicate elements across different storeys
        if (usedElements.has(childExpressID)) {
          continue;
        }

        try {
          // Get the full element data
          const childData = await getElementData(ifcApi, modelID, childExpressID);

          if (childData.type) {
            // Mark element as used to prevent duplication
            usedElements.add(childExpressID);

            // Always add the element to the tree, regardless of type
            const childNode: SpatialStructureNode = {
              expressID: childExpressID,
              type: childData.type,
              Name: childData.Name,
              GlobalId: childData.GlobalId,
              children: [],
              ...childData,
            };

            // OPTIMIZATION: Don't recurse into spaces - they're leaf nodes for performance
            // Spaces will be shown as leaf nodes without their contained elements
            if (
              (childData.type === "IFCSPACE" || childData.type === "IfcSpace") &&
              element.type !== "IFCSPACE" && element.type !== "IfcSpace"
            ) {
              // Spaces are leaf nodes - don't recurse
              node.children.push(childNode);
            } else if (
              childData.type !== "IFCSPACE" && childData.type !== "IfcSpace"
            ) {
              // For non-space elements, add them directly (no recursion needed)
              node.children.push(childNode);
            }

          }
        } catch (error) {
          console.warn(`Error processing contained element ${childExpressID}:`, error);
        }
      }
    }
  }

  // IMPROVED EMERGENCY FALLBACK: Only add unassigned elements to empty storeys
  if ((element.type === "IFCBUILDINGSTOREY" || element.type === "IfcBuildingStorey") && node.children.length === 0) {
    const fallbackKey = `${modelID}-${elementID}`;
    if (!modelFallbackExecutionCache.get(fallbackKey)) {
      modelFallbackExecutionCache.set(fallbackKey, true);

      try {
        const allElementIds = await ifcApi.GetAllLines(modelID);
        let addedCount = 0;

        // Simple type check - only add elements that haven't been used elsewhere
        for (let i = 0; i < allElementIds.size() && addedCount < 50; i++) {
          const elemID = allElementIds.get(i);

          // Skip if element is already used in the spatial tree
          if (usedElements.has(elemID)) {
            continue;
          }

          try {
            const elemData = await getElementData(ifcApi, modelID, elemID);

            // Simple check for building elements (exclude type definitions)
            if (elemData.type &&
              (elemData.type.includes("Wall") ||
                elemData.type.includes("Door") ||
                elemData.type.includes("Window") ||
                elemData.type.includes("Slab") ||
                elemData.type.includes("Column") ||
                elemData.type.includes("Beam")) &&
              // Exclude type definitions - only include actual instances
              !elemData.type.includes("Type")) {

              // Mark as used to prevent future duplication
              usedElements.add(elemID);

              node.children.push({
                expressID: elemID,
                type: elemData.type,
                Name: elemData.Name,
                GlobalId: elemData.GlobalId,
                children: [],
                ...elemData,
              });

              addedCount++;
            }
          } catch (e) {
            // Skip failed elements
          }
        }

      } catch (e) {
        // Fail silently
      }
    }
  }

  return node;
}

export async function fetchFullSpatialStructure(
  ifcApi: IfcAPI,
  modelID: number
): Promise<SpatialStructureNode | null> {
  // Reset used elements cache for this model to ensure clean start
  if (modelUsedElements.has(modelID)) {
    modelUsedElements.delete(modelID);
  }

  const projectIDs = await ifcApi.GetLineIDsWithType(modelID, IFCPROJECT);
  if (projectIDs.size() === 0) {
    console.error("IFCModel: No IFCPROJECT found in the model.");
    return null;
  }

  // Build relationship cache ONCE for the entire model - HUGE PERFORMANCE BOOST!
  const cache = await buildModelRelationshipCache(ifcApi, modelID);

  const projectID = projectIDs.get(0); // Assume single project

  try {
    const tree = await buildSpatialTree(ifcApi, modelID, projectID, undefined, cache);

    if (!tree) {
      return null;
    }

    // FALLBACK: Ensure all building storeys are discovered even if not properly linked
    await ensureAllStoreysIncluded(ifcApi, modelID, tree);

    return tree;
  } catch (error) {
    console.error(`Error building spatial structure for model ${modelID}:`, error);
    return null;
  }
}

// Helper function to ensure all building storeys are included in the tree
async function ensureAllStoreysIncluded(
  ifcApi: IfcAPI,
  modelID: number,
  tree: SpatialStructureNode
): Promise<void> {
  try {
    // Get all building storeys in the model
    const storeyIDs = await ifcApi.GetLineIDsWithType(modelID, IFCBUILDINGSTOREY);

    // Find all storeys already in the tree
    const existingStoreyIds = new Set<number>();
    const collectStoreyIds = (node: SpatialStructureNode) => {
      if (node.type === "IFCBUILDINGSTOREY" || node.type === "IfcBuildingStorey") {
        existingStoreyIds.add(node.expressID);
      }
      node.children?.forEach(child => collectStoreyIds(child));
    };
    collectStoreyIds(tree);

    // Find missing storeys
    const missingStoreyIds: number[] = [];
    for (let i = 0; i < storeyIDs.size(); i++) {
      const storeyId = storeyIDs.get(i);
      if (!existingStoreyIds.has(storeyId)) {
        missingStoreyIds.push(storeyId);
      }
    }

    if (missingStoreyIds.length > 0) {

      // Find the first building in the tree to attach missing storeys
      const findFirstBuilding = (node: SpatialStructureNode): SpatialStructureNode | null => {
        if (node.type === "IFCBUILDING" || node.type === "IfcBuilding") return node;
        for (const child of node.children || []) {
          const result = findFirstBuilding(child);
          if (result) return result;
        }
        return null;
      };

      const firstBuilding = findFirstBuilding(tree);
      if (firstBuilding) {
        // Add missing storeys to the first building
        const cache = await buildModelRelationshipCache(ifcApi, modelID);
        for (const storeyId of missingStoreyIds) {
          const storeyNode = await buildSpatialTree(ifcApi, modelID, storeyId, undefined, cache);
          if (storeyNode) {
            firstBuilding.children.push(storeyNode);
          }
        }
      } else {
        console.warn("[ensureAllStoreysIncluded] No building found to attach missing storeys");
      }
    }
  } catch (error) {
    console.error("[ensureAllStoreysIncluded] Error ensuring storeys included:", error);
  }
}
