"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
} from "react";
import { FixedSizeList as List } from "react-window"; // Import react-window
import {
  useIFCContext,
  type SelectedElementInfo,
  type LoadedModelData,
  type ClassificationItem,
} from "@/context/ifc-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Plus,
  Trash2,
  Edit,
  Eye,
  Palette,
  Eraser,
  CircleOff,
  ChevronDown,
  MoreHorizontal,
  ChevronUp,
  X,
  Download,
  AlertTriangle,
  Upload,
  FileOutput,
  FileInput,
  FileSpreadsheet,
  ArchiveRestore,
  Star,
  Cuboid,
  Search,
  Loader2,
  RotateCw,
  Check,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { BsddDialog } from "@/components/bsdd-dialog";
import {
  exportIfcWithClassificationsService,
  downloadFile,
  IfcExportError,
  type ExportClassificationData,
  type ClassificationSystemMeta,
} from "@/services/ifc-export-service";
import {
  defaultExportFileName,
  normalizeExportFileName,
} from "@/lib/export-file-name";
import {
  PRIMARY_UNICLASS_TABLE_COUNT,
  UNICLASS_TABLES,
  UNICLASS_TABLE_BY_CODE,
  buildUniclassExportMeta,
  isUniclassCode,
  uniclassTableFromSetting,
  type UniclassTableCode,
} from "@/lib/uniclass";
import {
  pickDefaultExportPreset,
  type ExportClassificationPreset,
} from "@/lib/classifications";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation, Trans } from "react-i18next";

// Helper function to compare two arrays of SelectedElementInfo (order-independent)
function areElementArraysEqual(arr1: any[], arr2: any[]): boolean {
  if (!arr1 || !arr2) return arr1 === arr2; // Handle null/undefined cases
  if (arr1.length !== arr2.length) return false;
  const key = (el: any) => `${el.modelID}-${el.expressID}`;
  const set1 = new Set(arr1.map(key));
  for (const el of arr2) {
    if (!set1.has(key(el))) return false;
  }
  return true;
}

// Define sortable keys
type SortableKey = "code" | "name" | "elementsCount";

// Define AppSettings interface locally or import if available globally
interface AppSettings {
  defaultClassification: string;
  alwaysLoad: boolean;
}
const SETTINGS_KEY = "appSettings";

const SortIndicator = ({
  columnKey,
  currentSortConfig,
}: {
  columnKey: SortableKey;
  currentSortConfig: {
    key: SortableKey;
    direction: "ascending" | "descending";
  } | null;
}) => {
  if (!currentSortConfig || currentSortConfig.key !== columnKey) {
    // Return a subtle, less prominent icon or even an empty span if no default indicator is desired for non-active columns.
    // Using ChevronDown with opacity to suggest clickability without implying active sort.
    return <ChevronDown className="w-3 h-3 ml-1 text-muted-foreground/30" />;
  }
  if (currentSortConfig.direction === "ascending") {
    return <ChevronUp className="w-3 h-3 ml-1 text-primary" />;
  }
  return <ChevronDown className="w-3 h-3 ml-1 text-primary" />;
};

