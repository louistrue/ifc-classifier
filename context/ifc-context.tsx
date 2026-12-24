"use client";

import React, {
  createContext,
  useContext,
  useState,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { ElementSet } from "@/lib/element-set";
import {
  expandToOccurrences,
  type ModelOccurrenceLookup,
} from "@/lib/expand-occurrences";
import { mapInGroups } from "@/lib/map-in-groups";
import { parseRulesFromJson, type RuleTarget } from "@/lib/rule-json";
import {
  candidateClassesForRule,
  candidatesForRule,
  matchesRuleConditions,
  materialMetaToParsedProperties,
  materialToParsedProperties,
  needsMaterialPropertySets,
  type RuleCandidate,
  type RuleCandidateSource,
} from "@/lib/rule-matcher";
import type { ModelElement } from "@/services/ifc-parser";
import { isModelClosedError, type IfcParser } from "@/services/ifc-parser-client";
import type { ParsedElementProperties } from "@/services/ifc-properties";
import { PropertyCache } from "@/services/property-cache";
import { parseRulesFromExcel } from "@/services/rule-import-service";
import { exportRulesToExcel } from "@/services/rule-export-service";
import { exportClassificationsToExcel } from "@/services/classification-export-service";
import { parseClassificationsFromExcel } from "@/services/classification-import-service";
import { getBufferedConsole, type ConsoleUpdate } from "@/services/buffered-console-service";
import { withoutModel } from "@/lib/without-model";
import { mergeNewClassifications } from "@/lib/classifications";
import { uniclassStore } from "@/lib/uniclass-store";

// Define interfaces for progress tracking
export interface RuleProgress {
  active: boolean;
  percent: number;
  status: string;
  logs: string[];
  matchCount: number;
}

// Define types for Rules
export interface RuleCondition {
  property: string;
  operator: string;
  value: string | number | boolean; // Keeping this general as previously discussed
}

export interface Rule {
  id: string;
  name: string;
  description: string;
  conditions: RuleCondition[];
  matchType?: "all" | "any"; // how to combine conditions (AND/OR)
  target?: RuleTarget; // undefined = elements and types (default)
  classificationCode: string;
  active: boolean;
}

// Define a basic type for the spatial tree node (can be expanded)
export interface SpatialStructureNode {
  expressID: number;
  type: string; // e.g., "IFCPROJECT", "IFCSITE", "IFCBUILDING", etc.
  children: SpatialStructureNode[];
  // You might add more properties extracted from GetSpatialStructure, like Name
  GlobalId?: any;
  Name?: any;
  [key: string]: any; // Allow other properties
}

// Represents a single loaded IFC model's data in the context
export interface LoadedModelData {
  id: string; // Unique ID for this loaded instance (e.g., generated timestamp or uuid)
  name: string; // Original file name
  url: string; // Blob URL
  modelID: number | null; // Model ID from ifcAPI.OpenModel()
  spatialTree: SpatialStructureNode | null;
  rawBuffer: ArrayBuffer | null; // Raw IFC file buffer
  // Potentially add other per-model states here if needed, like categories, classifications etc.
  // For now, classifications and rules will be global.
}

// Type for selected element, now includes modelID
export interface SelectedElementInfo {
  modelID: number;
  expressID: number;
}

export interface ClassificationItem {
  code: string;
  name: string;
  color: string;
  elements?: SelectedElementInfo[];
}

interface IFCContextType {
  loadedModels: LoadedModelData[]; // Array of loaded models
  selectedElement: SelectedElementInfo | null;
  selectedElements: SelectedElementInfo[];
  highlightedElements: SelectedElementInfo[]; // Assuming highlights can also be model-specific
  elementProperties: any | null; // Properties of the selectedElement
  availableCategories: Record<number, string[]>; // Categories per modelID
  classifications: Record<string, any>; // Global classifications for now
  rules: Rule[]; // Global rules for now
  parser: IfcParser | null;
  occurrenceLookups: ReadonlyMap<number, ModelOccurrenceLookup>;
  highlightedClassificationCode: string | null;
  showAllClassificationColors: boolean; // Added for global classification colors visibility
  previewingRuleId: string | null; // Added to track active rule preview
  userHiddenElements: SelectedElementInfo[]; // New state for user-hidden elements
  availableProperties: string[]; // Collected property names for rule building
  setAvailableProperties: (props: string[]) => void;
  baseCoordinationMatrix: number[] | null; // Base matrix for aligning multiple models
  setBaseCoordinationMatrix: (matrix: number[] | null) => void;
  naturalIfcClassNames: Record<
    string,
    { en: string; de: string; schema?: string }
  > | null; // Added schema to type
  getNaturalIfcClassName: (
    ifcClass: string | null,
    lang?: "en" | "de",
  ) => { name: string; schemaUrl?: string }; // Updated return type

  replaceIFCModel: (
    url: string,
    name: string,
    fileId?: string,
  ) => Promise<number | null>; // Returns modelID or null
  addIFCModel: (
    url: string,
    name: string,
    fileId?: string,
  ) => Promise<number | null>; // Returns modelID or null
  removeIFCModel: (id: string) => void; // id is LoadedModelData.id
  setModelIDForLoadedModel: (loadedModelId: string, ifcModelId: number) => void;
  setSpatialTreeForModel: (
    modelID: number,
    tree: SpatialStructureNode | null,
  ) => void;
  setRawBufferForModel: (id: string, buffer: ArrayBuffer) => void; // Keep this one

  selectElement: (selection: SelectedElementInfo | null) => void;
  selectElements: (selection: SelectedElementInfo[]) => void;
  selectElementsByProperty: (propertyKey: string, propertyValue: any) => Promise<void>;
  toggleElementSelection: (element: SelectedElementInfo, additive: boolean) => void;
  clearSelection: () => void;
  toggleClassificationHighlight: (classificationCode: string) => void;
  setElementProperties: (properties: any | null) => void;
  setAvailableCategoriesForModel: (
    modelID: number,
    categories: string[],
  ) => void;
  setParser: (parser: IfcParser | null) => void;
  getElementPropertiesCached: (
    modelID: number,
    expressID: number,
  ) => Promise<ParsedElementProperties | null>;
  toggleShowAllClassificationColors: () => void; // Added new toggle function

  // Classification and Rule methods (can remain global or be refactored later if needed per model)
  addClassification: (classification: any) => void;
  addClassifications: (classifications: ClassificationItem[]) => void;
  removeClassification: (code: string) => void;
  removeAllClassifications: () => void;
  updateClassification: (code: string, classification: any) => void;
  addRule: (rule: Rule) => void;
  removeRule: (id: string) => void;
  updateRule: (rule: Rule) => void;
  previewRuleHighlight: (ruleId: string) => Promise<void>;
  applyRulesManually: () => Promise<void>;

  exportClassificationsAsJson: () => string;
  importClassificationsFromJson: (json: string) => void;
  exportClassificationsAsExcel: () => ArrayBuffer;
  importClassificationsFromExcel: (file: File) => Promise<void>;
  exportRulesAsJson: () => string;
  exportRulesAsExcel: () => ArrayBuffer;
  importRulesFromJson: (json: string) => void;
  importRulesFromExcel: (file: File) => Promise<void>;
  removeAllRules: () => void;

  assignClassificationToElement: (
    classificationCode: string,
    element: SelectedElementInfo,
  ) => void;
  unassignClassificationFromElement: (
    classificationCode: string,
    element: SelectedElementInfo,
  ) => void;
  unassignElementFromAllClassifications: (element: SelectedElementInfo) => void;

  toggleUserHideElements: (elements: SelectedElementInfo[]) => void;
  unhideLastElement: () => void; // New function
  unhideAllElements: () => void; // New function
  hiddenModelIds: string[];
  toggleModelVisibility: (modelId: string) => void;
  hideElements: (elements: SelectedElementInfo[]) => void;
  showElements: (elements: SelectedElementInfo[]) => void;
  getClassificationsForElement: (
    element: SelectedElementInfo | null,
  ) => ClassificationItem[];
  isolateUnclassified: boolean;
  toggleIsolateUnclassified: () => void;
  mapClassificationsFromModel: (
    psetName: string,
    propertyName: string,
  ) => Promise<void>;

  // Rule application progress (for UX feedback)
  ruleProgress: RuleProgress;


}

const IFCContext = createContext<IFCContextType | undefined>(undefined);

export function IFCContextProvider({ children }: { children: ReactNode }) {
  const [loadedModels, setLoadedModels] = useState<LoadedModelData[]>([]);
  const [selectedElement, setSelectedElement] =
    useState<SelectedElementInfo | null>(null);
  const [selectedElements, setSelectedElements] = useState<SelectedElementInfo[]>([]);
  const [highlightedElements, setHighlightedElements] = useState<
    SelectedElementInfo[]
  >([]);
  const [elementProperties, setElementPropertiesInternal] = useState<
    any | null
  >(null);
  const [availableCategories, setAvailableCategoriesInternal] = useState<
    Record<number, string[]>
  >({});
  const [highlightedClassificationCode, setHighlightedClassificationCode] =
    useState<string | null>(null);
  const [showAllClassificationColors, setShowAllClassificationColors] =
    useState<boolean>(false);
  const [previewingRuleId, setPreviewingRuleId] = useState<string | null>(null); // Added state
  // Counts up when a preview starts or is cleared, so that a pending one is dropped
  const latestPreview = useRef(0);
  const [isolateUnclassified, setIsolateUnclassified] = useState<boolean>(false);
  const [isolationHiddenElements, setIsolationHiddenElements] = useState<
    SelectedElementInfo[]
  >([]);
  const [userHiddenElements, setUserHiddenElements] = useState<
    SelectedElementInfo[]
  >([]); // New state
  const [hiddenModelIds, setHiddenModelIds] = useState<string[]>([]);
  const [availableProperties, setAvailablePropertiesInternal] = useState<
    string[]
  >([]);
  const [naturalIfcClassNames, setNaturalIfcClassNames] = useState<Record<
    string,
    { en: string; de: string; schema?: string }
  > | null>(null); // Added schema to state type
  const [baseCoordinationMatrix, setBaseCoordinationMatrix] = useState<
    number[] | null
  >(null);

  // Rule application progress state (for UI feedback)
  const [ruleProgress, setRuleProgress] = useState<RuleProgress>({
    active: false,
    percent: 0,
    status: "",
    logs: [],
    matchCount: 0,
  });

  // Buffered console for performance
  const bufferedConsole = useRef(getBufferedConsole());

  // Subscribe to buffered console updates
  useEffect(() => {
    const unsubscribe = bufferedConsole.current.subscribe((update: ConsoleUpdate) => {
      // Only show as active if we have a meaningful status (rule processing has started)
      const isActive = update.percent < 100 && Boolean(update.status && update.status.trim() !== "");

      setRuleProgress({
        active: isActive,
        percent: update.percent,
        status: update.status,
        logs: update.logs,
        matchCount: update.matchCount || 0,
      });
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // clear() does not tell the subscribers, so the display is ended here as well
  const stopRuleProgress = useCallback(() => {
    bufferedConsole.current.clear();
    setRuleProgress((prev) => (prev.active ? { ...prev, active: false, status: "" } : prev));
  }, []);

  // Initialize classifications with a default entry
  const [classifications, setClassifications] = useState<Record<string, any>>({
    // DEFAULT_CLASS: {
    //   id: "DEFAULT_CLASS", // Using code as id for consistency, or generate uuid
    //   code: "DEFAULT_CLASS",
    //   name: "Default Classification",
    //   description: "This is a default classification provided by the system.",
    //   color: "#4caf50", // A pleasant green color
    //   elements: [], // Initially no elements assigned
    // },
  });
  const classificationsRef = useRef(classifications);
  useEffect(() => {
    classificationsRef.current = classifications;
  }, [classifications]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [parser, setParser] = useState<IfcParser | null>(null);
  const [occurrenceLookups, setOccurrenceLookups] = useState<
    ReadonlyMap<number, ModelOccurrenceLookup>
  >(() => new Map());
  const occurrenceLookupsRef = useRef<Map<number, ModelOccurrenceLookup>>(new Map());
  const elementPropsCache = useRef<Map<number, Map<number, ParsedElementProperties>>>(new Map());
  // Rules and mappings run in slices, so a model can be removed before their
  // result is stored. Web-ifc does not reuse model IDs.
  const removedModelIDs = useRef(new Set<number>());
  const ofLoadedModels = useCallback(
    (elements: SelectedElementInfo[]) =>
      elements.filter((el) => !removedModelIDs.current.has(el.modelID)),
    [],
  );

  // Fetch natural IFC class names
  useEffect(() => {
    const fetchNaturalNames = async () => {
      try {
        // Use external version of IFC class data with buildingSMART URLs
        const response = await fetch("/data/natural_ifcclass.json");
        if (!response.ok) {
          throw new Error(
            `Failed to fetch natural_ifcclass.json: ${response.statusText}`,
          );
        }
        const data = await response.json();
        setNaturalIfcClassNames(data);
        console.log("IFCContext: Natural IFC class names loaded with external schema URLs.", data);
      } catch (error) {
        console.error(
          "IFCContext: Error loading natural IFC class names:",
          error,
        );
        setNaturalIfcClassNames({}); // Set to empty object on error to prevent repeated attempts
      }
    };
    fetchNaturalNames();
  }, []); // Fetch only once on mount

  // Helper function to get natural IFC class name and schema URL
  const getNaturalIfcClassName = useCallback(
    (
      ifcClass: string | null,
      lang: "en" | "de" = "en",
    ): { name: string; schemaUrl?: string } => {
      if (!ifcClass) return { name: "Unknown Type", schemaUrl: undefined };

      if (naturalIfcClassNames) {
        // Attempt direct lookup first
        if (naturalIfcClassNames[ifcClass]) {
          return {
            name: naturalIfcClassNames[ifcClass][lang] || ifcClass,
            schemaUrl: naturalIfcClassNames[ifcClass].schema,
          };
        }
        // Fallback for case-insensitive lookup
        const lowerIfcClass = ifcClass.toLowerCase();
        for (const key in naturalIfcClassNames) {
          if (Object.prototype.hasOwnProperty.call(naturalIfcClassNames, key)) {
            if (key.toLowerCase() === lowerIfcClass) {
              return {
                name: naturalIfcClassNames[key][lang] || ifcClass,
                schemaUrl: naturalIfcClassNames[key].schema,
              };
            }
          }
        }
      }

      // Fallback to stripping "Ifc" prefix if no natural name found
      if (ifcClass.toLowerCase().startsWith("ifc")) {
        return { name: ifcClass.substring(3), schemaUrl: undefined };
      }
      // Default to original name if no mapping or prefix stripping applies
      return { name: ifcClass, schemaUrl: undefined };
    },
    [naturalIfcClassNames],
  );

  // Effect to collect and set available properties from all loaded models
  useEffect(() => {
    if (!parser) return;
    let cancelled = false;
    const fetchAllProperties = async () => {
      const allProps = new Set<string>();
      // Add common/direct properties (instance or type)
      allProps.add("Ifc Class"); // Renamed from ifcType, refers to entity type like IFCWALL
      allProps.add("Type Name");
      allProps.add("Name");
      allProps.add("GlobalId");
      allProps.add("Description");
      allProps.add("ObjectType");
      allProps.add("Tag");
      allProps.add("PredefinedType"); // Common for many IfcElementType entities
      allProps.add("Category"); // IfcMaterial category attribute

      for (const model of loadedModels) {
        if (model.modelID === null) continue;
        try {
          (await parser.propertyNames(model.modelID)).forEach((name) => allProps.add(name));
        } catch (error) {
          if (!isModelClosedError(error)) {
            console.error(`Error fetching properties for model ${model.modelID}:`, error);
          }
        }
      }
      if (cancelled) return;
      const sortedProps = Array.from(allProps).sort();
      setAvailablePropertiesInternal(sortedProps);
      if (sortedProps.length > 0) {
        console.log(
          "IFCContext: Updated available properties for rule creation:",
          sortedProps,
        );
      }
    };

    fetchAllProperties();
    return () => {
      cancelled = true;
    };
  }, [loadedModels, parser]);

  // Keep per-model type/material -> occurrence lookups loaded for 3D view, counts and rules
  useEffect(() => {
    if (!parser) return;
    let cancelled = false;
    const activeIds = new Set(
      loadedModels
        .map((m) => m.modelID)
        .filter((id): id is number => id !== null),
    );

    let pruned = false;
    for (const id of Array.from(occurrenceLookupsRef.current.keys())) {
      if (!activeIds.has(id)) {
        occurrenceLookupsRef.current.delete(id);
        pruned = true;
      }
    }
    if (pruned) {
      setOccurrenceLookups(new Map(occurrenceLookupsRef.current));
    }

    const loadMissing = async () => {
      for (const modelID of activeIds) {
        if (occurrenceLookupsRef.current.has(modelID)) continue;
        try {
          const lookup = await parser.occurrenceLookup(modelID);
          if (cancelled || removedModelIDs.current.has(modelID)) continue;
          occurrenceLookupsRef.current.set(modelID, lookup);
          setOccurrenceLookups(new Map(occurrenceLookupsRef.current));
        } catch (error) {
          if (!isModelClosedError(error)) {
            console.error(`Error loading occurrence lookup for model ${modelID}:`, error);
          }
        }
      }
    };
    loadMissing();
    return () => {
      cancelled = true;
    };
  }, [loadedModels, parser]);

  // Helper to get all elements from a spatial tree structure
  const getAllElementsFromSpatialTreeNodesRecursive = useCallback(
    (nodes: SpatialStructureNode[]): SpatialStructureNode[] => {
      let elements: SpatialStructureNode[] = [];
      for (const node of nodes) {
        elements.push(node);
        if (node.children && node.children.length > 0) {
          elements = elements.concat(
            getAllElementsFromSpatialTreeNodesRecursive(node.children),
          );
        }
      }
      return elements;
    },
    [],
  );

  const matchCandidateForRule = useCallback(
    (
      candidate: RuleCandidate,
      rule: Rule,
      modelID: number,
      activeParser: IfcParser,
    ): Promise<boolean> => {
      const loadProps = async (): Promise<ParsedElementProperties | null> => {
        if (rule.target === "materials") {
          if (candidate.material && !needsMaterialPropertySets(rule.conditions)) {
            return materialMetaToParsedProperties(modelID, candidate.material);
          }
          return materialToParsedProperties(
            await activeParser.materialProperties(modelID, candidate.expressID),
          );
        }
        return PropertyCache.getProperties(activeParser, modelID, candidate.expressID);
      };
      return matchesRuleConditions(
        candidate,
        rule.conditions,
        rule.matchType ?? "all",
        loadProps,
        rule.target,
      );
    },
    [],
  );

  const createModelCandidateSource = useCallback(
    (
      activeParser: IfcParser,
      modelID: number,
      preloadedByClass?: Map<string, ModelElement[]>,
    ): RuleCandidateSource => {
      let objectsPromise: Promise<ModelElement[]> | null = null;
      return {
        elementsOfClasses: async (classes) => {
          if (preloadedByClass) {
            const out: ModelElement[] = [];
            const seen = new Set<number>();
            for (const cls of classes) {
              const list = preloadedByClass.get(cls);
              if (!list) continue;
              for (const el of list) {
                if (!seen.has(el.expressID)) {
                  seen.add(el.expressID);
                  out.push(el);
                }
              }
            }
            return out;
          }
          return activeParser.elementsOfClasses(modelID, classes);
        },
        objects: () => {
          objectsPromise ??= activeParser.objects(modelID);
          return objectsPromise;
        },
        materials: () => activeParser.materials(modelID),
        occurrenceLookup: () => activeParser.occurrenceLookup(modelID),
      };
    },
    [],
  );

  // Helper function to yield control back to the main thread
  const yieldToMainThread = () => {
    return new Promise(resolve => setTimeout(resolve, 0));
  };

  const latestRuleRun = useRef(0);

  const applyAllActiveRules = useCallback(async () => {
    // A later run replaces this one, also when this one takes longer
    const run = ++latestRuleRun.current;
    if (!parser) {
      console.log(
        "IFC API not available, skipping rule application that might need it.",
      );
      // Only clear elements if there are no models. Definitions should persist.
      if (loadedModels.length === 0) {
        setClassifications((prevClassifications) => {
          const newCleared = { ...prevClassifications };
          let actuallyClearedSomething = false;
          for (const code in newCleared) {
            if (
              newCleared[code] &&
              newCleared[code].elements &&
              newCleared[code].elements.length > 0
            ) {
              newCleared[code] = { ...newCleared[code], elements: [] };
              actuallyClearedSomething = true;
            }
          }
          if (actuallyClearedSomething) {
            console.log(
              "IFCContext: IFC API not available & no models: Ensured all classification elements are empty.",
            );
          }
          return newCleared;
        });
      }
      return;
    }

    console.log("IFCContext: Applying all active rules...");
    // Clear and reset buffered console for new rule processing
    bufferedConsole.current.clear();
    bufferedConsole.current.updateProgress("Initializing...", 0, 0);
    bufferedConsole.current.forceFlush(); // Force immediate display

    // Yield to allow UI to update with initial progress
    await yieldToMainThread();

    // If no models are fully ready (have modelID and spatialTree),
    // just ensure all classification elements are empty and then return.
    if (
      loadedModels.filter((m) => m.modelID != null && m.spatialTree != null)
        .length === 0
    ) {
      setClassifications((prevClassifications) => {
        const newCleared = { ...prevClassifications };
        let actuallyClearedSomething = false;
        for (const code in newCleared) {
          if (
            newCleared[code] &&
            newCleared[code].elements &&
            newCleared[code].elements.length > 0
          ) {
            newCleared[code] = { ...newCleared[code], elements: [] };
            actuallyClearedSomething = true;
          }
        }
        if (actuallyClearedSomething) {
          console.log(
            "IFCContext: No models ready, ensured rule-based elements from classifications are empty.",
          );
        }
        // else {
        //      console.log("IFCContext: No models ready, classifications elements were already empty or no classifications.");
        // }
        return newCleared;
      });
      if (run === latestRuleRun.current) stopRuleProgress();
      return;
    }

    // Every update redraws the app, so a long rule reports only a few times a second.
    // A run that was replaced reports nothing.
    const showProgress = (status: string, percent: number) => {
      if (run === latestRuleRun.current) bufferedConsole.current.updateProgress(status, percent);
    };
    let lastReport = 0;

    // Proceed with rule application if models are ready
    const currentClassificationsForProcessing = classificationsRef.current;
    const currentClassificationCodes = Object.keys(
      currentClassificationsForProcessing,
    );
    const newElementsPerClassification: Record<string, SelectedElementInfo[]> =
      {};

    for (const classCode of currentClassificationCodes) {
      newElementsPerClassification[classCode] = [];
    }

    const activeRules = rules.filter(
      (rule) =>
        rule.active &&
        currentClassificationsForProcessing[rule.classificationCode],
    );

    // Minimal logging for performance
    console.log(`IFCContext: Applying ${activeRules.length} rules to ${loadedModels.length} models`);
    showProgress(
      `${activeRules.length} rules, ${loadedModels.length} models`,
      5
    );
    bufferedConsole.current.forceFlush(); // Ensure immediate visibility

    let processedModels = 0;
    const totalModels = loadedModels.filter((m) => m.modelID != null).length || 1;
    const classified: Record<string, ElementSet> = {};

    for (const model of loadedModels) {
      if (model.modelID == null) continue;
      const modelID = model.modelID;

      const modelProgress = Math.round((processedModels / totalModels) * 90);
      showProgress(
        `Model ${processedModels + 1}/${totalModels}`,
        modelProgress,
      );

      await yieldToMainThread();

      // Preload class-filtered non-material candidates in one worker request per model
      const classes = new Set<string>();
      for (const rule of activeRules) {
        if (rule.target === "materials") continue;
        const candidateClasses = candidateClassesForRule(rule);
        if (candidateClasses !== null) {
          for (const cls of candidateClasses) classes.add(cls);
        }
      }
      const elementsByType = new Map<string, ModelElement[]>();
      try {
        if (classes.size > 0) {
          for (const element of await parser.elementsOfClasses(modelID, Array.from(classes))) {
            const type = element.type.toUpperCase();
            const list = elementsByType.get(type);
            if (list) list.push(element);
            else elementsByType.set(type, [element]);
          }
        }
      } catch (error) {
        if (!isModelClosedError(error)) {
          console.warn(`IFCContext: Cannot apply rules to model ${modelID}:`, error);
        }
        processedModels += 1;
        continue;
      }
      if (run !== latestRuleRun.current) return;

      const source = createModelCandidateSource(parser, modelID, elementsByType);
      const baseProgress = (processedModels / totalModels) * 90;
      const modelProgressRange = (1 / totalModels) * 90;
      const rulePhaseStart = baseProgress + modelProgressRange * 0.5;
      const rulePhaseRange = modelProgressRange * 0.5;

      showProgress(
        `Applying rules...`,
        Math.round(rulePhaseStart),
      );

      for (let ruleIndex = 0; ruleIndex < activeRules.length; ruleIndex++) {
        const rule = activeRules[ruleIndex];
        const code = rule.classificationCode;
        newElementsPerClassification[code] ??= [];
        classified[code] ??= new ElementSet();

        let candidates: RuleCandidate[];
        try {
          candidates = await candidatesForRule(rule, source);
        } catch (error) {
          if (!isModelClosedError(error)) {
            console.warn(`IFCContext: Cannot load candidates for rule ${rule.name}:`, error);
          }
          break;
        }
        if (run !== latestRuleRun.current) return;
        if (candidates.length === 0) continue;

        await yieldToMainThread();
        const ruleBase = rulePhaseStart + (rulePhaseRange * ruleIndex) / Math.max(1, activeRules.length);
        const ruleSpan = rulePhaseRange / Math.max(1, activeRules.length);
        const results = await mapInGroups(
          candidates,
          (candidate) => matchCandidateForRule(candidate, rule, modelID, parser).catch(() => false),
          (done) => {
            if (performance.now() - lastReport < 250) return;
            lastReport = performance.now();
            showProgress(
              `Processing ${rule.name || code} (${done}/${candidates.length})...`,
              Math.round(ruleBase + ruleSpan * (done / Math.max(1, candidates.length))),
            );
          },
        );
        if (run !== latestRuleRun.current) return;

        candidates.forEach(({ expressID }, index) => {
          const element: SelectedElementInfo = { modelID, expressID };
          if (results[index] && classified[code].add(element)) {
            newElementsPerClassification[code].push(element);
          }
        });
      }

      processedModels += 1;
      const percent = Math.round((processedModels / totalModels) * 90);
      showProgress(
        `Model ${processedModels}/${totalModels} complete`,
        percent,
      );

      await yieldToMainThread();
    }

    if (run !== latestRuleRun.current) return;

    // Final progress update
    showProgress("Finalizing...", 95);

    await yieldToMainThread();
    if (run !== latestRuleRun.current) return;

    // Update classifications state with new elements, only if changed
    setClassifications((prevClassifications) => {
      const updatedClassifications = { ...prevClassifications };
      let changed = false;
      let totalMatches = 0;

      for (const code of Object.keys(updatedClassifications)) {
        const newElements = ofLoadedModels(newElementsPerClassification[code] || []);
        totalMatches += newElements.length;

        if (
          JSON.stringify(updatedClassifications[code].elements || []) !==
          JSON.stringify(newElements)
        ) {
          updatedClassifications[code] = {
            ...updatedClassifications[code],
            elements: newElements,
          };
          changed = true;
        }
      }

      if (changed) {
        console.log(
          "IFCContext: Finished applying all active rules. Classifications updated.",
        );
        // Show final summary only
        bufferedConsole.current.clear();
        bufferedConsole.current.addLog(`✓ Complete: ${totalMatches} matches found`);
        bufferedConsole.current.updateProgress(
          `${totalMatches} matches`,
          100,
          totalMatches
        );
        bufferedConsole.current.forceFlush();
      } else {
        console.log(
          "IFCContext: Finished applying all active rules. No changes to classifications elements.",
        );
        // Show final summary only
        bufferedConsole.current.clear();
        bufferedConsole.current.addLog("✓ Complete: No matches found");
        bufferedConsole.current.updateProgress(
          "No matches",
          100,
          0
        );
        bufferedConsole.current.forceFlush();
      }
      return updatedClassifications;
    });
  }, [
    parser,
    loadedModels,
    rules,
    createModelCandidateSource,
    matchCandidateForRule,
    ofLoadedModels,
    stopRuleProgress,
  ]);

  const rulesKey = useMemo(
    () =>
      JSON.stringify(
        rules.map((r) => ({
          id: r.id,
          active: r.active,
          matchType: r.matchType,
          target: r.target,
          conditions: r.conditions,
          classificationCode: r.classificationCode,
        })),
      ),
    [rules],
  );
  const modelsReadyKey = useMemo(
    () =>
      loadedModels.filter((m) => m.modelID !== null && m.spatialTree !== null)
        .length,
    [loadedModels],
  );

  // Only trigger rule application when rules or models change, not when classifications change
  useEffect(() => {
    // Only apply rules automatically if there are active rules
    const hasActiveRules = rules.some(rule => rule.active);
    if (hasActiveRules) {
      console.log(
        "Main effect for applyAllActiveRules triggered by changes in models or rules.",
      );
      applyAllActiveRules();
    } else {
      console.log(
        "No active rules found, skipping automatic rule application.",
      );
      // A run that is still going must not store the results of a disabled rule
      latestRuleRun.current++;
      // Clear any existing rule progress if no active rules
      stopRuleProgress();
    }
  }, [modelsReadyKey, rulesKey, applyAllActiveRules, rules, stopRuleProgress]);

  const previewRuleHighlight = useCallback(
    async (ruleId: string) => {
      if (!parser) return;
      const preview = ++latestPreview.current;

      if (previewingRuleId === ruleId) {
        // Clicking active preview again: toggle off
        setPreviewingRuleId(null);
        setHighlightedClassificationCode(null);
        setHighlightedElements([]);
        console.log("Cleared preview for rule: " + ruleId);
        return;
      }

      // Activating a new preview or switching
      const rule = rules.find((r) => r.id === ruleId);
      if (!rule) {
        console.warn("Rule not found for preview:", ruleId);
        setPreviewingRuleId(null); // Clear if rule not found
        setHighlightedClassificationCode(null);
        setHighlightedElements([]);
        return;
      }
      // Rules are only applied once a model is ready, so the preview waits for that too
      if (!loadedModels.some((m) => m.modelID != null && m.spatialTree != null)) return;
      const matchingElements: SelectedElementInfo[] = [];
      const lookups = new Map<number, ModelOccurrenceLookup>();
      for (const model of loadedModels) {
        if (model.modelID == null) continue;
        const modelID = model.modelID;
        const source = createModelCandidateSource(parser, modelID);
        let candidates: RuleCandidate[];
        try {
          candidates = await candidatesForRule(rule, source);
          lookups.set(
            modelID,
            occurrenceLookupsRef.current.get(modelID) ?? (await source.occurrenceLookup()),
          );
        } catch (error) {
          if (!isModelClosedError(error)) {
            console.error(`Error previewing rule ${rule.name} on model ${modelID}:`, error);
          }
          continue;
        }
        if (preview !== latestPreview.current) return;
        const matches = await mapInGroups(candidates, (candidate) =>
          matchCandidateForRule(candidate, rule, modelID, parser).catch((error) => {
            if (!isModelClosedError(error)) {
              console.error(`Error previewing element ${candidate.expressID} for rule ${rule.name}:`, error);
            }
            return false;
          }),
        );
        if (preview !== latestPreview.current) return;
        candidates.forEach(({ expressID }, index) => {
          if (matches[index]) matchingElements.push({ modelID, expressID });
        });
      }
      if (preview !== latestPreview.current) return;
      const expanded = expandToOccurrences(ofLoadedModels(matchingElements), lookups);
      setPreviewingRuleId(ruleId);
      setHighlightedClassificationCode(rule.classificationCode);
      setHighlightedElements(expanded);
      setShowAllClassificationColors(false);
      console.log(
        'Previewing rule "' +
        rule.name +
        '". Found ' +
        matchingElements.length +
        " matches (" +
        expanded.length +
        " occurrences).",
      );
    },
    [
      parser,
      loadedModels,
      rules,
      createModelCandidateSource,
      matchCandidateForRule,
      ofLoadedModels,
      previewingRuleId,
      setHighlightedClassificationCode,
      setHighlightedElements,
      setShowAllClassificationColors,
    ],
  );

  const generateFileId = useCallback(
    () => `model-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    [],
  );
  const commonLoadLogic = useCallback(
    (url: string, name: string, fileIdToUse?: string): LoadedModelData => {
      const id = fileIdToUse || generateFileId();
      setSelectedElement(null);
      setElementPropertiesInternal(null);
      setHighlightedElements([]);
      return {
        id,
        name,
        url,
        modelID: null,
        spatialTree: null,
        rawBuffer: null,
      };
    },
    [
      generateFileId,
      setSelectedElement,
      setElementPropertiesInternal,
      setHighlightedElements,
    ],
  );

  const addIFCModel = useCallback(
    async (
      url: string,
      name: string,
      fileId?: string,
    ): Promise<number | null> => {
      setLoadedModels((prev) => [...prev, commonLoadLogic(url, name, fileId)]);
      return null;
    },
    [commonLoadLogic],
  );

  const replaceIFCModel = useCallback(
    async (
      url: string,
      name: string,
      fileId?: string,
    ): Promise<number | null> => {
      // Clear all element caches when replacing models
      latestPreview.current++;
      setPreviewingRuleId(null);
      PropertyCache.clearCache();
      elementPropsCache.current.clear();
      occurrenceLookupsRef.current.clear();
      setOccurrenceLookups(new Map());
      setLoadedModels([commonLoadLogic(url, name, fileId)]);
      return null;
    },
    [commonLoadLogic],
  );

  const removeIFCModel = useCallback(
    (id: string) => {
      // Drop any pending rule preview so stale matches cannot land after removal
      latestPreview.current++;
      // Elements, types and materials of the removed model must not stay selected,
      // classified or hidden: they would still be counted, exported and assignable.
      const removedModelID = loadedModels.find((m) => m.id === id)?.modelID;
      if (removedModelID != null) {
        removedModelIDs.current.add(removedModelID);
        setSelectedElements(ofLoadedModels);
        setHighlightedElements(ofLoadedModels);
        setUserHiddenElements(ofLoadedModels);
        setIsolationHiddenElements(ofLoadedModels);
        setClassifications((prev) => withoutModel(prev, removedModelID));
        elementPropsCache.current.delete(removedModelID);
        if (occurrenceLookupsRef.current.delete(removedModelID)) {
          setOccurrenceLookups(new Map(occurrenceLookupsRef.current));
        }
      }
      setLoadedModels((prev) => {
        const filtered = prev.filter((m) => {
          if (m.id === id && m.modelID !== null && parser) {
            parser.close(m.modelID);
            PropertyCache.clearCache(m.modelID);
            setAvailableCategoriesInternal((prevCats) => {
              const newCats = { ...prevCats };
              if (m.modelID !== null) delete newCats[m.modelID];
              return newCats;
            });
          }
          return m.id !== id;
        });
        if (filtered.length === 0) {
          setBaseCoordinationMatrix(null);
        }
        return filtered;
      });
      if (
        selectedElement &&
        loadedModels.find((m) => m.id === id)?.modelID ===
        selectedElement.modelID
      ) {
        setSelectedElement(null);
        setElementPropertiesInternal(null);
      }
    },
    [
      parser,
      selectedElement,
      loadedModels,
      setLoadedModels,
      setAvailableCategoriesInternal,
      setSelectedElement,
      setSelectedElements,
      setElementPropertiesInternal,
      ofLoadedModels,
    ],
  );

  const setModelIDForLoadedModel = useCallback(
    (loadedModelId: string, ifcModelId: number) => {
      setLoadedModels((prev) =>
        prev.map((m) =>
          m.id === loadedModelId ? { ...m, modelID: ifcModelId } : m,
        ),
      );
    },
    [setLoadedModels],
  );

  const setSpatialTreeForModel = useCallback(
    (modelID: number, tree: SpatialStructureNode | null) => {
      setLoadedModels((prevModels) =>
        prevModels.map((m) =>
          m.modelID === modelID ? { ...m, spatialTree: tree } : m,
        ),
      );
    },
    [setLoadedModels],
  );

  const setRawBufferForModel = useCallback(
    (id: string, buffer: ArrayBuffer) => {
      setLoadedModels((prevModels) =>
        prevModels.map((m) => (m.id === id ? { ...m, rawBuffer: buffer } : m)),
      );
    },
    [],
  );

  const selectElement = useCallback(
    (selection: SelectedElementInfo | null) => {
      if (selection) {
        setSelectedElements([selection]);
      } else {
        setSelectedElements([]);
      }
      setSelectedElement(selection);
      setHighlightedElements([]);
      setHighlightedClassificationCode(null);
      setShowAllClassificationColors(false);
      latestPreview.current++;
      setPreviewingRuleId(null); // Clear active rule preview
      if (!selection) {
        setElementPropertiesInternal(null);
      } else {
        setElementPropertiesInternal(null); // Clear old props before new ones are fetched
      }
    },
    [
      setSelectedElement,
      setHighlightedElements,
      setHighlightedClassificationCode,
      setShowAllClassificationColors,
      setElementPropertiesInternal,
      setPreviewingRuleId,
      setSelectedElements,
    ],
  );

  const selectElements = useCallback(
    (selection: SelectedElementInfo[]) => {
      setSelectedElements(selection);
      setSelectedElement(selection.length ? selection[selection.length - 1] : null);
      setHighlightedElements([]);
      setHighlightedClassificationCode(null);
      setShowAllClassificationColors(false);
      latestPreview.current++;
      setPreviewingRuleId(null);
      setElementPropertiesInternal(null);
    },
    [
      setSelectedElements,
      setSelectedElement,
      setHighlightedElements,
      setHighlightedClassificationCode,
      setShowAllClassificationColors,
      setPreviewingRuleId,
      setElementPropertiesInternal,
    ],
  );

  const selectElementsByProperty = useCallback(
    async (propertyKey: string, propertyValue: any) => {
      if (!parser) {
        console.warn("IFC API not available for property selection");
        return;
      }

      const matchingElements: SelectedElementInfo[] = [];

      for (const model of loadedModels) {
        if (model.modelID === null || !model.spatialTree) continue;

        // Get all elements from the spatial tree
        const getAllElementsRecursive = (node: SpatialStructureNode): SpatialStructureNode[] => {
          let elements: SpatialStructureNode[] = [node];
          if (node.children && node.children.length > 0) {
            for (const child of node.children) {
              elements = elements.concat(getAllElementsRecursive(child));
            }
          }
          return elements;
        };

        const allElements = getAllElementsRecursive(model.spatialTree);
        const modelID = model.modelID;

        const matches = await mapInGroups(allElements, async (element) => {
          try {
            let elementValue: any;

            if (propertyKey === "Ifc Class" || propertyKey === "ifcType") {
              elementValue = element.type;
            } else {
              // Get element properties
              const itemProps = await PropertyCache.getProperties(
                parser,
                modelID,
                element.expressID
              );

              if (propertyKey.includes(".")) {
                // Handle PSet properties
                const [psetName, propName] = propertyKey.split(".");
                const propertySets = itemProps.propertySets || {};

                let candidate: any = propertySets[psetName]?.[propName];

                // Try type-derived PSets if not found
                if (candidate === undefined) {
                  for (const [groupName, groupProps] of Object.entries(propertySets)) {
                    if (groupName === psetName || groupName.startsWith(psetName + " (from Type:")) {
                      const val = (groupProps as any)?.[propName];
                      if (val !== undefined) {
                        candidate = val;
                        break;
                      }
                    }
                  }
                }

                elementValue = candidate;
              } else {
                // Handle direct attributes
                const attributes = itemProps.attributes || itemProps.propertySets?.["Element Attributes"];
                if (attributes && attributes[propertyKey] !== undefined) {
                  elementValue = attributes[propertyKey];
                } else if (element[propertyKey]) {
                  elementValue = element[propertyKey];
                }
              }
            }

            // Extract clean value for comparison
            if (typeof elementValue === 'object' && elementValue !== null && 'value' in elementValue) {
              elementValue = elementValue.value;
            }

            // Compare values (case-insensitive for strings)
            const normalizeValue = (val: any) => {
              if (typeof val === 'string') return val.toLowerCase();
              return val;
            };

            return normalizeValue(elementValue) === normalizeValue(propertyValue);
          } catch (error) {
            console.debug(`Error checking element ${element.expressID}:`, error);
            return false;
          }
        });
        allElements.forEach(({ expressID }, index) => {
          if (matches[index]) matchingElements.push({ modelID, expressID });
        });
      }

      console.log(`Found ${matchingElements.length} elements matching ${propertyKey} = ${propertyValue}`);
      selectElements(matchingElements);
    },
    [parser, loadedModels, selectElements]
  );

  const clearSelection = useCallback(() => {
    setSelectedElements([]);
    setSelectedElement(null);
    setHighlightedElements([]);
    setHighlightedClassificationCode(null);
    setShowAllClassificationColors(false);
    latestPreview.current++;
    setPreviewingRuleId(null);
    setElementPropertiesInternal(null);
  }, [
    setSelectedElements,
    setSelectedElement,
    setHighlightedElements,
    setHighlightedClassificationCode,
    setShowAllClassificationColors,
    setPreviewingRuleId,
    setElementPropertiesInternal,
  ]);

  const toggleElementSelection = useCallback(
    (element: SelectedElementInfo, additive: boolean) => {
      setSelectedElements((prev) => {
        let newSelection = prev;
        const exists = prev.some(
          (el) => el.modelID === element.modelID && el.expressID === element.expressID,
        );
        if (additive) {
          if (exists) {
            newSelection = prev.filter(
              (el) => !(el.modelID === element.modelID && el.expressID === element.expressID),
            );
          } else {
            newSelection = [...prev, element];
          }
        } else {
          if (exists && prev.length === 1) {
            newSelection = [];
          } else {
            newSelection = [element];
          }
        }
        setSelectedElement(newSelection.length ? newSelection[newSelection.length - 1] : null);
        setHighlightedElements([]);
        setHighlightedClassificationCode(null);
        setShowAllClassificationColors(false);
        latestPreview.current++;
        setPreviewingRuleId(null);
        setElementPropertiesInternal(null);
        return newSelection;
      });
    },
    [
      setSelectedElements,
      setSelectedElement,
      setHighlightedElements,
      setHighlightedClassificationCode,
      setShowAllClassificationColors,
      setPreviewingRuleId,
      setElementPropertiesInternal,
    ],
  );

  const toggleClassificationHighlight = useCallback(
    (classificationCode: string) => {
      if (
        highlightedClassificationCode === classificationCode &&
        !previewingRuleId
      ) {
        // Only toggle off if not a rule preview
        setHighlightedClassificationCode(null);
        setHighlightedElements([]);
        // setPreviewingRuleId(null); // Rule preview is already off or handled by its own toggle
      } else {
        const classification = classifications[classificationCode];
        if (classification && classification.elements) {
          setHighlightedClassificationCode(classificationCode);
          setHighlightedElements(
            expandToOccurrences(classification.elements, occurrenceLookupsRef.current),
          );
          setShowAllClassificationColors(false);
          latestPreview.current++;
          setPreviewingRuleId(null); // Clear rule preview if activating classification highlight
        } else {
          setHighlightedClassificationCode(null);
          setHighlightedElements([]);
          console.warn(
            "Classification " +
            classificationCode +
            " or its elements not found for highlight.",
          );
        }
      }
    },
    [
      classifications,
      highlightedClassificationCode,
      setHighlightedClassificationCode,
      setHighlightedElements,
      setShowAllClassificationColors,
      previewingRuleId,
      setPreviewingRuleId,
    ],
  );

  const setElementProperties = useCallback(
    (properties: any | null) => {
      setElementPropertiesInternal(properties);
    },
    [setElementPropertiesInternal],
  );

  const setAvailableProperties = useCallback(
    (props: string[]) => {
      setAvailablePropertiesInternal(props);
    },
    [setAvailablePropertiesInternal],
  );

  const setBaseCoordinationMatrixFn = useCallback(
    (matrix: number[] | null) => {
      setBaseCoordinationMatrix(matrix);
    },
    [setBaseCoordinationMatrix],
  );

  const setAvailableCategoriesForModel = useCallback(
    (modelID: number, cats: string[]) => {
      setAvailableCategoriesInternal((prev) => ({ ...prev, [modelID]: cats }));
    },
    [setAvailableCategoriesInternal],
  );

  const getElementPropertiesCached = useCallback(
    async (modelID: number, expressID: number) => {
      if (!parser) return null;
      let modelMap = elementPropsCache.current.get(modelID);
      if (modelMap && modelMap.has(expressID)) {
        return modelMap.get(expressID)!;
      }
      try {
        let lookup = occurrenceLookupsRef.current.get(modelID);
        if (!lookup) {
          try {
            lookup = await parser.occurrenceLookup(modelID);
            if (!removedModelIDs.current.has(modelID)) {
              occurrenceLookupsRef.current.set(modelID, lookup);
              setOccurrenceLookups(new Map(occurrenceLookupsRef.current));
            }
          } catch (e) {
            if (isModelClosedError(e)) return null;
          }
        }
        const props = lookup?.materials.has(expressID)
          ? materialToParsedProperties(await parser.materialProperties(modelID, expressID))
          : await PropertyCache.getProperties(parser, modelID, expressID);
        if (removedModelIDs.current.has(modelID)) return null;
        if (!modelMap) {
          modelMap = new Map();
          elementPropsCache.current.set(modelID, modelMap);
        }
        modelMap.set(expressID, props);
        return props;
      } catch (e) {
        if (!isModelClosedError(e)) console.warn('Failed to fetch element properties', e);
        return null;
      }
    },
    [parser],
  );

  const showElements = useCallback((elements: SelectedElementInfo[]) => {
    const shown = new ElementSet(elements);
    setUserHiddenElements((prev) => prev.filter((el) => !shown.has(el)));
  }, []);

  const toggleShowAllClassificationColors = useCallback(() => {
    setShowAllClassificationColors((prev) => {
      const newShowAllState = !prev;
      if (newShowAllState) {
        setHighlightedClassificationCode(null);
        setHighlightedElements([]);
        latestPreview.current++;
        setPreviewingRuleId(null); // Clear rule preview if showing all colors
        if (isolateUnclassified) {
          setIsolateUnclassified(false);
          if (isolationHiddenElements.length > 0) {
            showElements(isolationHiddenElements);
            setIsolationHiddenElements([]);
          }
        }
      }
      // If turning off showAll, we don't automatically re-enable a specific preview or highlight.
      return newShowAllState;
    });
  }, [
    setShowAllClassificationColors,
    setHighlightedClassificationCode,
    setHighlightedElements,
    setPreviewingRuleId,
    isolateUnclassified,
    isolationHiddenElements,
    showElements,
    setIsolateUnclassified,
    setIsolationHiddenElements,
  ]);

  const addClassification = useCallback(
    (classificationItem: any) => {
      setClassifications((prev) => ({
        ...prev,
        [classificationItem.code]: classificationItem,
      }));
    },
    [setClassifications],
  );

  const addClassifications = useCallback(
    (items: ClassificationItem[]) => {
      if (items.length === 0) return;
      setClassifications((prev) => mergeNewClassifications(prev, items));
    },
    [setClassifications],
  );

  const removeClassification = useCallback(
    (code: string) => {
      setClassifications((prev) => {
        const updated = { ...prev };
        delete updated[code];
        return updated;
      });
    },
    [setClassifications],
  );

  const removeAllClassifications = useCallback(() => {
    // A table still being downloaded must not fill the list again
    uniclassStore.reset();
    setClassifications({});
  }, [setClassifications]);

  const updateClassification = useCallback(
    (code: string, classificationItem: any) => {
      setClassifications((prev) => ({ ...prev, [code]: classificationItem }));
    },
    [setClassifications],
  );

  const assignClassificationToElement = useCallback(
    (classificationCode: string, element: SelectedElementInfo) => {
      setClassifications((prev) => {
        const current = prev[classificationCode];
        if (!current) return prev;
        const already = current.elements?.some(
          (el: SelectedElementInfo) =>
            el.modelID === element.modelID &&
            el.expressID === element.expressID,
        );
        if (already) return prev;
        const updated = {
          ...prev,
          [classificationCode]: {
            ...current,
            elements: [...(current.elements || []), element],
          },
        };
        return updated;
      });
    },
    [setClassifications],
  );

  const unassignClassificationFromElement = useCallback(
    (classificationCode: string, element: SelectedElementInfo) => {
      setClassifications((prev) => {
        const current = prev[classificationCode];
        if (!current || !current.elements) return prev;
        const newElements = current.elements.filter(
          (el: SelectedElementInfo) =>
            !(
              el.modelID === element.modelID &&
              el.expressID === element.expressID
            ),
        );
        if (newElements.length === current.elements.length) return prev;
        return {
          ...prev,
          [classificationCode]: { ...current, elements: newElements },
        };
      });
    },
    [setClassifications],
  );

  const unassignElementFromAllClassifications = useCallback(
    (element: SelectedElementInfo) => {
      setClassifications((prev) => {
        let changed = false;
        const updated: Record<string, any> = {};
        for (const [code, item] of Object.entries(prev)) {
          if (item.elements) {
            const newEls = item.elements.filter(
              (el: SelectedElementInfo) =>
                !(
                  el.modelID === element.modelID &&
                  el.expressID === element.expressID
                ),
            );
            if (newEls.length !== item.elements.length) {
              changed = true;
              updated[code] = { ...item, elements: newEls };
            } else {
              updated[code] = item;
            }
          } else {
            updated[code] = item;
          }
        }
        return changed ? updated : prev;
      });
    },
    [setClassifications],
  );

  const getClassificationsForElement = useCallback(
    (element: SelectedElementInfo | null): ClassificationItem[] => {
      if (!element) return [];
      const result: ClassificationItem[] = [];
      for (const code in classifications) {
        const item = classifications[code] as ClassificationItem;
        if (
          item.elements?.some(
            (el) =>
              el.modelID === element.modelID &&
              el.expressID === element.expressID,
          )
        ) {
          result.push(item);
        }
      }
      return result;
    },
    [classifications],
  );

  const mapClassificationsFromModel = useCallback(
    async (psetName: string, propertyName: string) => {
      if (!parser) return;

      const classCodes = Object.keys(classifications);
      const newElements: Record<string, SelectedElementInfo[]> = {};
      const added: Record<string, ElementSet> = {};
      classCodes.forEach((c) => {
        newElements[c] = [];
        added[c] = new ElementSet();
      });

      for (const model of loadedModels) {
        if (model.modelID == null || !model.spatialTree) continue;
        const elements = getAllElementsFromSpatialTreeNodesRecursive(
          model.spatialTree ? [model.spatialTree] : []
        );
        const modelID = model.modelID;
        const codes = await mapInGroups(elements, async (el) => {
          const props = await getElementPropertiesCached(modelID, el.expressID);
          if (!props) return null;
          let val: any = undefined;
          if (psetName) {
            if (psetName.includes('*')) {
              const regex = new RegExp(
                '^' +
                psetName
                  .split('*')
                  .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                  .join('.*') +
                '$',
                'i',
              );
              for (const key of Object.keys(props.propertySets || {})) {
                if (regex.test(key)) {
                  const v = props.propertySets?.[key]?.[propertyName];
                  if (v !== undefined && v !== null) {
                    val = v;
                    break;
                  }
                }
              }
            } else {
              val = props.propertySets?.[psetName]?.[propertyName];
            }
          } else {
            val = props.propertySets?.['Element Attributes']?.[propertyName];
            if (val === undefined) val = props.attributes?.[propertyName];
          }
          if (val && typeof val === 'object' && 'value' in val) val = val.value;
          if (val === undefined && (el as any)[propertyName] !== undefined) {
            const direct = (el as any)[propertyName];
            val = direct?.value !== undefined ? direct.value : direct;
          }
          return val === undefined || val === null ? null : String(val).trim();
        });
        elements.forEach(({ expressID }, index) => {
          const code = codes[index];
          if (code === null || !classifications[code]) return;
          const info = { modelID, expressID };
          if (added[code].add(info)) newElements[code].push(info);
        });
      }

      setClassifications((prev) => {
        const updated = { ...prev };
        let changed = false;
        for (const c of classCodes) {
          const elems = ofLoadedModels(newElements[c] || []);
          if (JSON.stringify(prev[c].elements || []) !== JSON.stringify(elems)) {
            updated[c] = { ...prev[c], elements: elems };
            changed = true;
          }
        }
        if (changed) {
          console.log('IFCContext: classifications mapped from model');
        }
        return updated;
      });
    },
    [
      ofLoadedModels,
      parser,
      classifications,
      loadedModels,
      getElementPropertiesCached,
      getAllElementsFromSpatialTreeNodesRecursive,
    ]
  );

  const addRule = useCallback(
    (ruleItem: Rule) => {
      setRules((prev) => [...prev, ruleItem]);
    },
    [setRules],
  );

  const removeRule = useCallback(
    (id: string) => {
      setRules((prev) => prev.filter((r) => r.id !== id));
    },
    [setRules],
  );

  const updateRule = useCallback(
    (updatedRuleItem: Rule) => {
      setRules((prev) =>
        prev.map((r) => (r.id === updatedRuleItem.id ? updatedRuleItem : r)),
      );
    },
    [setRules],
  );

  const exportClassificationsAsJson = useCallback((): string => {
    const arr = Object.values(classifications);
    return JSON.stringify(arr, null, 2);
  }, [classifications]);

  const importClassificationsFromJson = useCallback(
    (json: string) => {
      try {
        const parsed = JSON.parse(json) as ClassificationItem[];
        if (!Array.isArray(parsed)) {
          console.error("Classification JSON is not an array");
          return;
        }
        setClassifications((prev) => {
          const updated = { ...prev };
          parsed.forEach((item) => {
            if (item.code) {
              updated[item.code] = { ...item, elements: item.elements || [] };
            }
          });
          return updated;
        });
      } catch (e) {
        console.error("Failed to import classifications", e);
      }
    },
    [setClassifications],
  );

  const exportClassificationsAsExcel = useCallback((): ArrayBuffer => {
    return exportClassificationsToExcel(classifications);
  }, [classifications]);

  const importClassificationsFromExcel = useCallback(
    async (file: File) => {
      try {
        const parsed = await parseClassificationsFromExcel(file);
        setClassifications((prev) => {
          const updated = { ...prev };
          parsed.forEach((item) => {
            if (item.code) {
              updated[item.code] = { ...item, elements: item.elements || [] };
            }
          });
          return updated;
        });
      } catch (e) {
        console.error("Failed to import classifications from Excel", e);
      }
    },
    [setClassifications],
  );

  const exportRulesAsJson = useCallback((): string => {
    return JSON.stringify(rules, null, 2);
  }, [rules]);

  const exportRulesAsExcel = useCallback((): ArrayBuffer => {
    return exportRulesToExcel(rules);
  }, [rules]);

  const importRulesFromJson = useCallback(
    (json: string) => {
      const parsed = parseRulesFromJson(json);
      setRules(parsed);
    },
    [setRules],
  );

  const importRulesFromExcel = useCallback(
    async (file: File) => {
      const parsed = await parseRulesFromExcel(file);
      setRules(parsed);
    },
    [setRules],
  );

  const removeAllRules = useCallback(() => {
    setRules([]);
  }, [setRules]);

  const applyRulesManually = useCallback(async () => {
    console.log("IFCContext: Manual rule application triggered");
    await applyAllActiveRules();
  }, [applyAllActiveRules]);



  const deselectIfIn = useCallback(
    (elements: ElementSet) => {
      if (selectedElement && elements.has(selectedElement)) {
        setSelectedElement(null);
        setElementPropertiesInternal(null);
      }
    },
    [selectedElement],
  );

  const toggleUserHideElements = useCallback(
    (elements: SelectedElementInfo[]) => {
      const hidden = new ElementSet(userHiddenElements);
      const toggled = new ElementSet(elements);
      const toHide = elements.filter((el) => !hidden.has(el));
      deselectIfIn(new ElementSet(toHide));
      setUserHiddenElements([
        ...userHiddenElements.filter((el) => !toggled.has(el)),
        ...toHide,
      ]);
    },
    [userHiddenElements, deselectIfIn],
  );

  const unhideLastElement = useCallback(() => {
    console.log("IFCContext: unhideLastElement called.");
    setUserHiddenElements((prevHidden) => {
      if (prevHidden.length === 0) {
        console.log("IFCContext: No elements to unhide.");
        return prevHidden;
      }
      const newHidden = prevHidden.slice(0, -1); // Remove the last element
      console.log(
        "IFCContext: Unhid last element. Remaining hidden:",
        newHidden.length,
      );
      return newHidden;
    });
  }, []);

  const unhideAllElements = useCallback(() => {
    console.log("IFCContext: unhideAllElements called.");
    setUserHiddenElements([]);
    console.log("IFCContext: All elements unhidden.");
  }, []);

  const toggleModelVisibility = useCallback((modelId: string) => {
    setHiddenModelIds((prev) =>
      prev.includes(modelId)
        ? prev.filter((id) => id !== modelId)
        : [...prev, modelId],
    );
  }, []);

  const hideElements = useCallback(
    (elements: SelectedElementInfo[]) => {
      deselectIfIn(new ElementSet(elements));
      setUserHiddenElements((prev) => {
        const hidden = new ElementSet(prev);
        return [...prev, ...elements.filter((el) => hidden.add(el))];
      });
    },
    [deselectIfIn],
  );

  const toggleIsolateUnclassified = useCallback(() => {
    const newState = !isolateUnclassified;
    setIsolateUnclassified(newState);
    if (newState) {
      setShowAllClassificationColors(false);
      const allClassified: SelectedElementInfo[] = [];
      Object.values(classifications).forEach((cls: any) => {
        if (cls.elements) allClassified.push(...cls.elements);
      });
      const expanded = expandToOccurrences(allClassified, occurrenceLookupsRef.current);
      // add() is false for elements that are hidden already or were seen before
      const known = new ElementSet(
        expandToOccurrences(userHiddenElements, occurrenceLookupsRef.current),
      );
      const toHide = expanded.filter((el) => known.add(el));
      if (toHide.length > 0) hideElements(toHide);
      setIsolationHiddenElements(toHide);
    } else {
      if (isolationHiddenElements.length > 0) {
        showElements(isolationHiddenElements);
      }
      setIsolationHiddenElements([]);
    }
  }, [
    isolateUnclassified,
    classifications,
    userHiddenElements,
    hideElements,
    showElements,
    isolationHiddenElements,
    setShowAllClassificationColors,
  ]);

  return (
    <IFCContext.Provider
      value={{
        loadedModels,
        selectedElement,
        selectedElements,
        highlightedElements,
        elementProperties,
        availableCategories,
        classifications,
        rules,
        parser,
        occurrenceLookups,
        highlightedClassificationCode,
        showAllClassificationColors,
        isolateUnclassified,
        previewingRuleId,
        userHiddenElements,
        hiddenModelIds,
        availableProperties,
        replaceIFCModel,
        addIFCModel,
        removeIFCModel,
        setModelIDForLoadedModel,
        setSpatialTreeForModel,
        setRawBufferForModel,
        selectElement,
        selectElements,
        selectElementsByProperty,
        toggleElementSelection,
        clearSelection,
        toggleClassificationHighlight,
        setElementProperties,
        setAvailableCategoriesForModel,
        setAvailableProperties,
        setParser,
        getElementPropertiesCached,
        toggleShowAllClassificationColors,
        toggleIsolateUnclassified,
        baseCoordinationMatrix,
        setBaseCoordinationMatrix: setBaseCoordinationMatrixFn,
        addClassification,
        addClassifications,
        removeClassification,
        removeAllClassifications,
        updateClassification,
        assignClassificationToElement,
        unassignClassificationFromElement,
        unassignElementFromAllClassifications,
        getClassificationsForElement,
        addRule,
        removeRule,
        updateRule,
        previewRuleHighlight,
        exportClassificationsAsJson,
        exportClassificationsAsExcel,
        importClassificationsFromJson,
        importClassificationsFromExcel,
        exportRulesAsJson,
        exportRulesAsExcel,
        importRulesFromJson,
        importRulesFromExcel,
        removeAllRules,
        applyRulesManually,
        toggleUserHideElements,
        hideElements,
        showElements,
        unhideLastElement,
        unhideAllElements,
        toggleModelVisibility,
        mapClassificationsFromModel,
        naturalIfcClassNames,
        getNaturalIfcClassName,
        ruleProgress,
      }}
    >
      {children}
    </IFCContext.Provider>
  );
}

export function useIFCContext() {
  const context = useContext(IFCContext);
  if (context === undefined) {
    throw new Error("useIFCContext must be used within an IFCContextProvider");
  }
  return context;
}