export function ClassificationPanel() {
  const {
    classifications,
    addClassification,
    addClassifications,
    removeClassification,
    updateClassification,
    toggleClassificationHighlight,
    highlightedClassificationCode,
    showAllClassificationColors,
    toggleShowAllClassificationColors,
    isolateUnclassified,
    toggleIsolateUnclassified,
    loadedModels,
    selectedElement,
    selectedElements,
    assignClassificationToElement,
    unassignClassificationFromElement,
    unassignElementFromAllClassifications,
    removeAllClassifications,
    exportClassificationsAsJson,
    exportClassificationsAsExcel,
    importClassificationsFromJson,
    importClassificationsFromExcel,
    mapClassificationsFromModel,
    clearSelection,
  } = useIFCContext();
  const { t } = useTranslation();
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isBsddDialogOpen, setIsBsddDialogOpen] = useState(false);
  const [bsddFeatureSeen, setBsddFeatureSeen] = useState(false);
  const [newClassification, setNewClassification] = useState({
    code: "",
    name: "",
    color: "#3b82f6",
  });
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [currentClassificationForEdit, setCurrentClassificationForEdit] =
    useState<ClassificationItem | null>(null);
  const [isMapFromModelDialogOpen, setIsMapFromModelDialogOpen] =
    useState(false);
  const [mapPsetName, setMapPsetName] = useState("");
  const [mapPropertyName, setMapPropertyName] = useState("");
  const [isMapLoading, setIsMapLoading] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapPsetNameError, setMapPsetNameError] = useState<string | null>(null);
  const [mapPropertyNameError, setMapPropertyNameError] = useState<
    string | null
  >(null);
  const [uniclassCache, setUniclassCache] = useState<
    Partial<Record<UniclassTableCode, ClassificationItem[]>>
  >({});
  const [loadingUniclassTables, setLoadingUniclassTables] = useState<
    Partial<Record<UniclassTableCode, boolean>>
  >({});
  const [uniclassTableErrors, setUniclassTableErrors] = useState<
    Partial<Record<UniclassTableCode, string>>
  >({});
  const uniclassCacheRef = useRef<
    Partial<Record<UniclassTableCode, ClassificationItem[]>>
  >({});
  const uniclassInFlightRef = useRef<
    Partial<Record<UniclassTableCode, Promise<void>>>
  >({});
  const clearEpochRef = useRef(0);
  const desiredEpochRef = useRef<Partial<Record<UniclassTableCode, number>>>(
    {}
  );

  // State for eBKP-H
  const [defaultEBKPH, setDefaultEBKPH] = useState<ClassificationItem[]>([]);
  const [isLoadingEBKPH, setIsLoadingEBKPH] = useState(true);
  const [errorLoadingEBKPH, setErrorLoadingEBKPH] = useState<string | null>(
    null
  );

  // State for CFC
  const [defaultCFC, setDefaultCFC] = useState<ClassificationItem[]>([]);
  const [isLoadingCFC, setIsLoadingCFC] = useState(true);
  const [errorLoadingCFC, setErrorLoadingCFC] = useState<string | null>(
    null
  );

  // State for eCCC-Bat
  const [defaultECCC_Bat, setDefaultECCC_Bat] = useState<ClassificationItem[]>([]);
  const [isLoadingECCC_Bat, setIsLoadingECCC_Bat] = useState(true);
  const [errorLoadingECCC_Bat, setErrorLoadingECCC_Bat] = useState<string | null>(
    null
  );

  const [hasAutoLoaded, setHasAutoLoaded] = useState(false);

  // ----- Export classification system metadata -----
  const presetMeta: Record<"ebkp" | "cfc" | "eccc_bat", ClassificationSystemMeta> = {
    ebkp: {
      name: "eBKP-H",
      source: "Bauen digital Schweiz / CRB",
      edition: "2012",
      description: "Elementbaukostenplan Hochbau",
      referenceTokens: ["."],
    },
    cfc: {
      name: "CFC",
      source: "CRB | SN 506 500",
      edition: "2017",
      description: "Code des frais de construction",
      referenceTokens: [],
    },
    eccc_bat: {
      name: "eCCC-Bat",
      source: "CRB",
      edition: "2020",
      description: "Code des coûts de construction par éléments - Bâtiment eCCC-Bât",
      referenceTokens: ["."],
    },
  };

  const [userSelectedPreset, setUserSelectedPreset] =
    useState<ExportClassificationPreset | null>(null);
  const [customMeta, setCustomMeta] = useState<ClassificationSystemMeta>({
    name: "MyClassification",
  });

  const [sortConfig, setSortConfig] = useState<{
    key: SortableKey;
    direction: "ascending" | "descending";
  }>({ key: "code", direction: "ascending" });
  const [isSpeedDialOpen, setIsSpeedDialOpen] = useState(false);
  const [classificationCodeToRemove, setClassificationCodeToRemove] = useState<
    string | null
  >(null);
  const [isConfirmRemoveOpen, setIsConfirmRemoveOpen] = useState(false);
  const [isConfirmRemoveAllOpen, setIsConfirmRemoveAllOpen] = useState(false);
  const [currentDefaultClassification, setCurrentDefaultClassification] =
    useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredClassificationEntries = useMemo(() => {
    const entries = Object.entries(classifications);
    if (!searchQuery) return entries;
    const q = searchQuery.toLowerCase();
    return entries.filter(([code, item]) => {
      const cls = item as ClassificationItem;
      return (
        code.toLowerCase().includes(q) || cls.name.toLowerCase().includes(q)
      );
    });
  }, [classifications, searchQuery]);

  const listWrapperRef = useRef<HTMLDivElement>(null);
  const [listHeight, setListHeight] = useState(0);
  const [listWidth, setListWidth] = useState(0);

  // State for export functionality
  const [isExporting, setIsExporting] = useState(false);
  const [selectedModelIdForExport, setSelectedModelIdForExport] = useState<
    string | undefined
  >(undefined);
  const [exportPopoverOpen, setExportPopoverOpen] = useState(false);
  const [showAdvancedMeta, setShowAdvancedMeta] = useState(false);
  const [exportFileName, setExportFileName] = useState("");
  const [exportError, setExportError] = useState<string | null>(null);

  const ebkpCodeSet = useMemo(
    () => new Set(defaultEBKPH.map((c) => c.code)),
    [defaultEBKPH]
  );
  const cfcCodeSet = useMemo(
    () => new Set(defaultCFC.map((c) => c.code)),
    [defaultCFC]
  );
  const ecccBatCodeSet = useMemo(
    () => new Set(defaultECCC_Bat.map((c) => c.code)),
    [defaultECCC_Bat]
  );

  // Detect which presets are relevant based on loaded classifications
  const hasEBKPPreset = useMemo(() => {
    if (ebkpCodeSet.size === 0) return false;
    return Object.keys(classifications).some((code) => ebkpCodeSet.has(code));
  }, [classifications, ebkpCodeSet]);

  const hasUniclassPreset = useMemo(
    () => Object.keys(classifications).some(isUniclassCode),
    [classifications]
  );

  const hasCFCPreset = useMemo(() => {
    if (cfcCodeSet.size === 0) return false;
    return Object.keys(classifications).some((code) => cfcCodeSet.has(code));
  }, [classifications, cfcCodeSet]);

  const hasECCC_BatPreset = useMemo(() => {
    if (ecccBatCodeSet.size === 0) return false;
    return Object.keys(classifications).some((code) =>
      ecccBatCodeSet.has(code)
    );
  }, [classifications, ecccBatCodeSet]);

  // Determine if any classifications have elements assigned
  const hasClassifiedElements = useMemo(() => {
    return Object.values(classifications).some(
      (c) => c.elements && c.elements.length > 0
    );
  }, [classifications]);

  // Get models that are suitable for export (have rawBuffer and modelID)
  const exportableModels = useMemo(() => {
    return loadedModels.filter(
      (model) => model.rawBuffer && model.modelID !== null
    );
  }, [loadedModels]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const handleExportJson = () => {
    const json = exportClassificationsAsJson();
    downloadFile(json, "classifications.json", "application/json");
  };

  const handleExportExcel = () => {
    const wbData = exportClassificationsAsExcel();
    downloadFile(
      wbData,
      "classifications.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
  };

  const triggerImport = () => fileInputRef.current?.click();
  const triggerExcelImport = () => excelInputRef.current?.click();

  const handleMapFromModel = async () => {
    // Reset previous errors
    setMapError(null);
    setMapPsetNameError(null);
    setMapPropertyNameError(null);

    // Validate inputs
    let hasError = false;
    if (!mapPsetName.trim()) {
      setMapPsetNameError(t("errors.psetNameRequired"));
      hasError = true;
    }

    if (!mapPropertyName.trim()) {
      setMapPropertyNameError(t("errors.propertyNameRequired"));
      hasError = true;
    }

    if (hasError) return;

    // Start loading state
    setIsMapLoading(true);

    try {
      // Use setTimeout to ensure the UI updates with the loading state
      // before starting the potentially heavy operation
      await new Promise((resolve) => {
        setTimeout(() => resolve(null), 10);
      });

      // Now perform the actual mapping operation
      await mapClassificationsFromModel(mapPsetName, mapPropertyName);
      setIsMapFromModelDialogOpen(false);
      // After mapping, show classification colors and sort by elements count
      if (!showAllClassificationColors) toggleShowAllClassificationColors();
      setSortConfig({ key: "elementsCount", direction: "descending" });
      // Reset form on success
      setMapPsetName("");
      setMapPropertyName("");
    } catch (error) {
      console.error("Error mapping classifications from model:", error);
      setMapError(
        error instanceof Error ? error.message : t("errors.unknownMappingError")
      );
    } finally {
      setIsMapLoading(false);
    }
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result;
      if (typeof text === "string") {
        importClassificationsFromJson(text);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    importClassificationsFromExcel(file);
    e.target.value = "";
  };

  // Effect to manage the default selected model for export
  useEffect(() => {
    if (exportableModels.length > 0) {
      if (
        !selectedModelIdForExport ||
        !exportableModels.find((m) => m.id === selectedModelIdForExport)
      ) {
        setSelectedModelIdForExport(exportableModels[0].id);
      }
    } else {
      setSelectedModelIdForExport(undefined);
    }
  }, [exportableModels, selectedModelIdForExport]);

  useEffect(() => {
    // Feature highlight: show pulse on 3-dot menu until user opens it once
    try {
      const seen = localStorage.getItem("bsddFeatureSeen");
      setBsddFeatureSeen(seen === "true");
    } catch (e) {
      // ignore
    }
    const fetcheBKPHData = async () => {
      setIsLoadingEBKPH(true);
      setErrorLoadingEBKPH(null);
      try {
        const response = await fetch("/data/ebkph.json");
        if (!response.ok)
          throw new Error(
            `Failed to fetch eBKP-H data: ${response.statusText}`
          );
        const data: ClassificationItem[] = await response.json();
        setDefaultEBKPH(data);
      } catch (error) {
        console.error("Error loading eBKP-H data:", error);
        setErrorLoadingEBKPH(
          error instanceof Error ? error.message : "Unknown error"
        );
      } finally {
        setIsLoadingEBKPH(false);
      }
    };

    const fetchCFCData = async () => {
      setIsLoadingCFC(true);
      setErrorLoadingCFC(null);
      try {
        const response = await fetch("/data/cfc.json");
        if (!response.ok)
          throw new Error(
            `Failed to fetch CFC data: ${response.statusText}`
          );
        const data: ClassificationItem[] = await response.json();
        setDefaultCFC(data);
      } catch (error) {
        console.error("Error loading CFC data:", error);
        setErrorLoadingCFC(
          error instanceof Error ? error.message : "Unknown error"
        );
      } finally {
        setIsLoadingCFC(false);
      }
    };

    const fetchECCC_BatData = async () => {
      setIsLoadingECCC_Bat(true);
      setErrorLoadingECCC_Bat(null);
      try {
        const response = await fetch("/data/eccc_bat.json");
        if (!response.ok)
          throw new Error(
            `Failed to fetch eCCC-Bat data: ${response.statusText}`
          );
        const data: ClassificationItem[] = await response.json();
        setDefaultECCC_Bat(data);
      } catch (error) {
        console.error("Error loading eCCC-Bat data:", error);
        setErrorLoadingECCC_Bat(
          error instanceof Error ? error.message : "Unknown error"
        );
      } finally {
        setIsLoadingECCC_Bat(false);
      }
    };

    fetcheBKPHData();
    fetchCFCData();
    fetchECCC_BatData();
  }, []);

  const sortedClassificationEntries = useMemo(() => {
    const currentEntries = filteredClassificationEntries;

    if (!sortConfig) {
      return currentEntries;
    }

    return [...currentEntries].sort((entryA, entryB) => {
      const itemA = entryA[1] as ClassificationItem;
      const itemB = entryB[1] as ClassificationItem;

      let valA: string | number, valB: string | number;

      switch (sortConfig.key) {
        case "code":
          valA = itemA.code;
          valB = itemB.code;
          break;
        case "name":
          valA = itemA.name;
          valB = itemB.name;
          break;
        case "elementsCount":
          valA = itemA.elements?.length || 0;
          valB = itemB.elements?.length || 0;
          break;
        default:
          return 0;
      }

      let comparison = 0;
      if (typeof valA === "number" && typeof valB === "number") {
        comparison = valA - valB;
      } else if (typeof valA === "string" && typeof valB === "string") {
        comparison = valA.localeCompare(valB);
      } else {
        if (valA < valB) comparison = -1;
        else if (valA > valB) comparison = 1;
      }
      return sortConfig.direction === "ascending" ? comparison : -comparison;
    });
  }, [filteredClassificationEntries, sortConfig]);

  const requestSort = (key: SortableKey) => {
    let direction: "ascending" | "descending" = "ascending";
    if (
      sortConfig &&
      sortConfig.key === key &&
      sortConfig.direction === "ascending"
    ) {
      direction = "descending";
    }
    setSortConfig({ key, direction });
  };

  useEffect(() => {
    // Handles resizing of the list container
    if (listWrapperRef.current) {
      const resizeObserver = new ResizeObserver((entries) => {
        if (!entries || entries.length === 0) return;
        const entry = entries[0];
        setListHeight(entry.contentRect.height);
        setListWidth(entry.contentRect.width);
      });
      resizeObserver.observe(listWrapperRef.current);
      // Initial measurement
      setListHeight(listWrapperRef.current.offsetHeight);
      setListWidth(listWrapperRef.current.offsetWidth);
      return () => resizeObserver.disconnect();
    }
  }, [sortedClassificationEntries.length]); // Re-observe if the list appears/disappears

  const handleLoadUniclassTable = useCallback(
    async (tableCode: UniclassTableCode) => {
      desiredEpochRef.current[tableCode] = clearEpochRef.current;

      const cached = uniclassCacheRef.current[tableCode];
      if (cached && cached.length > 0) {
        setUniclassTableErrors((prev) => {
          if (!prev[tableCode]) return prev;
          const next = { ...prev };
          delete next[tableCode];
          return next;
        });
        addClassifications(cached);
        return;
      }

      setLoadingUniclassTables((prev) => ({ ...prev, [tableCode]: true }));
      setUniclassTableErrors((prev) => {
        if (!prev[tableCode]) return prev;
        const next = { ...prev };
        delete next[tableCode];
        return next;
      });

      if (uniclassInFlightRef.current[tableCode]) {
        return uniclassInFlightRef.current[tableCode];
      }

      const table = UNICLASS_TABLE_BY_CODE[tableCode];
      const request = (async () => {
        try {
          const response = await fetch(table.file);
          if (!response.ok) {
            throw new Error(
              `HTTP ${response.status} ${response.statusText}`.trim()
            );
          }
          const data: unknown = await response.json();
          if (!Array.isArray(data) || data.length === 0) {
            throw new Error("Empty or invalid Uniclass table data");
          }
          const items = data as ClassificationItem[];
          uniclassCacheRef.current[tableCode] = items;
          setUniclassCache((prev) => ({ ...prev, [tableCode]: items }));
          if (desiredEpochRef.current[tableCode] === clearEpochRef.current) {
            addClassifications(items);
          }
        } catch (error) {
          console.error(`Error loading Uniclass ${tableCode} data:`, error);
          if (desiredEpochRef.current[tableCode] === clearEpochRef.current) {
            setUniclassTableErrors((prev) => ({
              ...prev,
              [tableCode]:
                error instanceof Error ? error.message : "Unknown error",
            }));
          }
        } finally {
          delete uniclassInFlightRef.current[tableCode];
          setLoadingUniclassTables((prev) => {
            if (!prev[tableCode]) return prev;
            const next = { ...prev };
            delete next[tableCode];
            return next;
          });
        }
      })();

      uniclassInFlightRef.current[tableCode] = request;
      return request;
    },
    [addClassifications]
  );

  const handleRemoveAllClassifications = useCallback(() => {
    clearEpochRef.current += 1;
    setLoadingUniclassTables({});
    setUniclassTableErrors({});
    removeAllClassifications();
  }, [removeAllClassifications]);

  const dismissUniclassError = useCallback((tableCode: UniclassTableCode) => {
    setUniclassTableErrors((prev) => {
      if (!prev[tableCode]) return prev;
      const next = { ...prev };
      delete next[tableCode];
      return next;
    });
  }, []);

  const handleAddAlleBKPH = useCallback(() => {
    if (!defaultEBKPH || defaultEBKPH.length === 0) return;
    addClassifications(defaultEBKPH);
  }, [defaultEBKPH, addClassifications]);

  const handleAddAllCFC = useCallback(() => {
    if (!defaultCFC || defaultCFC.length === 0) return;
    addClassifications(defaultCFC);
  }, [defaultCFC, addClassifications]);

  const handleAddAllECCC_Bat = useCallback(() => {
    if (!defaultECCC_Bat || defaultECCC_Bat.length === 0) return;
    addClassifications(defaultECCC_Bat);
  }, [defaultECCC_Bat, addClassifications]);

  const isUniclassTableAdded = useCallback(
    (code: UniclassTableCode) => {
      const cached = uniclassCache[code];
      if (!cached || cached.length === 0) return false;
      return cached.every((defClass) => !!classifications[defClass.code]);
    },
    [uniclassCache, classifications]
  );

  const areAlleBKPHAdded = useCallback(() => {
    if (isLoadingEBKPH || errorLoadingEBKPH || defaultEBKPH.length === 0)
      return false;
    return defaultEBKPH.every((defClass) => !!classifications[defClass.code]);
  }, [isLoadingEBKPH, errorLoadingEBKPH, defaultEBKPH, classifications]);

  const areAllCFCAdded = useCallback(() => {
    if (isLoadingCFC || errorLoadingCFC || defaultCFC.length === 0)
      return false;
    return defaultCFC.every((defClass) => !!classifications[defClass.code]);
  }, [isLoadingCFC, errorLoadingCFC, defaultCFC, classifications]);

  const areAllECCC_BatAdded = useCallback(() => {
    if (isLoadingECCC_Bat || errorLoadingECCC_Bat || defaultECCC_Bat.length === 0)
      return false;
    return defaultECCC_Bat.every((defClass) => !!classifications[defClass.code]);
  }, [isLoadingECCC_Bat, errorLoadingECCC_Bat, defaultECCC_Bat, classifications]);

  // Auto load default classifications based on stored settings
  useEffect(() => {
    if (hasAutoLoaded) return;
    const stored = localStorage.getItem("appSettings");
    if (!stored) return;
    try {
      const { defaultClassification, alwaysLoad } = JSON.parse(stored);
      if (!alwaysLoad) return;
      const uniclassTable = uniclassTableFromSetting(defaultClassification || "");
      if (uniclassTable) {
        setHasAutoLoaded(true);
        void handleLoadUniclassTable(uniclassTable.code);
      } else if (
        defaultClassification === "ebkph" &&
        !isLoadingEBKPH &&
        !errorLoadingEBKPH &&
        defaultEBKPH.length > 0 &&
        !areAlleBKPHAdded()
      ) {
        handleAddAlleBKPH();
        setHasAutoLoaded(true);
      } else if (
        defaultClassification === "cfc" &&
        !isLoadingCFC &&
        !errorLoadingCFC &&
        defaultCFC.length > 0 &&
        !areAllCFCAdded()
      ) {
        handleAddAllCFC();
        setHasAutoLoaded(true);
      } else if (
        defaultClassification === "eccc_bat" &&
        !isLoadingECCC_Bat &&
        !errorLoadingECCC_Bat &&
        defaultECCC_Bat.length > 0 &&
        !areAllECCC_BatAdded()
      ) {
        handleAddAllECCC_Bat();
        setHasAutoLoaded(true);
      }
    } catch (err) {
      console.error("Failed to auto load classifications", err);
    }
  }, [
    isLoadingEBKPH,
    isLoadingCFC,
    isLoadingECCC_Bat,
    defaultEBKPH,
    defaultCFC,
    defaultECCC_Bat,
    errorLoadingEBKPH,
    errorLoadingCFC,
    errorLoadingECCC_Bat,
    hasAutoLoaded,
    areAlleBKPHAdded,
    areAllCFCAdded,
    areAllECCC_BatAdded,
    handleLoadUniclassTable,
    handleAddAlleBKPH,
    handleAddAllCFC,
    handleAddAllECCC_Bat,
  ]);

  const handleAddClassification = () => {
    if (newClassification.code && newClassification.name) {
      // Check if classification with the same code already exists
      if (classifications[newClassification.code]) {
        // Handle existing classification (e.g., show an error, or decide not to add)
        console.warn(
          `Classification with code ${newClassification.code} already exists.`
        );
        // Optionally, clear inputs or provide feedback to the user
        return;
      }
      addClassification({
        ...newClassification,
        elements: [],
      } as ClassificationItem);
      setNewClassification({
        code: "",
        name: "",
        color: "#3b82f6",
      });
      setIsAddDialogOpen(false);
    }
  };

  const handleAddDefaultClassification = (
    defaultClassification: ClassificationItem
  ) => {
    if (classifications[defaultClassification.code]) {
      // Handle existing classification (e.g., show an error, or decide not to add)
      console.warn(
        `Classification with code ${defaultClassification.code} already exists.`
      );
      // Optionally, provide feedback to the user (e.g., toast notification)
      return;
    }
    addClassification(defaultClassification);
  };

  const handleOpenEditDialog = (classificationToEdit: ClassificationItem) => {
    setCurrentClassificationForEdit(classificationToEdit);
    setIsEditDialogOpen(true);
  };

  const handleUpdateClassification = () => {
    if (currentClassificationForEdit) {
      updateClassification(
        currentClassificationForEdit.code,
        currentClassificationForEdit
      );
      setIsEditDialogOpen(false);
      setCurrentClassificationForEdit(null);
    }
  };

  const handleAssignSelected = () => {
    if (highlightedClassificationCode && selectedElements.length) {
      selectedElements.forEach((el) =>
        assignClassificationToElement(highlightedClassificationCode, el)
      );
    }
  };

  const handleUnassignSelected = () => {
    if (highlightedClassificationCode && selectedElements.length) {
      selectedElements.forEach((el) =>
        unassignClassificationFromElement(highlightedClassificationCode, el)
      );
    }
  };

  const handleClearSelected = () => {
    if (selectedElements.length) {
      selectedElements.forEach((el) =>
        unassignElementFromAllClassifications(el)
      );
    }
  };

  // Component to render each row in the virtualized list
  const ClassificationRow = ({
    index,
    style,
  }: {
    index: number;
    style: React.CSSProperties;
  }) => {
    const [code, classification] = sortedClassificationEntries[index];
    const item = classification as ClassificationItem;

    const codeColWidth = "33%";
    const nameColWidth = "38%";
    const elementsColWidth = "29%";

    const isHighlighted = item.code === highlightedClassificationCode;

    // Define base classes for the row
    let rowClasses =
      "flex items-stretch border-b border-border/50 last:border-b-0 cursor-pointer";
    if (isHighlighted) {
      // Tailwind arbitrary values for inset box shadow. Using a distinct highlight color.
      // Using a variable for the color that would ideally come from your Tailwind theme (e.g., border-highlight or similar)
      // For now, let's use a derivative of accent-foreground or a specific color if available.
      // Using a semi-transparent white or black can also work depending on theme.
      // Let's use a slightly more opaque version of accent-foreground for the inset shadow.
      rowClasses +=
        " bg-accent hover:bg-accent text-accent-foreground shadow-[inset_0_0_0_2px_rgba(var(--accent-foreground-rgb),0.4)]";
    } else {
      rowClasses += " hover:bg-muted/50";
    }

    return (
      <div
        style={style}
        key={code}
        className={rowClasses}
        onClick={() => toggleClassificationHighlight(item.code)}
      >
        {/* Code cell */}
        <div style={{ width: codeColWidth }} className="flex items-center p-2">
          <div className="flex items-center gap-2 truncate">
            {/* Removed ring from color dot, consider a scale or opacity change if needed */}
            <div
              className={`w-3 h-3 rounded-full flex-shrink-0 transition-transform duration-150 ${isHighlighted ? "scale-110" : ""
                }`}
              style={{ backgroundColor: item.color }}
            />
            <span className="truncate" title={code}>
              {code}
            </span>
          </div>
        </div>
        {/* Name cell */}
        <div style={{ width: nameColWidth }} className="p-2 truncate">
          <span title={item.name}>{item.name}</span>
        </div>
        {/* Elements cell */}
        <div
          style={{ width: elementsColWidth }}
          className={`flex items-center justify-center p-2 text-sm ${isHighlighted
            ? "text-accent-foreground/80"
            : "text-muted-foreground"
            }`}
        >
          <span>{item.elements?.length || 0}</span>
        </div>
      </div>
    );
  };

  const selectedModelForExport = useMemo(
    () => exportableModels.find((m) => m.id === selectedModelIdForExport),
    [exportableModels, selectedModelIdForExport]
  );

  const assignedCodesForSelectedModel = useMemo(() => {
    if (!selectedModelForExport || selectedModelForExport.modelID === null) {
      return [];
    }
    const codes: string[] = [];
    for (const [code, item] of Object.entries(classifications)) {
      const cls = item as ClassificationItem;
      if (
        cls.elements?.some(
          (el) => el.modelID === selectedModelForExport.modelID
        )
      ) {
        codes.push(code);
      }
    }
    return codes;
  }, [classifications, selectedModelForExport]);

  const defaultExportPreset = useMemo(
    () =>
      pickDefaultExportPreset(
        assignedCodesForSelectedModel,
        Object.keys(classifications),
        {
          ebkp: ebkpCodeSet,
          eccc_bat: ecccBatCodeSet,
          cfc: cfcCodeSet,
        }
      ),
    [
      assignedCodesForSelectedModel,
      classifications,
      ebkpCodeSet,
      ecccBatCodeSet,
      cfcCodeSet,
    ]
  );

  const classificationPreset: ExportClassificationPreset =
    userSelectedPreset ?? defaultExportPreset;

  const loadedUniclassCodeSets = useMemo(() => {
    const sets: Partial<Record<UniclassTableCode, ReadonlySet<string>>> = {};
    for (const [code, items] of Object.entries(uniclassCache)) {
      if (items && items.length > 0) {
        sets[code as UniclassTableCode] = new Set(items.map((item) => item.code));
      }
    }
    return sets;
  }, [uniclassCache]);

  const uniclassExportMeta = useMemo(
    () =>
      buildUniclassExportMeta(
        assignedCodesForSelectedModel.filter(isUniclassCode),
        loadedUniclassCodeSets
      ),
    [assignedCodesForSelectedModel, loadedUniclassCodeSets]
  );

  const getPresetMeta = (
    preset: "ebkp" | "cfc" | "eccc_bat" | "uniclass"
  ): ClassificationSystemMeta =>
    preset === "uniclass" ? uniclassExportMeta : presetMeta[preset];

  const loadingUniclassList = UNICLASS_TABLES.filter(
    (table) => loadingUniclassTables[table.code]
  );
  const failedUniclassList = UNICLASS_TABLES.filter((table) =>
    Boolean(uniclassTableErrors[table.code])
  );
  const isAnyUniclassLoading = loadingUniclassList.length > 0;
  const defaultUniclassTable = uniclassTableFromSetting(
    currentDefaultClassification
  );

  const renderUniclassMenuItems = () =>
    UNICLASS_TABLES.map((table, idx) => {
      const isLoading = Boolean(loadingUniclassTables[table.code]);
      const error = uniclassTableErrors[table.code];
      const isAdded = isUniclassTableAdded(table.code);
      const isDefault = defaultUniclassTable?.code === table.code;
      return (
        <React.Fragment key={table.code}>
          {idx === PRIMARY_UNICLASS_TABLE_COUNT && <DropdownMenuSeparator />}
          <DropdownMenuItem
            onSelect={() => {
              void handleLoadUniclassTable(table.code);
            }}
            disabled={isLoading || isAdded}
            className={
              error ? "text-destructive focus:text-destructive" : undefined
            }
          >
            <span className="flex-1 truncate">
              <span className="font-mono font-medium">{table.code}</span>{" "}
              <span className="text-muted-foreground">– {table.name}</span>
            </span>
            <span className="ml-2 text-xs text-muted-foreground tabular-nums">
              {isLoading
                ? t("buttons.loading")
                : error
                  ? t("buttons.retry")
                  : `(${table.count})`}
            </span>
            {isLoading && <Loader2 className="ml-1 h-3.5 w-3.5 animate-spin" />}
            {!isLoading && !error && isAdded && (
              <Check className="ml-1 h-3.5 w-3.5 text-muted-foreground" />
            )}
            {!isLoading && error && <RotateCw className="ml-1 h-3.5 w-3.5" />}
            {isDefault && (
              <Star className="ml-1 h-3.5 w-3.5 text-yellow-400 fill-yellow-400" />
            )}
          </DropdownMenuItem>
        </React.Fragment>
      );
    });

  // Returns true when the file was written, so the caller can close the form.
  const handleExportIFC = async (): Promise<boolean> => {
    if (isExporting) return false;
    setExportError(null);

    if (!selectedModelForExport?.rawBuffer) {
      setExportError(
        t(
          selectedModelIdForExport
            ? "alerts.selectedModelNotAvailable"
            : "alerts.pleaseSelectModel"
        )
      );
      return false;
    }

    const exportData: ExportClassificationData = {};
    for (const [code, item] of Object.entries(classifications)) {
      const classification = item as ClassificationItem;
      const elements = (classification.elements ?? [])
        .filter((el: SelectedElementInfo) => el.modelID === selectedModelForExport.modelID)
        .map(({ modelID, expressID }: SelectedElementInfo) => ({ modelID, expressID }));
      if (elements.length > 0) {
        exportData[code] = {
          name: classification.name || code,
          code: classification.code || code,
          color: classification.color,
          elements,
        };
      }
    }

    if (Object.keys(exportData).length === 0) {
      setExportError(t("alerts.noClassifiedElements"));
      return false;
    }

    setIsExporting(true);
    try {
      const ifcData = await exportIfcWithClassificationsService(
        selectedModelForExport.rawBuffer,
        exportData,
        classificationPreset === "custom" ? customMeta : getPresetMeta(classificationPreset)
      );
      downloadFile(
        ifcData,
        normalizeExportFileName(
          exportFileName,
          defaultExportFileName(selectedModelForExport.name)
        ),
        "application/octet-stream"
      );
      return true;
    } catch (error) {
      console.error("IFC export failed:", error);
      const { code, detail } =
        error instanceof IfcExportError
          ? error
          : { code: "PROCESSING_FAILED", detail: String(error) };
      setExportError(t(`exportErrors.${code}`, { detail }));
      return false;
    } finally {
      setIsExporting(false);
    }
  };

  const showExportSection =
    hasClassifiedElements && exportableModels.length > 0;

  useEffect(() => {
    // Load default classification setting from localStorage on mount
    if (typeof window !== "undefined") {
      const storedSettings = localStorage.getItem(SETTINGS_KEY);
      if (storedSettings) {
        try {
          const parsedSettings: AppSettings = JSON.parse(storedSettings);
          setCurrentDefaultClassification(
            parsedSettings.defaultClassification || ""
          );
        } catch (err) {
          console.error(
            "Failed to parse stored settings in ClassificationPanel:",
            err
          );
          setCurrentDefaultClassification("");
        }
      } else {
        setCurrentDefaultClassification("");
      }
    }
  }, []);

  return (
    <div className="space-y-4 h-full flex flex-col">
      <div className="shrink-0 space-y-2">
        <div className="flex justify-between items-center gap-2">
          <h3 className="text-lg font-medium whitespace-nowrap">
            {t("classificationsPanel")}
          </h3>
          <div className="flex items-center gap-2">
            {" "}
            {/* Wrapper for right-aligned controls */}
            {/* Color Switch - restored structure */}
            <TooltipProvider delayDuration={300}>
              <div className="flex items-center p-0.5 bg-muted rounded-full">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      className={`px-2 py-1 h-auto rounded-full text-xs transition-all duration-150 ease-in-out flex items-center justify-center
                        ${!showAllClassificationColors && !isolateUnclassified
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                        }`}
                      onClick={() => {
                        if (showAllClassificationColors) {
                          toggleShowAllClassificationColors();
                        } else if (isolateUnclassified) {
                          toggleIsolateUnclassified();
                        }
                      }}
                    >
                      <CircleOff
                        className={`w-4 h-4 flex-shrink-0 ${!showAllClassificationColors && !isolateUnclassified ? "md:mr-1.5" : ""}`}
                      />
                      <span
                        className={
                          !showAllClassificationColors && !isolateUnclassified
                            ? "hidden md:inline"
                            : "hidden"
                        }
                      >
                        {t("original")}
                      </span>
                      <span className="sr-only">
                        {t("tooltips.originalColors")}
                      </span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{t("tooltips.originalColors")}</p>
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      className={`px-2 py-1 h-auto rounded-full text-xs transition-all duration-150 ease-in-out flex items-center justify-center
                        ${showAllClassificationColors
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                        }`}
                      onClick={() => {
                        // Clear selection when switching to Colors mode
                        if (!showAllClassificationColors) {
                          clearSelection();
                        }
                        // Always allow toggling Colors mode on/off
                        toggleShowAllClassificationColors();
                      }}
                    >
                      <Palette
                        className={`w-4 h-4 flex-shrink-0 ${showAllClassificationColors ? "md:mr-1.5" : ""
                          }`}
                      />
                      <span
                        className={
                          showAllClassificationColors
                            ? "hidden md:inline"
                            : "hidden"
                        }
                      >
                        {t("colors")}
                      </span>
                      <span className="sr-only">
                        {t("tooltips.classificationColors")}
                      </span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{t("tooltips.classificationColors")}</p>
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      className={`px-2 py-1 h-auto rounded-full text-xs transition-all duration-150 ease-in-out flex items-center justify-center
                        ${isolateUnclassified ? "bg-primary text-primary-foreground shadow-sm" : "bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground"}
                      `}
                      onClick={() => {
                        toggleIsolateUnclassified();
                      }}
                    >
                      <Eye className={`w-4 h-4 flex-shrink-0 ${isolateUnclassified ? "md:mr-1.5" : ""}`} />
                      <span className={isolateUnclassified ? "hidden md:inline" : "hidden"}>
                        {t("unclassifiedOnly")}
                      </span>
                      <span className="sr-only">{t("tooltips.unclassifiedOnly")}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{t("tooltips.unclassifiedOnly")}</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </TooltipProvider>
            {/* 3-dot Manage Menu */}
            <DropdownMenu onOpenChange={(open) => {
              if (open && !bsddFeatureSeen) {
                try { localStorage.setItem("bsddFeatureSeen", "true"); } catch { }
                setBsddFeatureSeen(true);
              }
            }}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className={`p-1.5 h-auto relative overflow-visible`}>
                  {" "}
                  {/* Subtle look */}
                  <MoreHorizontal className="w-5 h-5 text-muted-foreground" />
                  {!bsddFeatureSeen && (
                    <>
                      {/* Glow ping dot */}
                      <span className="pointer-events-none absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-primary/70 animate-ping" />
                      <span className="pointer-events-none absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-primary shadow-sm" />
                      {/* Floating label */}
                      <span className="pointer-events-none select-none absolute right-6 top-full mt-1 bg-primary text-primary-foreground text-[10px] leading-none px-2 py-1 rounded-full shadow-md animate-bounce">
                        bSDD search
                      </span>
                    </>
                  )}
                  <span className="sr-only">{t("classifications.manageClassifications")}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setIsAddDialogOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  {t("classifications.addNew")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground px-2 py-1.5">
                  {t("sections.defaultSets")}
                </DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => setIsBsddDialogOpen(true)}>
                  <Search className="mr-2 h-4 w-4" />
                  {t("buttons.browseBSDD", "Browse bSDD")}
                  <Badge className="ml-2" variant="secondary">New</Badge>
                </DropdownMenuItem>
                {isLoadingEBKPH && (
                  <DropdownMenuItem disabled>
                    {t("buttons.loadingEbkph")}
                  </DropdownMenuItem>
                )}
                {errorLoadingEBKPH && (
                  <DropdownMenuItem disabled className="text-destructive">
                    {t("buttons.ebkphError", { message: errorLoadingEBKPH })}
                  </DropdownMenuItem>
                )}
                {!isLoadingEBKPH &&
                  !errorLoadingEBKPH &&
                  defaultEBKPH.length > 0 && (
                    <DropdownMenuItem
                      onClick={handleAddAlleBKPH}
                      disabled={areAlleBKPHAdded()}
                    >
                      {t("buttons.loadEbkph", { count: defaultEBKPH.length })}
                      {currentDefaultClassification === "ebkph" && (
                        <Star className="ml-2 h-4 w-4 text-yellow-400 fill-yellow-400" />
                      )}
                    </DropdownMenuItem>
                  )}
                {!isLoadingEBKPH &&
                  !errorLoadingEBKPH &&
                  defaultEBKPH.length === 0 && (
                    <DropdownMenuItem disabled>
                      {t("buttons.noEbkphFound")}
                    </DropdownMenuItem>
                  )}

                {isLoadingECCC_Bat && (
                  <DropdownMenuItem disabled>
                    {t("buttons.loadingEcccBat", "Loading eCCC-Bat...")}
                  </DropdownMenuItem>
                )}
                {errorLoadingECCC_Bat && (
                  <DropdownMenuItem disabled className="text-destructive">
                    {t("buttons.ecccBatError", { message: errorLoadingECCC_Bat })}
                  </DropdownMenuItem>
                )}
                {!isLoadingECCC_Bat &&
                  !errorLoadingECCC_Bat &&
                  defaultECCC_Bat.length > 0 && (
                    <DropdownMenuItem
                      onClick={handleAddAllECCC_Bat}
                      disabled={areAllECCC_BatAdded()}
                    >
                      {t("buttons.loadEcccBat", { count: defaultECCC_Bat.length })}
                      {currentDefaultClassification === "eccc_bat" && (
                        <Star className="ml-2 h-4 w-4 text-yellow-400 fill-yellow-400" />
                      )}
                    </DropdownMenuItem>
                  )}
                {!isLoadingECCC_Bat &&
                  !errorLoadingECCC_Bat &&
                  defaultECCC_Bat.length === 0 && (
                    <DropdownMenuItem disabled>
                      {t("buttons.noEcccBatFound", "No eCCC-Bat found")}
                    </DropdownMenuItem>
                  )}

                {isLoadingCFC && (
                  <DropdownMenuItem disabled>
                    {t("buttons.loadingCfc", "Loading CFC...")}
                  </DropdownMenuItem>
                )}
                {errorLoadingCFC && (
                  <DropdownMenuItem disabled className="text-destructive">
                    {t("buttons.cfcError", { message: errorLoadingCFC })}
                  </DropdownMenuItem>
                )}
                {!isLoadingCFC &&
                  !errorLoadingCFC &&
                  defaultCFC.length > 0 && (
                    <DropdownMenuItem
                      onClick={handleAddAllCFC}
                      disabled={areAllCFCAdded()}
                    >
                      {t("buttons.loadCfc", { count: defaultCFC.length })}
                      {currentDefaultClassification === "cfc" && (
                        <Star className="ml-2 h-4 w-4 text-yellow-400 fill-yellow-400" />
                      )}
                    </DropdownMenuItem>
                  )}
                {!isLoadingCFC &&
                  !errorLoadingCFC &&
                  defaultCFC.length === 0 && (
                    <DropdownMenuItem disabled>
                      {t("buttons.noCfcFound", "No CFC found")}
                    </DropdownMenuItem>
                  )}

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <span>{t("buttons.uniclass2015")}</span>
                    {isAnyUniclassLoading && (
                      <Loader2 className="ml-2 h-3.5 w-3.5 animate-spin" />
                    )}
                    {defaultUniclassTable && (
                      <Star className="ml-2 h-4 w-4 text-yellow-400 fill-yellow-400" />
                    )}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-80 overflow-y-auto min-w-[16rem]">
                    {renderUniclassMenuItems()}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground px-2 py-1.5">
                  {t("sections.manageData")}
                </DropdownMenuLabel>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <FileOutput className="mr-2 h-4 w-4" />{" "}
                    {t("buttons.export")}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem onClick={handleExportJson}>
                      JSON
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleExportExcel}>
                      Excel
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <ArchiveRestore className="mr-2 h-4 w-4" />{" "}
                    {t("buttons.load")}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem
                      onSelect={(e) => {
                        e.preventDefault();
                        triggerImport();
                      }}
                    >
                      JSON
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={(e) => {
                        e.preventDefault();
                        triggerExcelImport();
                      }}
                    >
                      Excel
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuItem
                  onSelect={() => setIsMapFromModelDialogOpen(true)}
                >
                  <FileInput className="mr-2 h-4 w-4" />{" "}
                  {t("buttons.mapFromModel")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                  onSelect={() => setIsConfirmRemoveAllOpen(true)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {t("buttons.removeAllClassifications")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t("classifications.searchPlaceholder")}
          className="w-full"
        />

        {loadingUniclassList.length > 0 && (
          <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            <span className="truncate">
              {loadingUniclassList
                .map((table) =>
                  t("buttons.loadingUniclassTable", {
                    code: table.code,
                    name: table.name,
                  })
                )
                .join(" · ")}
            </span>
          </div>
        )}
        {failedUniclassList.map((table) => (
          <div
            key={table.code}
            role="alert"
            className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="break-words">
                {t("buttons.uniclassTableError", {
                  code: table.code,
                  name: table.name,
                  message: uniclassTableErrors[table.code],
                })}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => {
                  void handleLoadUniclassTable(table.code);
                }}
              >
                <RotateCw className="mr-1 h-3 w-3" />
                {t("buttons.retry")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label={t("buttons.dismiss")}
                onClick={() => dismissUniclassError(table.code)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ))}

        {/* "Add New Classification" Dialog - Restored */}
        <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("classifications.addNew")}</DialogTitle>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="code" className="text-right">
                  {t("classifications.code")}
                </Label>
                <Input
                  id="code"
                  value={newClassification.code}
                  onChange={(e) =>
                    setNewClassification({
                      ...newClassification,
                      code: e.target.value,
                    })
                  }
                  placeholder="e.g. C01.02"
                  className="col-span-3"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="name" className="text-right">
                  {t("classifications.name")}
                </Label>
                <Input
                  id="name"
                  value={newClassification.name}
                  onChange={(e) =>
                    setNewClassification({
                      ...newClassification,
                      name: e.target.value,
                    })
                  }
                  placeholder="e.g. Aussenwände"
                  className="col-span-3"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="color" className="text-right">
                  {t("classifications.color")}
                </Label>
                <div className="flex col-span-3 gap-2">
                  <Input
                    id="color"
                    type="color"
                    value={newClassification.color}
                    onChange={(e) =>
                      setNewClassification({
                        ...newClassification,
                        color: e.target.value,
                      })
                    }
                    className="w-full p-1 h-9"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setIsAddDialogOpen(false)}
              >
                {t("buttons.cancel")}
              </Button>
              <Button onClick={handleAddClassification}>
                {t("buttons.add")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <BsddDialog
          open={isBsddDialogOpen}
          onOpenChange={setIsBsddDialogOpen}
          onAdd={(item) => addClassification({
            ...item,
            elements: [] // Ensure elements array is present for BSDD classifications
          } as ClassificationItem)}
          existingCodes={new Set(Object.keys(classifications))}
          onRemove={(code) => removeClassification(code)}
        />
        {/* The old "Row 2 Management Dropdown section" is now fully replaced by the 3-dot menu in the header and this restored dialog. */}
        {/* The hidden file input for import is kept at the end of the component. */}
        <Dialog
          open={isMapFromModelDialogOpen}
          onOpenChange={(open) => {
            setIsMapFromModelDialogOpen(open);
            if (!open) {
              // Reset form state when closing
              setMapError(null);
              setMapPsetNameError(null);
              setMapPropertyNameError(null);
              setIsMapLoading(false);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t("classifications.mapFromModelTitle")}
              </DialogTitle>
              <DialogDescription>
                {t("classifications.mapFromModelDescription", {
                  defaultValue:
                    "Extract classifications from property values in the model.",
                })}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              {mapError && (
                <div className="bg-destructive/10 text-destructive px-3 py-2 rounded-md text-sm">
                  <AlertTriangle className="h-4 w-4 inline-block mr-2" />
                  {mapError}
                </div>
              )}
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="map-pset" className="text-right">
                  {t("classifications.psetName")}
                </Label>
                <div className="col-span-3 space-y-1">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Input
                          id="map-pset"
                          value={mapPsetName}
                          onChange={(e) => {
                            setMapPsetName(e.target.value);
                            setMapPsetNameError(null);
                          }}
                          placeholder="e.g. Pset_BuildingCommon"
                          className={
                            mapPsetNameError ? "border-destructive" : ""
                          }
                        />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-[250px]">
                        <p>
                          {t("tooltips.psetNameHelp", {
                            defaultValue:
                              "The exact name of the property set containing classification values.",
                          })}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  {mapPsetNameError && (
                    <p className="text-destructive text-xs">
                      {mapPsetNameError}
                    </p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="map-prop" className="text-right">
                  {t("classifications.propertyName")}
                </Label>
                <div className="col-span-3 space-y-1">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Input
                          id="map-prop"
                          value={mapPropertyName}
                          onChange={(e) => {
                            setMapPropertyName(e.target.value);
                            setMapPropertyNameError(null);
                          }}
                          placeholder="e.g. Classification"
                          className={
                            mapPropertyNameError ? "border-destructive" : ""
                          }
                        />
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-[250px]">
                        <p>
                          {t("tooltips.propertyNameHelp", {
                            defaultValue:
                              "The exact name of the property containing the classification code or identifier.",
                          })}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  {mapPropertyNameError && (
                    <p className="text-destructive text-xs">
                      {mapPropertyNameError}
                    </p>
                  )}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setIsMapFromModelDialogOpen(false)}
                disabled={isMapLoading}
              >
                {t("buttons.cancel")}
              </Button>
              <Button onClick={handleMapFromModel} disabled={isMapLoading}>
                {isMapLoading ? (
                  <>
                    <svg
                      className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                    >
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      ></circle>
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                      ></path>
                    </svg>
                    {t("buttons.loading")}
                  </>
                ) : (
                  t("buttons.apply")
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Edit Classification Dialog */}
      {currentClassificationForEdit && (
        <Dialog
          open={isEditDialogOpen}
          onOpenChange={(isOpen) => {
            setIsEditDialogOpen(isOpen);
            if (!isOpen) setCurrentClassificationForEdit(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                Edit Classification: {currentClassificationForEdit.code}
              </DialogTitle>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-code" className="text-right">
                  Code
                </Label>
                <Input
                  id="edit-code"
                  value={currentClassificationForEdit.code}
                  readOnly
                  className="col-span-3 bg-muted"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-name" className="text-right">
                  Name
                </Label>
                <Input
                  id="edit-name"
                  value={currentClassificationForEdit.name}
                  onChange={(e) =>
                    setCurrentClassificationForEdit({
                      ...currentClassificationForEdit,
                      name: e.target.value,
                    })
                  }
                  placeholder="e.g. Aussenwände"
                  className="col-span-3"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-color" className="text-right">
                  Color
                </Label>
                <div className="flex col-span-3 gap-2">
                  <Input
                    id="edit-color"
                    type="color"
                    value={currentClassificationForEdit.color}
                    onChange={(e) =>
                      setCurrentClassificationForEdit({
                        ...currentClassificationForEdit,
                        color: e.target.value,
                      })
                    }
                    className="w-full p-1 h-9"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setIsEditDialogOpen(false);
                  setCurrentClassificationForEdit(null);
                }}
              >
                {t("buttons.cancel")}
              </Button>
              <Button onClick={handleUpdateClassification}>
                {t("buttons.saveChanges")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {selectedElements.length > 0 && (
        <div className="mt-4 space-y-2 border-t pt-4">
          {highlightedClassificationCode ? (
            <>
              <Button className="w-full" onClick={handleAssignSelected}>
                {t("buttons.assignSelected")}
              </Button>
              <Button
                className="w-full"
                variant="outline"
                onClick={handleUnassignSelected}
              >
                {t("buttons.removeSelected")}
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("messages.highlightToAssign")}
            </p>
          )}
          <Button
            className="w-full"
            variant="outline"
            onClick={handleClearSelected}
          >
            {t("buttons.clearFromAll")}
          </Button>
        </div>
      )}
      {sortedClassificationEntries.length === 0 ? (
        <div className="text-center py-8 flex-grow flex flex-col items-center justify-center">
          {searchQuery ? (
            <p className="text-base font-medium text-foreground/80">
              {t("classifications.noSearchResults")}
            </p>
          ) : (
            <>
              <div className="flex justify-center mb-4">
                <Cuboid className="h-12 w-12 text-foreground/30" />
              </div>
              <p className="text-base font-medium text-foreground/80 mb-2">
                {t("noClassificationsAdded")}
              </p>
              <p className="text-sm text-foreground/60 mb-4">
                {t("addClassification")}
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button disabled={isAnyUniclassLoading}>
                      {isAnyUniclassLoading ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          {t("buttons.loading")}
                        </>
                      ) : (
                        <>
                          {t("buttons.uniclass2015")}
                          <ChevronDown className="ml-2 h-4 w-4" />
                        </>
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="max-h-80 overflow-y-auto min-w-[16rem]">
                    {renderUniclassMenuItems()}
                  </DropdownMenuContent>
                </DropdownMenu>
                {isLoadingEBKPH ? (
                  <Button disabled>{t("buttons.loadingEbkph")}</Button>
                ) : errorLoadingEBKPH ? (
                  <Button variant="destructive" disabled>
                    {t("buttons.ebkphError", { message: errorLoadingEBKPH })}
                  </Button>
                ) : defaultEBKPH.length > 0 ? (
                  <Button
                    onClick={handleAddAlleBKPH}
                    disabled={areAlleBKPHAdded()}
                  >
                    {t("buttons.loadEbkph", { count: defaultEBKPH.length })}
                  </Button>
                ) : (
                  <Button disabled>{t("buttons.noEbkphFound")}</Button>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex-grow overflow-hidden bg-card shadow-sm rounded-lg flex flex-col min-h-0 border border-border">
          <div className="shrink-0 border-b border-border p-2">
            <Table className="w-full">
              <TableHeader>
                <TableRow className="flex">
                  <TableHead
                    style={{ width: "33%" }}
                    className="py-1.5 px-2 text-xs font-medium text-muted-foreground cursor-pointer hover:bg-muted/50 transition-colors"
                    onClick={() => requestSort("code")}
                  >
                    <div className="flex items-center">
                      {t("classifications.code")}
                      <SortIndicator
                        columnKey="code"
                        currentSortConfig={sortConfig}
                      />
                    </div>
                  </TableHead>
                  <TableHead
                    style={{ width: "38%" }}
                    className="py-1.5 px-2 text-xs font-medium text-muted-foreground cursor-pointer hover:bg-muted/50 transition-colors"
                    onClick={() => requestSort("name")}
                  >
                    <div className="flex items-center">
                      {t("classifications.name")}
                      <SortIndicator
                        columnKey="name"
                        currentSortConfig={sortConfig}
                      />
                    </div>
                  </TableHead>
                  <TableHead
                    style={{ width: "29%" }}
                    className="py-1.5 px-2 text-xs font-medium text-muted-foreground cursor-pointer hover:bg-muted/50 transition-colors text-center"
                    onClick={() => requestSort("elementsCount")}
                  >
                    <div className="flex items-center justify-center">
                      {t("classifications.elements")}
                      <SortIndicator
                        columnKey="elementsCount"
                        currentSortConfig={sortConfig}
                      />
                    </div>
                  </TableHead>
                </TableRow>
              </TableHeader>
            </Table>
          </div>
          <div
            className="flex-grow overflow-hidden relative"
            ref={listWrapperRef}
          >
            {listHeight > 0 && listWidth > 0 && (
              <List
                height={listHeight}
                width={listWidth}
                itemCount={sortedClassificationEntries.length}
                itemSize={48}
                className="w-full"
              >
                {ClassificationRow}
              </List>
            )}
            {highlightedClassificationCode &&
              classifications[highlightedClassificationCode] && (
                <div className="absolute bottom-4 right-4 flex flex-col items-end gap-2 z-10">
                  {isSpeedDialOpen && (
                    <>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="outline"
                              size="icon"
                              className="rounded-full w-10 h-10 shadow-lg bg-background hover:bg-muted"
                              onClick={() => {
                                const item =
                                  classifications[
                                  highlightedClassificationCode!
                                  ];
                                if (item) handleOpenEditDialog(item);
                                setIsSpeedDialOpen(false);
                              }}
                            >
                              <Edit className="w-4 h-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="left">
                            <p>{t("classifications.editClassification")}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="outline"
                              size="icon"
                              className="rounded-full w-10 h-10 shadow-lg text-destructive border-destructive hover:bg-destructive/10 hover:text-destructive bg-background"
                              onClick={() => {
                                setClassificationCodeToRemove(
                                  highlightedClassificationCode!
                                );
                                setIsConfirmRemoveOpen(true);
                                setIsSpeedDialOpen(false);
                              }}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="left">
                            <p>{t("classifications.removeClassification")}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </>
                  )}
                  <Button
                    variant="default"
                    size="icon"
                    className="rounded-full w-12 h-12 shadow-xl"
                    onClick={() => setIsSpeedDialOpen(!isSpeedDialOpen)}
                  >
                    {isSpeedDialOpen ? (
                      <X className="w-5 h-5" />
                    ) : (
                      <MoreHorizontal className="w-5 h-5" />
                    )}
                  </Button>
                </div>
              )}
          </div>
        </div>
      )}

      {showExportSection && (
        <div className="mt-auto pt-4 border-t space-y-3">
          <h4 className="text-md font-medium">
            {t("classifications.exportClassifiedModel")}
          </h4>
          {/* Metadata removed from inline — now handled in popup */}

          {exportableModels.length > 1 && (
            <div>
              <Label
                htmlFor="model-select-export"
                className="text-sm font-normal text-muted-foreground"
              >
                {t("classifications.selectModelToExport")}
              </Label>
              <Select
                value={selectedModelIdForExport}
                onValueChange={setSelectedModelIdForExport}
              >
                <SelectTrigger id="model-select-export" className="w-full mt-1">
                  <SelectValue placeholder="Select a model..." />
                </SelectTrigger>
                <SelectContent>
                  {exportableModels.map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      {model.name} (ID: {model.modelID})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {exportableModels.length === 1 && selectedModelIdForExport && (
            <div className="text-sm text-muted-foreground">
              {t("classifications.exportingModel")}{" "}
              <span className="font-medium text-foreground">
                {exportableModels.find((m) => m.id === selectedModelIdForExport)
                  ?.name || "Selected Model"}
              </span>
            </div>
          )}
          <Popover
            open={exportPopoverOpen}
            onOpenChange={(open) => {
              if (open) {
                setUserSelectedPreset(null);
                setShowAdvancedMeta(false);
                setExportFileName(
                  defaultExportFileName(selectedModelForExport?.name ?? "")
                );
                setExportError(null);
              }
              setExportPopoverOpen(open);
            }}
          >
            <PopoverTrigger asChild>
              <Button
                disabled={isExporting || !selectedModelIdForExport || exportPopoverOpen}
                style={{ visibility: exportPopoverOpen ? "hidden" : "visible" }}
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors duration-150 ease-in-out shadow hover:shadow-md flex items-center justify-center py-2.5"
              >
                <Download
                  className={`mr-2 h-5 w-5 ${isExporting ? "animate-spin" : ""}`}
                />
                <span className="text-base font-medium">
                  {isExporting
                    ? t("classifications.exporting")
                    : t("classifications.exportIFC")}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" align="end" className="w-80">
              <div className="space-y-3">
                <div>
                  <Label
                    htmlFor="export-file-name"
                    className="text-sm font-normal text-muted-foreground"
                  >
                    {t("classifications.exportFileName")}
                  </Label>
                  <Input
                    id="export-file-name"
                    value={exportFileName}
                    onChange={(e) => setExportFileName(e.target.value)}
                    disabled={isExporting}
                    spellCheck={false}
                    className="mt-1 h-8"
                  />
                </div>
                <div>
                  <Label className="text-sm font-normal text-muted-foreground">
                    {t("classifications.classificationSystem")}
                  </Label>
                  <Select
                    value={classificationPreset}
                    onValueChange={(val) => {
                      setUserSelectedPreset(val as ExportClassificationPreset);
                    }}
                  >
                    <SelectTrigger className="w-full mt-1 h-8 text-sm">
                      <SelectValue placeholder="Choose" />
                    </SelectTrigger>
                    <SelectContent>
                      {hasEBKPPreset && <SelectItem value="ebkp">eBKP-H</SelectItem>}
                      {hasECCC_BatPreset && <SelectItem value="eccc_bat">eCCC-Bat</SelectItem>}
                      {hasCFCPreset && <SelectItem value="cfc">CFC</SelectItem>}
                      {hasUniclassPreset && (
                        <SelectItem value="uniclass">Uniclass 2015</SelectItem>
                      )}
                      <SelectItem value="custom">Custom</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {classificationPreset !== "custom" && (
                  <div className="text-xs text-muted-foreground border rounded p-2">
                    {Object.entries(getPresetMeta(classificationPreset))
                      .filter(([, v]) => v !== undefined)
                      .map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-1">
                          <span className="capitalize">{k}</span>
                          <span className="text-right break-all">
                            {Array.isArray(v) ? v.join(", ") : String(v)}
                          </span>
                        </div>
                      ))}
                    <Button
                      variant="link"
                      size="sm"
                      className="px-0 mt-1"
                      onClick={() => {
                        setCustomMeta(getPresetMeta(classificationPreset));
                        setUserSelectedPreset("custom");
                        setShowAdvancedMeta(true);
                      }}
                    >
                      {t("classifications.editMetadata")}
                    </Button>
                  </div>
                )}

                {classificationPreset === "custom" && (
                  <div className="space-y-2">
                    {!showAdvancedMeta && (
                      <Button
                        variant="link"
                        size="sm"
                        className="px-0"
                        onClick={() => setShowAdvancedMeta(true)}
                      >
                        {t("classifications.showMetadataFields")}
                      </Button>
                    )}

                    {showAdvancedMeta && (
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          placeholder="Name"
                          value={customMeta.name ?? ""}
                          onChange={(e) => {
                            setUserSelectedPreset("custom");
                            setCustomMeta({ ...customMeta, name: e.target.value });
                          }}
                          className="col-span-2 h-8"
                        />
                        <Input
                          placeholder="Source"
                          value={customMeta.source ?? ""}
                          onChange={(e) => {
                            setUserSelectedPreset("custom");
                            setCustomMeta({ ...customMeta, source: e.target.value });
                          }}
                          className="col-span-2 h-8"
                        />
                        <Input
                          placeholder="Edition"
                          value={customMeta.edition ?? ""}
                          onChange={(e) => {
                            setUserSelectedPreset("custom");
                            setCustomMeta({ ...customMeta, edition: e.target.value });
                          }}
                          className="h-8"
                        />
                        <Input
                          type="date"
                          title={t("classifications.editionDate")}
                          aria-label={t("classifications.editionDate")}
                          value={customMeta.editionDate ?? ""}
                          onChange={(e) => {
                            setUserSelectedPreset("custom");
                            setCustomMeta({ ...customMeta, editionDate: e.target.value });
                          }}
                          className="h-8"
                        />
                      </div>
                    )}
                  </div>
                )}

                {exportError && (
                  <p role="alert" className="text-sm text-destructive break-words">
                    {exportError}
                  </p>
                )}

                <Button
                  size="sm"
                  disabled={isExporting}
                  className="w-full mt-2"
                  onClick={async () => {
                    if (await handleExportIFC()) setExportPopoverOpen(false);
                  }}
                >
                  {isExporting ? t("classifications.exporting") : t("classifications.export")}
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      )}
      {classificationCodeToRemove && (
        <Dialog
          open={isConfirmRemoveOpen}
          onOpenChange={setIsConfirmRemoveOpen}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <div className="flex items-center space-x-2">
                <AlertTriangle className="h-6 w-6 text-destructive" />
                <DialogTitle className="text-lg font-medium">
                  {t("classifications.confirmRemoval")}
                </DialogTitle>
              </div>
            </DialogHeader>
            <DialogDescription className="mt-2 text-sm text-muted-foreground">
              <Trans
                t={t}
                i18nKey="classifications.confirmRemoveMessage"
                values={{ code: classificationCodeToRemove }}
                components={{ code: <span className="font-semibold text-foreground" /> }}
              />
            </DialogDescription>
            <DialogFooter className="mt-6 sm:justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setIsConfirmRemoveOpen(false)}
                className="sm:w-auto w-full"
              >
                {t("buttons.cancel")}
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  removeClassification(classificationCodeToRemove!);
                  setIsConfirmRemoveOpen(false);
                  setClassificationCodeToRemove(null);
                }}
                className="sm:w-auto w-full"
              >
                {t("classifications.removeClassification")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {isConfirmRemoveAllOpen && (
        <Dialog
          open={isConfirmRemoveAllOpen}
          onOpenChange={setIsConfirmRemoveAllOpen}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <div className="flex items-center space-x-2">
                <AlertTriangle className="h-6 w-6 text-destructive" />
                <DialogTitle className="text-lg font-medium">
                  {t("classifications.confirmRemoval")}
                </DialogTitle>
              </div>
            </DialogHeader>
            <DialogDescription className="mt-2 text-sm text-muted-foreground">
              {t("classifications.confirmRemoveAllMessage")}
            </DialogDescription>
            <DialogFooter className="mt-6 sm:justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setIsConfirmRemoveAllOpen(false)}
                className="sm:w-auto w-full"
              >
                {t("buttons.cancel")}
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  handleRemoveAllClassifications();
                  setIsConfirmRemoveAllOpen(false);
                }}
                className="sm:w-auto w-full"
              >
                {t("buttons.removeAll")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {/* Input for file import, remains hidden and functional */}
      <input
        type="file"
        accept="application/json"
        ref={fileInputRef}
        onChange={handleImportJson}
        className="hidden"
      />
      <input
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        ref={excelInputRef}
        onChange={handleImportExcel}
        className="hidden"
      />
      {/* ──────────────────────────  Export Metadata Dialog  ───────────────────────── */}
      {/* This dialog is now replaced by the Popover in the export section */}
    </div>
  );
}
