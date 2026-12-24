"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  useDeferredValue,
} from "react";
import {
  useIFCContext,
  SpatialStructureNode,
  LoadedModelData,
  SelectedElementInfo,
} from "@/context/ifc-context";
import {
  ChevronRight,
  ChevronDown,
  Building,
  Landmark,
  Layers as LayersIcon,
  Cuboid,
  HelpCircle,
  FileText,
  XCircle,
  Eye,
  EyeOff,
  AlertTriangle,
  ExternalLink,
  MousePointer2,
  Settings,
  Palette,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { ElementSet } from "@/lib/element-set";
import { isModelClosedError, type IfcParser } from "@/services/ifc-parser-client";
import type { ModelMaterial } from "@/services/material-index";
import type { ClassIndex } from "@/services/type-index";
import { descendantIds, visibleTreeRows, type TreeRow } from "@/lib/tree-rows";
import {
  filterMaterials,
  materialInstanceNodeKey,
  materialNodeKey,
  visibleMaterialRows,
  type MaterialTreeRow,
} from "@/lib/material-tree";
import {
  classNodeKey,
  filterClassIndex,
  formatInstanceLabel,
  instanceNodeKey,
  typeGroupKey,
  uncachedInstanceIdsInRange,
  visibleTypeRows,
  type TypeTreeRow,
} from "@/lib/type-tree";
import { FixedSizeList, type ListChildComponentProps } from "react-window";
import { useSchemaPreview } from "@/lib/useSchemaPreview";
import type { TFunction } from "i18next";
import { useTranslation, Trans } from "react-i18next";
import { SchemaReader } from "./schema-reader";

// View modes for the model explorer
type ViewMode = 'spatial' | 'types' | 'materials';

// Helper function to generate a unique key for a node
const getNodeKey = (
  node: SpatialStructureNode,
  modelID: number | null | undefined,
  isRootModel: boolean = false,
) => {
  if (isRootModel && modelID !== null && modelID !== undefined) {
    return `model-root-${modelID}`;
  }
  if (modelID === null || modelID === undefined)
    return `node-${node.expressID}`;
  return `${modelID}-${node.expressID}`;
};

interface PathFindingResult {
  pathKeys: string[];
  storeyKey: string | null;
  selectedNodeKey: string | null;
}

interface TreeNodeProps {
  node: SpatialStructureNode;
  level: number;
  onSelectNode: (selection: SelectedElementInfo) => void;
  selectedElementInfo: SelectedElementInfo | null;
  isRootModelNode?: boolean;
  modelFileInfo?: { id: string; name: string; modelID: number | null };
  onAttemptRemoveModel?: (modelId: string, modelName: string) => void;
  expandedNodeKeys: Set<string>;
  toggleNodeExpansion: (nodeKey: string) => void;
  t: TFunction;
  searchQuery: string;
}

const TreeNode: React.FC<TreeNodeProps> = ({
  node,
  level,
  onSelectNode,
  selectedElementInfo,
  isRootModelNode = false,
  modelFileInfo = { id: "unknown", name: "Model", modelID: null },
  onAttemptRemoveModel,
  expandedNodeKeys,
  toggleNodeExpansion,
  t,
  searchQuery,
}) => {
  const {
    getNaturalIfcClassName,
    toggleModelVisibility,
    hiddenModelIds,
    hideElements,
    showElements,
    userHiddenElements,
  } = useIFCContext();
  const { i18n } = useTranslation();
  const lang = i18n.language === "de" ? "de" : "en";

  const [tooltipOpen, setTooltipOpen] = useState(false);
  const [schemaReaderOpen, setSchemaReaderOpen] = useState(false);

  const currentModelIDForNode = isRootModelNode
    ? modelFileInfo.modelID
    : (modelFileInfo?.modelID ?? null);
  const nodeKey = getNodeKey(node, currentModelIDForNode, isRootModelNode);
  const isExpanded = expandedNodeKeys.has(nodeKey);

  const isModelHidden = isRootModelNode
    ? hiddenModelIds.includes(modelFileInfo.id)
    : false;

  const storeyDescendantIds = useMemo(() => {
    if (node.type.includes("STOREY")) {
      return descendantIds(node);
    }
    return [] as number[];
  }, [node]);

  const isStoreyHidden = useMemo(() => {
    if (!node.type.includes("STOREY") || modelFileInfo.modelID === null)
      return false;
    if (userHiddenElements.length < storeyDescendantIds.length) return false;
    const hidden = new ElementSet(userHiddenElements).idsIn(modelFileInfo.modelID);
    return storeyDescendantIds.every((id) => hidden.has(id));
  }, [
    userHiddenElements,
    storeyDescendantIds,
    node.type,
    modelFileInfo.modelID,
  ]);

  const getIcon = (type: string) => {
    if (isRootModelNode)
      return <FileText className="w-4 h-4 mr-2 text-sky-500" />;
    if (type.includes("PROJECT"))
      return <Landmark className="w-4 h-4 mr-2 text-purple-500" />;
    if (type.includes("SITE"))
      return <Landmark className="w-4 h-4 mr-2 text-orange-500" />;
    if (type.includes("BUILDING"))
      return <Building className="w-4 h-4 mr-2 text-blue-500" />;
    if (type.includes("STOREY"))
      return <LayersIcon className="w-4 h-4 mr-2 text-green-500" />;
    if (
      type.includes("ELEMENT") ||
      type.includes("PROXY") ||
      type.includes("WALL") ||
      type.includes("SLAB") ||
      type.includes("BEAM") ||
      type.includes("COLUMN") ||
      type.includes("SPACE")
    ) {
      return <Cuboid className="w-4 h-4 mr-2 text-gray-500" />;
    }
    return <HelpCircle className="w-4 h-4 mr-2 text-gray-400" />;
  };

  // No separate expand handler needed - clicking anywhere on the row handles both expand and select

  const handleSelect = () => {
    if (isRootModelNode || modelFileInfo.modelID === null) return;

    const nodeTypeUpper = node.type.toUpperCase();
    const isSelectableElement = (
      nodeTypeUpper.includes("ELEMENT") ||
      nodeTypeUpper.includes("PROXY") ||
      node.children.length === 0 ||
      nodeTypeUpper.includes("SPACE") ||
      nodeTypeUpper.includes("STOREY") ||
      nodeTypeUpper.includes("BUILDING") ||
      nodeTypeUpper.includes("SITE") ||
      nodeTypeUpper.includes("PROJECT")
    );

    const hasChildren = node.children && node.children.length > 0;
    const isCurrentlySelected = (
      selectedElementInfo?.modelID === modelFileInfo.modelID &&
      selectedElementInfo?.expressID === node.expressID
    );

    if (hasChildren) {
      // For elements with children: Smart interaction
      if (isCurrentlySelected && isExpanded) {
        // If already selected and expanded, just collapse (don't re-select)
        toggleNodeExpansion(nodeKey);
      } else {
        // If not selected or not expanded, expand AND select
        if (!isExpanded) {
          toggleNodeExpansion(nodeKey);
        }
        if (isSelectableElement) {
          onSelectNode({
            modelID: modelFileInfo.modelID,
            expressID: node.expressID,
          });
        }
      }
    } else {
      // For leaf elements: Just select
      if (isSelectableElement) {
        onSelectNode({
          modelID: modelFileInfo.modelID,
          expressID: node.expressID,
        });
      }
    }
  };

  const handleRemoveClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onAttemptRemoveModel && modelFileInfo) {
      onAttemptRemoveModel(modelFileInfo.id, modelFileInfo.name);
    }
  };

  const handleToggleModelVisibility = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (modelFileInfo) {
      toggleModelVisibility(modelFileInfo.id);
    }
  };

  const handleToggleStoreyVisibility = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (modelFileInfo.modelID === null || !node.type.includes("STOREY")) return;

    const elements = storeyDescendantIds.map((id) => ({
      modelID: modelFileInfo.modelID as number,
      expressID: id,
    }));

    if (isStoreyHidden) {
      showElements(elements);
    } else {
      hideElements(elements);
    }
  };

  const originalIfcType = node.type;
  const naturalNameResult = getNaturalIfcClassName(originalIfcType, lang);
  const naturalIfcName = naturalNameResult?.name ?? "";
  const schemaUrl = naturalNameResult?.schemaUrl ?? "";
  const { preview: schemaPreview, loading: schemaLoading, error: schemaError } = useSchemaPreview(
    tooltipOpen || schemaReaderOpen ? schemaUrl : undefined,
  );

  const openSchemaReader = () => {
    if (schemaUrl) {
      setSchemaReaderOpen(true);
    }
  };

  const displayName = isRootModelNode
    ? modelFileInfo.name
    : node.Name || naturalIfcName || `ID: ${node.expressID}`;

  const lowerQuery = searchQuery.toLowerCase();
  const matchesSearch =
    searchQuery &&
    (displayName.toLowerCase().includes(lowerQuery) ||
      originalIfcType.toLowerCase().includes(lowerQuery) ||
      String(node.expressID).includes(lowerQuery));

  let tooltipPrimaryContent = isRootModelNode
    ? modelFileInfo.name
    : `${naturalIfcName}${node.Name ? ` - ${node.Name}` : ""}`;

  const isSelected =
    !isRootModelNode &&
    modelFileInfo.modelID !== null &&
    selectedElementInfo?.modelID === modelFileInfo.modelID &&
    selectedElementInfo?.expressID === node.expressID;

  return (
    <>
      <div
        className={cn(
          "flex items-center py-1.5 px-2 rounded-md hover:bg-accent group transition-colors",
          isSelected && "bg-accent text-accent-foreground font-semibold",
          !isSelected && matchesSearch && "bg-primary/10",
          isRootModelNode ? "cursor-default" : "cursor-pointer",
          // Add subtle visual indicator for selectable spatial structure elements
          !isRootModelNode && (
            node.type.includes("PROJECT") ||
            node.type.includes("SITE") ||
            node.type.includes("BUILDING") ||
            node.type.includes("STOREY")
          ) && "hover:bg-accent/70",
        )}
        style={{
          paddingLeft: `${level * 1.25 + (isRootModelNode ? 0.25 : 0.5)}rem`,
        }}
        onClick={handleSelect}
      >
        {node.children && node.children.length > 0 ? (
          <div className="w-6 h-6 mr-1 flex items-center justify-center">
            {isExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </div>
        ) : (
          <span className="w-6 h-6 mr-1"></span>
        )}
        {getIcon(originalIfcType)}
        <TooltipProvider delayDuration={300}>
          <Tooltip open={tooltipOpen} onOpenChange={setTooltipOpen}>
            <TooltipTrigger asChild>
              <span className="truncate flex-grow">{displayName}</span>
            </TooltipTrigger>
            <TooltipContent
              side="right"
              align="start"
              className="flex flex-col gap-1 max-w-sm"
            >
              <p>{tooltipPrimaryContent}</p>
              {!isRootModelNode && (
                <p className="text-xs text-muted-foreground">
                  (IFC Class: {originalIfcType})
                </p>
              )}
              {node.expressID !== undefined && (
                <p className="text-xs text-muted-foreground">
                  Express ID: {node.expressID}
                </p>
              )}
              {!isRootModelNode && schemaUrl && (
                <>
                  {schemaLoading && (
                    <p className="text-xs text-muted-foreground pt-1 border-t border-border/30">
                      Loading schema preview...
                    </p>
                  )}
                  {schemaError && (
                    <p className="text-xs text-red-400 pt-1 border-t border-border/30">
                      {schemaError}
                    </p>
                  )}
                  {schemaPreview && !schemaLoading && !schemaError && (
                    <div className="text-xs text-muted-foreground pt-1 border-t border-border/30 space-y-1">
                      {schemaPreview.map((paragraph, index) => (
                        <p key={index}>{paragraph}</p>
                      ))}
                      <div
                        className="mt-2 p-2 bg-primary/5 rounded border border-primary/20 cursor-pointer hover:bg-primary/10 transition-colors"
                        onClick={openSchemaReader}
                      >
                        <div className="flex items-center gap-1 text-primary text-xs font-medium">
                          <MousePointer2 className="w-3 h-3" />
                          Click to explore full documentation
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="flex gap-1 mt-1">
                    <a
                      href={schemaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-xs text-blue-500 hover:text-blue-400 hover:underline flex items-center gap-1"
                    >
                      {t('viewSchema')} <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </>
              )}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        {!node.children?.length && <div className="w-4 mr-1 flex-shrink-0" />}
        {isRootModelNode && (
          <Button
            variant="ghost"
            size="icon"
            className="w-6 h-6 ml-1 opacity-0 group-hover:opacity-100 transition-opacity"
            title={isModelHidden ? t('modelViewer.showModel', { name: modelFileInfo.name }) : t('modelViewer.hideModel', { name: modelFileInfo.name })}
            onClick={handleToggleModelVisibility}
          >
            {isModelHidden ? (
              <EyeOff className="w-4 h-4" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
          </Button>
        )}
        {isRootModelNode && onAttemptRemoveModel && (
          <Button
            variant="ghost"
            size="icon"
            className="w-6 h-6 ml-1 opacity-0 group-hover:opacity-100 transition-opacity"
            title={t('modelViewer.removeModel', { name: modelFileInfo.name })}
            onClick={handleRemoveClick}
          >
            <XCircle className="w-4 h-4 text-destructive" />
          </Button>
        )}
        {!isRootModelNode && node.type.includes("STOREY") && (
          <Button
            variant="ghost"
            size="icon"
            className="w-6 h-6 ml-1 opacity-0 group-hover:opacity-100 transition-opacity"
            title={isStoreyHidden ? t('modelViewer.showStorey') : t('modelViewer.hideStorey')}
            onClick={handleToggleStoreyVisibility}
          >
            {isStoreyHidden ? (
              <EyeOff className="w-4 h-4" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
          </Button>
        )}
      </div>

      {schemaReaderOpen && (
        <SchemaReader
          isOpen
          onClose={() => setSchemaReaderOpen(false)}
          schemaUrl={schemaUrl}
          ifcClassName={naturalIfcName || originalIfcType}
          initialPreview={schemaPreview || undefined}
        />
      )}
    </>
  );
};

const TREE_ROW_HEIGHT = 36;

type ModelFileInfo = NonNullable<TreeNodeProps["modelFileInfo"]>;

type SpatialRow = TreeRow<SpatialStructureNode> & { model: ModelFileInfo };

type SpatialRowData = Omit<
  TreeNodeProps,
  "node" | "level" | "isRootModelNode" | "modelFileInfo"
> & { rows: SpatialRow[] };

function SpatialTreeRow({ index, style, data }: ListChildComponentProps<SpatialRowData>) {
  const { rows, ...props } = data;
  const { node, level, model } = rows[index];
  return (
    <div style={style}>
      <TreeNode
        {...props}
        node={node}
        level={level}
        isRootModelNode={level === 0}
        modelFileInfo={model}
      />
    </div>
  );
}

/** Mounts only the rows in view: a storey can hold tens of thousands. */
function SpatialTreeList({
  scrollToKey,
  ...data
}: SpatialRowData & { scrollToKey: string | null }) {
  const { rows } = data;
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<FixedSizeList<SpatialRowData>>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => setHeight(container.clientHeight));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const lastScrolledKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!scrollToKey) {
      lastScrolledKeyRef.current = null;
      return;
    }
    if (lastScrolledKeyRef.current === scrollToKey) return;
    const index = rows.findIndex((row) => row.key === scrollToKey);
    if (index >= 0) {
      listRef.current?.scrollToItem(index, "center");
      lastScrolledKeyRef.current = scrollToKey;
    }
  }, [scrollToKey, rows]);

  return (
    <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden">
      <FixedSizeList
        ref={listRef}
        width="100%"
        height={height}
        itemCount={rows.length}
        itemSize={TREE_ROW_HEIGHT}
        itemKey={(index, { rows }) => rows[index].key}
        itemData={data}
      >
        {SpatialTreeRow}
      </FixedSizeList>
    </div>
  );
}

type TypesRowData = {
  rows: TypeTreeRow[];
  parser: IfcParser;
  namesVersion: number;
  selectedElement: SelectedElementInfo | null;
  selectElement: (selection: SelectedElementInfo) => void;
  toggleNodeExpansion: (key: string) => void;
  getNaturalIfcClassName: (type: string, lang?: "de" | "en") => { name: string; schemaUrl?: string } | null;
  hiddenModelIds: string[];
  toggleModelVisibility: (modelId: string) => void;
  onAttemptRemoveModel: (modelId: string, modelName: string) => void;
  t: TFunction;
  lang: string;
};

function TypesTreeRow({ index, style, data }: ListChildComponentProps<TypesRowData>) {
  const {
    rows,
    parser,
    selectedElement,
    selectElement,
    toggleNodeExpansion,
    getNaturalIfcClassName,
    hiddenModelIds,
    toggleModelVisibility,
    onAttemptRemoveModel,
    t,
    lang,
  } = data;
  const row = rows[index];

  if (row.kind === "loading") {
    const label = t("modelLoadingStructure", { name: row.modelName });
    return (
      <div style={style} className="px-2 flex items-center gap-2 text-sm text-foreground/80" title={label}>
        <span className="animate-pulse block w-2 h-2 bg-foreground/40 rounded-full shrink-0"></span>
        <span className="truncate font-medium">{label}</span>
      </div>
    );
  }

  if (row.kind === "model") {
    const isModelHidden = hiddenModelIds.includes(row.modelId);
    return (
      <div style={style}>
        <div
          className="flex items-center h-full px-2 rounded-md hover:bg-accent group cursor-default"
          style={{ paddingLeft: "0.25rem" }}
        >
          <FileText className="w-4 h-4 mr-2 text-sky-500 shrink-0" />
          <span className="truncate flex-grow font-medium" title={row.modelName}>
            {row.modelName}
          </span>
          <Badge variant="outline" className="ml-2 shrink-0">
            {row.totalCount}
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            className="w-6 h-6 ml-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
            title={
              isModelHidden
                ? t("modelViewer.showModel", { name: row.modelName })
                : t("modelViewer.hideModel", { name: row.modelName })
            }
            onClick={(e) => {
              e.stopPropagation();
              toggleModelVisibility(row.modelId);
            }}
          >
            {isModelHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="w-6 h-6 ml-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
            title={t("modelViewer.removeModel", { name: row.modelName })}
            onClick={(e) => {
              e.stopPropagation();
              onAttemptRemoveModel(row.modelId, row.modelName);
            }}
          >
            <XCircle className="w-4 h-4 text-destructive" />
          </Button>
        </div>
      </div>
    );
  }

  if (row.kind === "class") {
    const naturalName =
      getNaturalIfcClassName(row.className, lang as "de" | "en")?.name || row.className;
    return (
      <div style={style}>
        <div
          className="flex items-center h-full px-2 rounded-md hover:bg-accent group cursor-pointer"
          style={{ paddingLeft: "1rem" }}
          onClick={() => toggleNodeExpansion(row.key)}
          title={naturalName}
        >
          <div className="w-6 h-6 mr-1 flex items-center justify-center shrink-0">
            {row.isExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </div>
          <Cuboid className="w-4 h-4 mr-2 text-blue-500 shrink-0" />
          <span className="truncate flex-grow">{naturalName}</span>
          <Badge variant="secondary" className="ml-2 shrink-0">
            {row.totalCount}
          </Badge>
        </div>
      </div>
    );
  }

  if (row.kind === "type") {
    const typeLabel =
      row.typeGroup.typeName ||
      t("modelViewer.types.noTypeGroup", { defaultValue: "(No Type)" });
    const selectableTypeId =
      typeof row.typeGroup.typeId === "number" ? row.typeGroup.typeId : null;
    const isSelected =
      selectableTypeId !== null &&
      selectedElement?.modelID === row.modelID &&
      selectedElement?.expressID === selectableTypeId;
    return (
      <div style={style}>
        <div
          className={cn(
            "flex items-center h-full px-2 rounded-md hover:bg-accent group cursor-pointer",
            isSelected && "bg-accent text-accent-foreground font-semibold",
          )}
          style={{ paddingLeft: "2.5rem" }}
          onClick={() => {
            if (selectableTypeId !== null) {
              selectElement({ modelID: row.modelID, expressID: selectableTypeId });
            } else {
              toggleNodeExpansion(row.key);
            }
          }}
          title={typeLabel}
        >
          <button
            type="button"
            className="w-6 h-6 mr-1 flex items-center justify-center shrink-0 rounded hover:bg-muted/80"
            onClick={(e) => {
              e.stopPropagation();
              toggleNodeExpansion(row.key);
            }}
            aria-expanded={row.isExpanded}
          >
            {row.isExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>
          <LayersIcon className="w-4 h-4 mr-2 text-green-500 shrink-0" />
          <span className="truncate flex-grow">{typeLabel}</span>
          <Badge variant="secondary" className="ml-2 shrink-0">
            {row.typeGroup.instances.length}
          </Badge>
        </div>
      </div>
    );
  }

  const isSelected =
    selectedElement?.modelID === row.modelID &&
    selectedElement?.expressID === row.expressID;
  const label = formatInstanceLabel(
    row.expressID,
    parser.cachedElementName(row.modelID, row.expressID),
  );
  const tooltipText =
    label.kind === "named" ? `${label.name} ${label.stepId}` : label.text;

  return (
    <div style={style}>
      <div
        className={cn(
          "flex items-center h-full px-2 rounded-md hover:bg-accent group cursor-pointer",
          isSelected && "bg-accent text-accent-foreground font-semibold",
        )}
        style={{ paddingLeft: "4rem" }}
        onClick={() => selectElement({ modelID: row.modelID, expressID: row.expressID })}
        title={tooltipText}
      >
        <span className="w-6 h-6 mr-1 shrink-0"></span>
        <Cuboid className="w-4 h-4 mr-2 text-gray-500 shrink-0" />
        <span className="truncate flex-grow">
          {label.kind === "named" ? (
            <>
              {label.name}{" "}
              <span className="text-muted-foreground font-normal">
                {label.stepId}
              </span>
            </>
          ) : (
            label.text
          )}
        </span>
      </div>
    </div>
  );
}

/** Virtualizes the Types tree so expanding a 30k-instance type group mounts only visible rows. */
function TypesTreeList({
  scrollToKey,
  onVisibleRangeChange,
  ...data
}: TypesRowData & {
  scrollToKey: string | null;
  onVisibleRangeChange: (start: number, stop: number) => void;
}) {
  const { rows } = data;
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<FixedSizeList<TypesRowData>>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => setHeight(container.clientHeight));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const lastScrolledKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!scrollToKey) {
      lastScrolledKeyRef.current = null;
      return;
    }
    if (lastScrolledKeyRef.current === scrollToKey) return;
    const index = rows.findIndex((row) => row.key === scrollToKey);
    if (index >= 0) {
      listRef.current?.scrollToItem(index, "center");
      lastScrolledKeyRef.current = scrollToKey;
    }
  }, [scrollToKey, rows]);

  return (
    <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden text-xs">
      <FixedSizeList
        ref={listRef}
        width="100%"
        height={height}
        itemCount={rows.length}
        itemSize={TREE_ROW_HEIGHT}
        itemKey={(index, { rows }) => rows[index].key}
        itemData={data}
        onItemsRendered={({ visibleStartIndex, visibleStopIndex }) =>
          onVisibleRangeChange(visibleStartIndex, visibleStopIndex)
        }
      >
        {TypesTreeRow}
      </FixedSizeList>
    </div>
  );
}

// TypesTreePanel component for the types view
interface TypesTreePanelProps {
  loadedModels: LoadedModelData[];
  parser: IfcParser;
  selectElement: (selection: SelectedElementInfo) => void;
  selectedElement: SelectedElementInfo | null;
  getNaturalIfcClassName: (type: string, lang?: "de" | "en") => { name: string; schemaUrl?: string } | null;
  hiddenModelIds: string[];
  toggleModelVisibility: (modelId: string) => void;
  onAttemptRemoveModel: (modelId: string, modelName: string) => void;
  searchQuery: string;
  expandedNodeKeys: Set<string>;
  toggleNodeExpansion: (key: string) => void;
  expandNodeKeys: (keys: Iterable<string>) => void;
  selectedNodeKeyForScroll: string | null;
  setSelectedNodeKeyForScroll: (key: string | null) => void;
  isUserBrowsingTree: boolean;
  isNewSelection: (current: SelectedElementInfo | null, previous: SelectedElementInfo | null) => boolean;
  setLastSelectedElement: (element: SelectedElementInfo | null) => void;
  t: TFunction;
  lang: string;
}

function TypesTreePanel({
  loadedModels,
  parser,
  selectElement,
  selectedElement,
  getNaturalIfcClassName,
  hiddenModelIds,
  toggleModelVisibility,
  onAttemptRemoveModel,
  searchQuery,
  expandedNodeKeys,
  toggleNodeExpansion,
  expandNodeKeys,
  selectedNodeKeyForScroll,
  setSelectedNodeKeyForScroll,
  isUserBrowsingTree,
  isNewSelection,
  setLastSelectedElement,
  t,
  lang,
}: TypesTreePanelProps) {
  // Power user mode state with localStorage persistence
  const [showClassesWithoutTypes, setShowClassesWithoutTypes] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('typesViewPowerUser');
      return saved === 'true';
    }
    return false;
  });

  useEffect(() => {
    localStorage.setItem('typesViewPowerUser', showClassesWithoutTypes.toString());
  }, [showClassesWithoutTypes]);

  // Class indexes per model
  const [classIndexes, setClassIndexes] = useState<Map<number, ClassIndex>>(new Map());
  // Bumped when new names land in IfcParser's cache so visible rows re-render
  const [namesVersion, setNamesVersion] = useState(0);

  const activeModelIds = useMemo(
    () =>
      new Set(
        loadedModels
          .map((m) => m.modelID)
          .filter((id): id is number => id !== null),
      ),
    [loadedModels],
  );
  const activeModelIdsRef = useRef(activeModelIds);
  const inFlightNamesRef = useRef<Map<number, Set<number>>>(new Map());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeModelIdsRef.current = activeModelIds;
    for (const modelID of Array.from(inFlightNamesRef.current.keys())) {
      if (!activeModelIds.has(modelID)) {
        inFlightNamesRef.current.delete(modelID);
      }
    }
  }, [activeModelIds]);

  useEffect(() => {
    let cancelled = false;
    const readIndexes = async () => {
      const indexes = new Map<number, ClassIndex>();
      for (const { modelID } of loadedModels) {
        if (modelID === null) continue;
        try {
          indexes.set(modelID, await parser.classIndex(modelID));
        } catch (error) {
          if (!isModelClosedError(error)) {
            console.error(`Error reading the types of model ${modelID}:`, error);
          }
        }
      }
      if (!cancelled) setClassIndexes(indexes);
    };
    readIndexes();
    return () => {
      cancelled = true;
    };
  }, [loadedModels, parser]);

  // Filter classes based on search query (including type names) and power user mode
  const filteredModels = useMemo(() => {
    return loadedModels.map((model) => {
      const rawClassIndex =
        model.modelID !== null ? classIndexes.get(model.modelID) ?? null : null;
      if (!rawClassIndex) {
        return {
          id: model.id,
          name: model.name,
          modelID: model.modelID,
          classIndex: null,
          matchedByTypeClassNames: new Set<string>(),
        };
      }
      const filtered = filterClassIndex(
        rawClassIndex,
        searchQuery,
        showClassesWithoutTypes,
        (className) => getNaturalIfcClassName(className, lang as "de" | "en")?.name || "",
      );

      return {
        id: model.id,
        name: model.name,
        modelID: model.modelID,
        classIndex: filtered.classIndex,
        matchedByTypeClassNames: filtered.matchedByTypeClassNames,
      };
    });
  }, [loadedModels, classIndexes, searchQuery, getNaturalIfcClassName, lang, showClassesWithoutTypes]);

  // Auto-expand classes matched by type name once per search query so the user can still collapse them
  const lastAutoExpandQueryRef = useRef("");
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      lastAutoExpandQueryRef.current = "";
      return;
    }
    const keysToExpand: string[] = [];
    for (const { modelID, matchedByTypeClassNames } of filteredModels) {
      if (modelID === null) continue;
      for (const className of matchedByTypeClassNames) {
        keysToExpand.push(classNodeKey(modelID, className));
      }
    }
    if (keysToExpand.length === 0 || lastAutoExpandQueryRef.current === trimmed) {
      return;
    }
    lastAutoExpandQueryRef.current = trimmed;
    expandNodeKeys(keysToExpand);
  }, [searchQuery, filteredModels, expandNodeKeys]);

  const rows = useMemo(
    () => visibleTypeRows(filteredModels, expandedNodeKeys),
    [filteredModels, expandedNodeKeys],
  );
  const rowsRef = useRef(rows);
  const renderedRangeRef = useRef({ start: 0, stop: 0 });

  const requestNamesForRange = useCallback(
    (targetRows: readonly TypeTreeRow[], start: number, stop: number) => {
      const missingByModel = uncachedInstanceIdsInRange(
        targetRows,
        start,
        stop,
        (modelID, expressID) =>
          parser.cachedElementName(modelID, expressID) !== undefined ||
          Boolean(inFlightNamesRef.current.get(modelID)?.has(expressID)),
      );

      for (const [modelID, ids] of missingByModel) {
        if (!activeModelIdsRef.current.has(modelID)) continue;
        let inFlight = inFlightNamesRef.current.get(modelID);
        if (!inFlight) {
          inFlight = new Set();
          inFlightNamesRef.current.set(modelID, inFlight);
        }
        ids.forEach((id) => inFlight!.add(id));

        parser
          .elementNames(modelID, ids)
          .then((fetched) => {
            if (
              mountedRef.current &&
              activeModelIdsRef.current.has(modelID) &&
              fetched.size > 0
            ) {
              setNamesVersion((v) => v + 1);
            }
          })
          .catch(() => {
            // Model closed or unreadable; fallback label remains
          })
          .finally(() => {
            const current = inFlightNamesRef.current.get(modelID);
            if (!current) return;
            ids.forEach((id) => current.delete(id));
            if (current.size === 0) inFlightNamesRef.current.delete(modelID);
          });
      }
    },
    [parser],
  );

  useEffect(() => {
    rowsRef.current = rows;
    const { start, stop } = renderedRangeRef.current;
    requestNamesForRange(rows, start, stop);
  }, [rows, requestNamesForRange]);

  const handleVisibleRangeChange = useCallback(
    (start: number, stop: number) => {
      renderedRangeRef.current = { start, stop };
      requestNamesForRange(rowsRef.current, start, stop);
    },
    [requestNamesForRange],
  );

  // Find path to a type or instance in the types view
  const findPathToInstanceInTypes = useCallback((targetModelID: number, targetExpressID: number): string | null => {
    const classIndex = classIndexes.get(targetModelID);
    if (!classIndex) return null;

    for (const [className, classData] of classIndex) {
      for (const [typeId, typeGroup] of classData.typeGroups) {
        if (typeId === targetExpressID) {
          return typeGroupKey(targetModelID, className, typeId);
        }
        if (typeGroup.instances.includes(targetExpressID)) {
          return instanceNodeKey(targetModelID, targetExpressID);
        }
      }
    }

    return null;
  }, [classIndexes]);

  // Expand path to show a type or instance in the types view
  const expandPathToInstance = useCallback((targetModelID: number, targetExpressID: number) => {
    const classIndex = classIndexes.get(targetModelID);
    if (!classIndex) return;

    for (const [className, classData] of classIndex) {
      for (const [typeId, typeGroup] of classData.typeGroups) {
        if (typeId === targetExpressID) {
          expandNodeKeys([classNodeKey(targetModelID, className)]);
          return;
        }
        if (typeGroup.instances.includes(targetExpressID)) {
          expandNodeKeys([
            classNodeKey(targetModelID, className),
            typeGroupKey(targetModelID, className, typeId),
          ]);
          return;
        }
      }
    }
  }, [classIndexes, expandNodeKeys]);

  // Reveal a selection once, as soon as the types of its model are known. Doing it
  // again on every toggle would reopen what the user just collapsed.
  const revealedElementRef = useRef<SelectedElementInfo | null>(null);
  useEffect(() => {
    setLastSelectedElement(selectedElement);
    if (!selectedElement) {
      revealedElementRef.current = null;
      setSelectedNodeKeyForScroll(null);
      return;
    }
    const { modelID, expressID } = selectedElement;
    if (!isNewSelection(selectedElement, revealedElementRef.current) || !classIndexes.has(modelID)) return;
    revealedElementRef.current = selectedElement;

    expandPathToInstance(modelID, expressID);
    const instanceKey = findPathToInstanceInTypes(modelID, expressID);
    if (instanceKey && !isUserBrowsingTree) setSelectedNodeKeyForScroll(instanceKey);
  }, [selectedElement, classIndexes, expandPathToInstance, findPathToInstanceInTypes, setSelectedNodeKeyForScroll, isNewSelection, setLastSelectedElement, isUserBrowsingTree]);

  if (loadedModels.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center p-6">
          <div className="flex justify-center mb-4">
            <FileText className="h-8 w-8 text-foreground/30" />
          </div>
          <p className="text-base font-medium text-foreground/80 mb-2">
            {t("noModelsLoaded")}
          </p>
          <p className="text-sm text-foreground/60">
            {t("modelViewer.useLoadButton")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Power User Toggle Header */}
      <div className="px-2 py-1 border-b border-border/50 bg-muted/20 shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings className="w-3 h-3 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">
              {t('modelViewer.types.powerUser', { defaultValue: 'Power User' })}
            </span>
          </div>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={showClassesWithoutTypes}
                    onCheckedChange={setShowClassesWithoutTypes}
                    className="scale-75"
                  />
                </div>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-xs">
                <p className="text-xs">
                  {showClassesWithoutTypes
                    ? t('modelViewer.types.powerUserOn', { defaultValue: 'Showing all IFC classes including those without type definitions' })
                    : t('modelViewer.types.powerUserOff', { defaultValue: 'Hiding classes that only contain instances without type definitions' })
                  }
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>

      {rows.every((row) => row.kind === "model") && (
        <p className="p-3 text-sm text-foreground/60 shrink-0">
          {t(searchQuery.trim() ? "modelViewer.types.noMatches" : "modelViewer.types.noTypedClasses")}
        </p>
      )}

      <TypesTreeList
        rows={rows}
        parser={parser}
        namesVersion={namesVersion}
        selectedElement={selectedElement}
        selectElement={selectElement}
        toggleNodeExpansion={toggleNodeExpansion}
        getNaturalIfcClassName={getNaturalIfcClassName}
        hiddenModelIds={hiddenModelIds}
        toggleModelVisibility={toggleModelVisibility}
        onAttemptRemoveModel={onAttemptRemoveModel}
        scrollToKey={selectedNodeKeyForScroll}
        onVisibleRangeChange={handleVisibleRangeChange}
        t={t}
        lang={lang}
      />
    </div>
  );
}

type MaterialsRowData = {
  rows: MaterialTreeRow[];
  parser: IfcParser;
  namesVersion: number;
  selectedElement: SelectedElementInfo | null;
  selectElement: (selection: SelectedElementInfo) => void;
  toggleNodeExpansion: (key: string) => void;
  hiddenModelIds: string[];
  toggleModelVisibility: (modelId: string) => void;
  onAttemptRemoveModel: (modelId: string, modelName: string) => void;
  t: TFunction;
};

function MaterialsTreeRow({ index, style, data }: ListChildComponentProps<MaterialsRowData>) {
  const {
    rows,
    parser,
    selectedElement,
    selectElement,
    toggleNodeExpansion,
    hiddenModelIds,
    toggleModelVisibility,
    onAttemptRemoveModel,
    t,
  } = data;
  const row = rows[index];

  if (row.kind === "loading") {
    const label = t("modelLoadingStructure", { name: row.modelName });
    return (
      <div style={style} className="px-2 flex items-center gap-2 text-sm text-foreground/80" title={label}>
        <span className="animate-pulse block w-2 h-2 bg-foreground/40 rounded-full shrink-0"></span>
        <span className="truncate font-medium">{label}</span>
      </div>
    );
  }

  if (row.kind === "model") {
    const isModelHidden = hiddenModelIds.includes(row.modelId);
    return (
      <div style={style}>
        <div
          className="flex items-center h-full px-2 rounded-md hover:bg-accent group cursor-default"
          style={{ paddingLeft: "0.25rem" }}
        >
          <FileText className="w-4 h-4 mr-2 text-sky-500 shrink-0" />
          <span className="truncate flex-grow font-medium" title={row.modelName}>
            {row.modelName}
          </span>
          <Badge variant="outline" className="ml-2 shrink-0">
            {row.materialCount}
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            className="w-6 h-6 ml-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
            title={
              isModelHidden
                ? t("modelViewer.showModel", { name: row.modelName })
                : t("modelViewer.hideModel", { name: row.modelName })
            }
            onClick={(e) => {
              e.stopPropagation();
              toggleModelVisibility(row.modelId);
            }}
          >
            {isModelHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="w-6 h-6 ml-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
            title={t("modelViewer.removeModel", { name: row.modelName })}
            onClick={(e) => {
              e.stopPropagation();
              onAttemptRemoveModel(row.modelId, row.modelName);
            }}
          >
            <XCircle className="w-4 h-4 text-destructive" />
          </Button>
        </div>
      </div>
    );
  }

  if (row.kind === "material") {
    const materialLabel =
      row.material.name ||
      t("modelViewer.materials.unnamed", {
        id: row.material.expressID,
        defaultValue: `Material #${row.material.expressID}`,
      });
    const hasOccurrences = row.material.occurrences.length > 0;
    const isSelected =
      selectedElement?.modelID === row.modelID &&
      selectedElement?.expressID === row.material.expressID;
    const tooltipParts = [materialLabel];
    if (row.material.category) tooltipParts.push(row.material.category);
    if (row.material.description) tooltipParts.push(row.material.description);

    return (
      <div style={style}>
        <div
          className={cn(
            "flex items-center h-full px-2 rounded-md hover:bg-accent group cursor-pointer",
            isSelected && "bg-accent text-accent-foreground font-semibold",
          )}
          style={{ paddingLeft: "1rem" }}
          onClick={() =>
            selectElement({ modelID: row.modelID, expressID: row.material.expressID })
          }
          title={tooltipParts.join(" — ")}
        >
          {hasOccurrences ? (
            <button
              type="button"
              className="w-6 h-6 mr-1 flex items-center justify-center shrink-0 rounded hover:bg-muted/80"
              onClick={(e) => {
                e.stopPropagation();
                toggleNodeExpansion(row.key);
              }}
              aria-expanded={row.isExpanded}
            >
              {row.isExpanded ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>
          ) : (
            <span className="w-6 h-6 mr-1 shrink-0" />
          )}
          <Palette className="w-4 h-4 mr-2 text-amber-500 shrink-0" />
          <span className="truncate flex-grow">{materialLabel}</span>
          <Badge variant="secondary" className="ml-2 shrink-0">
            {row.material.occurrences.length}
          </Badge>
        </div>
      </div>
    );
  }

  const isSelected =
    selectedElement?.modelID === row.modelID &&
    selectedElement?.expressID === row.expressID;
  const label = formatInstanceLabel(
    row.expressID,
    parser.cachedElementName(row.modelID, row.expressID),
  );
  const tooltipText =
    label.kind === "named" ? `${label.name} ${label.stepId}` : label.text;

  return (
    <div style={style}>
      <div
        className={cn(
          "flex items-center h-full px-2 rounded-md hover:bg-accent group cursor-pointer",
          isSelected && "bg-accent text-accent-foreground font-semibold",
        )}
        style={{ paddingLeft: "2.5rem" }}
        onClick={() => selectElement({ modelID: row.modelID, expressID: row.expressID })}
        title={tooltipText}
      >
        <span className="w-6 h-6 mr-1 shrink-0"></span>
        <Cuboid className="w-4 h-4 mr-2 text-gray-500 shrink-0" />
        <span className="truncate flex-grow">
          {label.kind === "named" ? (
            <>
              {label.name}{" "}
              <span className="text-muted-foreground font-normal">
                {label.stepId}
              </span>
            </>
          ) : (
            label.text
          )}
        </span>
      </div>
    </div>
  );
}

/** Virtualizes the Materials tree so expanding heavily used materials mounts only visible rows. */
function MaterialsTreeList({
  scrollToKey,
  onVisibleRangeChange,
  ...data
}: MaterialsRowData & {
  scrollToKey: string | null;
  onVisibleRangeChange: (start: number, stop: number) => void;
}) {
  const { rows } = data;
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<FixedSizeList<MaterialsRowData>>(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => setHeight(container.clientHeight));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const lastScrolledKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!scrollToKey) {
      lastScrolledKeyRef.current = null;
      return;
    }
    if (lastScrolledKeyRef.current === scrollToKey) return;
    const index = rows.findIndex((row) => row.key === scrollToKey);
    if (index >= 0) {
      listRef.current?.scrollToItem(index, "center");
      lastScrolledKeyRef.current = scrollToKey;
    }
  }, [scrollToKey, rows]);

  return (
    <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden text-xs">
      <FixedSizeList
        ref={listRef}
        width="100%"
        height={height}
        itemCount={rows.length}
        itemSize={TREE_ROW_HEIGHT}
        itemKey={(index, { rows }) => rows[index].key}
        itemData={data}
        onItemsRendered={({ visibleStartIndex, visibleStopIndex }) =>
          onVisibleRangeChange(visibleStartIndex, visibleStopIndex)
        }
      >
        {MaterialsTreeRow}
      </FixedSizeList>
    </div>
  );
}

interface MaterialsTreePanelProps {
  loadedModels: LoadedModelData[];
  parser: IfcParser;
  selectElement: (selection: SelectedElementInfo) => void;
  selectedElement: SelectedElementInfo | null;
  hiddenModelIds: string[];
  toggleModelVisibility: (modelId: string) => void;
  onAttemptRemoveModel: (modelId: string, modelName: string) => void;
  searchQuery: string;
  expandedNodeKeys: Set<string>;
  toggleNodeExpansion: (key: string) => void;
  expandNodeKeys: (keys: Iterable<string>) => void;
  selectedNodeKeyForScroll: string | null;
  setSelectedNodeKeyForScroll: (key: string | null) => void;
  isUserBrowsingTree: boolean;
  isNewSelection: (current: SelectedElementInfo | null, previous: SelectedElementInfo | null) => boolean;
  setLastSelectedElement: (element: SelectedElementInfo | null) => void;
  t: TFunction;
}

function MaterialsTreePanel({
  loadedModels,
  parser,
  selectElement,
  selectedElement,
  hiddenModelIds,
  toggleModelVisibility,
  onAttemptRemoveModel,
  searchQuery,
  expandedNodeKeys,
  toggleNodeExpansion,
  expandNodeKeys,
  selectedNodeKeyForScroll,
  setSelectedNodeKeyForScroll,
  isUserBrowsingTree,
  isNewSelection,
  setLastSelectedElement,
  t,
}: MaterialsTreePanelProps) {
  const [materialsByModel, setMaterialsByModel] = useState<
    Map<number, ModelMaterial[]>
  >(new Map());
  const [namesVersion, setNamesVersion] = useState(0);

  const activeModelIds = useMemo(
    () =>
      new Set(
        loadedModels
          .map((m) => m.modelID)
          .filter((id): id is number => id !== null),
      ),
    [loadedModels],
  );
  const activeModelIdsRef = useRef(activeModelIds);
  const inFlightNamesRef = useRef<Map<number, Set<number>>>(new Map());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeModelIdsRef.current = activeModelIds;
    for (const modelID of Array.from(inFlightNamesRef.current.keys())) {
      if (!activeModelIds.has(modelID)) {
        inFlightNamesRef.current.delete(modelID);
      }
    }
  }, [activeModelIds]);

  useEffect(() => {
    let cancelled = false;
    const readMaterials = async () => {
      const next = new Map<number, ModelMaterial[]>();
      for (const { modelID } of loadedModels) {
        if (modelID === null) continue;
        try {
          next.set(modelID, await parser.materials(modelID));
        } catch (error) {
          if (!isModelClosedError(error)) {
            console.error(`Error reading the materials of model ${modelID}:`, error);
          }
        }
      }
      if (!cancelled) setMaterialsByModel(next);
    };
    readMaterials();
    return () => {
      cancelled = true;
    };
  }, [loadedModels, parser]);

  const filteredModels = useMemo(
    () =>
      loadedModels.map((model) => {
        const raw =
          model.modelID !== null ? materialsByModel.get(model.modelID) ?? null : null;
        return {
          id: model.id,
          name: model.name,
          modelID: model.modelID,
          materials: raw ? filterMaterials(raw, searchQuery) : null,
        };
      }),
    [loadedModels, materialsByModel, searchQuery],
  );

  const rows = useMemo(
    () => visibleMaterialRows(filteredModels, expandedNodeKeys),
    [filteredModels, expandedNodeKeys],
  );
  const rowsRef = useRef(rows);
  const renderedRangeRef = useRef({ start: 0, stop: 0 });

  const requestNamesForRange = useCallback(
    (targetRows: readonly MaterialTreeRow[], start: number, stop: number) => {
      const missingByModel = uncachedInstanceIdsInRange(
        targetRows,
        start,
        stop,
        (modelID, expressID) =>
          parser.cachedElementName(modelID, expressID) !== undefined ||
          Boolean(inFlightNamesRef.current.get(modelID)?.has(expressID)),
      );

      for (const [modelID, ids] of missingByModel) {
        if (!activeModelIdsRef.current.has(modelID)) continue;
        let inFlight = inFlightNamesRef.current.get(modelID);
        if (!inFlight) {
          inFlight = new Set();
          inFlightNamesRef.current.set(modelID, inFlight);
        }
        ids.forEach((id) => inFlight!.add(id));

        parser
          .elementNames(modelID, ids)
          .then((fetched) => {
            if (
              mountedRef.current &&
              activeModelIdsRef.current.has(modelID) &&
              fetched.size > 0
            ) {
              setNamesVersion((v) => v + 1);
            }
          })
          .catch(() => {
            // Model closed or unreadable; fallback label remains
          })
          .finally(() => {
            const current = inFlightNamesRef.current.get(modelID);
            if (!current) return;
            ids.forEach((id) => current.delete(id));
            if (current.size === 0) inFlightNamesRef.current.delete(modelID);
          });
      }
    },
    [parser],
  );

  useEffect(() => {
    rowsRef.current = rows;
    const { start, stop } = renderedRangeRef.current;
    requestNamesForRange(rows, start, stop);
  }, [rows, requestNamesForRange]);

  const handleVisibleRangeChange = useCallback(
    (start: number, stop: number) => {
      renderedRangeRef.current = { start, stop };
      requestNamesForRange(rowsRef.current, start, stop);
    },
    [requestNamesForRange],
  );

  // Reveal a selected material or occurrence once per selection change
  const revealedElementRef = useRef<SelectedElementInfo | null>(null);
  // A row clicked in this tree is in view already. The element may also be listed
  // under another material, which must not open instead.
  const selectFromTree = useCallback(
    (selection: SelectedElementInfo) => {
      revealedElementRef.current = selection;
      selectElement(selection);
    },
    [selectElement],
  );
  useEffect(() => {
    setLastSelectedElement(selectedElement);
    if (!selectedElement) {
      revealedElementRef.current = null;
      setSelectedNodeKeyForScroll(null);
      return;
    }
    const { modelID, expressID } = selectedElement;
    const materials = materialsByModel.get(modelID);
    if (!isNewSelection(selectedElement, revealedElementRef.current) || !materials) return;
    revealedElementRef.current = selectedElement;

    const matchingMaterial = materials.find((m) => m.expressID === expressID);
    if (matchingMaterial) {
      if (!isUserBrowsingTree) {
        setSelectedNodeKeyForScroll(materialNodeKey(modelID, expressID));
      }
      return;
    }

    const ownerMaterial = materials.find((m) => m.occurrences.includes(expressID));
    if (ownerMaterial) {
      expandNodeKeys([materialNodeKey(modelID, ownerMaterial.expressID)]);
      if (!isUserBrowsingTree) {
        setSelectedNodeKeyForScroll(
          materialInstanceNodeKey(modelID, ownerMaterial.expressID, expressID),
        );
      }
    }
  }, [
    selectedElement,
    materialsByModel,
    expandNodeKeys,
    setSelectedNodeKeyForScroll,
    isNewSelection,
    setLastSelectedElement,
    isUserBrowsingTree,
  ]);

  if (loadedModels.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center p-6">
          <div className="flex justify-center mb-4">
            <FileText className="h-8 w-8 text-foreground/30" />
          </div>
          <p className="text-base font-medium text-foreground/80 mb-2">
            {t("noModelsLoaded")}
          </p>
          <p className="text-sm text-foreground/60">
            {t("modelViewer.useLoadButton")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {rows.every((row) => row.kind === "model") && (
        <p className="p-3 text-sm text-foreground/60 shrink-0">
          {t(
            searchQuery.trim()
              ? "modelViewer.materials.noMatches"
              : "modelViewer.materials.noMaterials",
          )}
        </p>
      )}

      <MaterialsTreeList
        rows={rows}
        parser={parser}
        namesVersion={namesVersion}
        selectedElement={selectedElement}
        selectElement={selectFromTree}
        toggleNodeExpansion={toggleNodeExpansion}
        hiddenModelIds={hiddenModelIds}
        toggleModelVisibility={toggleModelVisibility}
        onAttemptRemoveModel={onAttemptRemoveModel}
        scrollToKey={selectedNodeKeyForScroll}
        onVisibleRangeChange={handleVisibleRangeChange}
        t={t}
      />
    </div>
  );
}

export function SpatialTreePanel() {
  const {
    loadedModels,
    selectElement,
    selectedElement,
    parser,
    removeIFCModel,
    getNaturalIfcClassName,
    hiddenModelIds,
    toggleModelVisibility,
  } = useIFCContext();
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "de" ? "de" : "en";

  // View mode state with localStorage persistence
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('spatialTreeViewMode');
      if (saved === 'spatial' || saved === 'types' || saved === 'materials') {
        return saved;
      }
    }
    return 'spatial';
  });

  useEffect(() => {
    localStorage.setItem('spatialTreeViewMode', viewMode);
  }, [viewMode]);

  const [isConfirmRemoveOpen, setIsConfirmRemoveOpen] = useState(false);
  const [modelToRemove, setModelToRemove] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const [expandedNodeKeys, setExpandedNodeKeys] = useState<Set<string>>(
    new Set(),
  );
  const [selectedNodeKeyForScroll, setSelectedNodeKeyForScroll] = useState<
    string | null
  >(null);
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Track user interaction to prevent auto-scroll during tree browsing
  const [isUserBrowsingTree, setIsUserBrowsingTree] = useState(false);
  const [lastSelectedElement, setLastSelectedElement] = useState<SelectedElementInfo | null>(null);
  const userInteractionTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (userInteractionTimeoutRef.current) {
        clearTimeout(userInteractionTimeoutRef.current);
      }
    };
  }, []);

  const toggleNodeExpansion = useCallback((nodeKeyToToggle: string) => {
    // Mark that user is actively browsing the tree
    setIsUserBrowsingTree(true);

    // Clear any existing timeout
    if (userInteractionTimeoutRef.current) {
      clearTimeout(userInteractionTimeoutRef.current);
    }

    // Reset browsing state after 2 seconds of no interaction
    userInteractionTimeoutRef.current = setTimeout(() => {
      setIsUserBrowsingTree(false);
    }, 2000);

    setExpandedNodeKeys((prevKeys) => {
      const newKeys = new Set(prevKeys);
      if (newKeys.has(nodeKeyToToggle)) {
        newKeys.delete(nodeKeyToToggle);
      } else {
        newKeys.add(nodeKeyToToggle);
      }
      return newKeys;
    });
  }, []);

  const expandNodeKeys = useCallback((keysToAdd: Iterable<string>) => {
    setExpandedNodeKeys((prevKeys) => {
      let changed = false;
      for (const key of keysToAdd) {
        if (!prevKeys.has(key)) {
          changed = true;
          break;
        }
      }
      if (!changed) return prevKeys;
      const next = new Set(prevKeys);
      for (const key of keysToAdd) next.add(key);
      return next;
    });
  }, []);

  // Check if this is a new selection (from 3D interaction) vs just a re-render
  const isNewSelection = useCallback((current: SelectedElementInfo | null, previous: SelectedElementInfo | null): boolean => {
    if (!current && !previous) return false;
    if (!current || !previous) return true;
    return current.modelID !== previous.modelID || current.expressID !== previous.expressID;
  }, []);

  const findPathToNodeRecursive = useCallback(
    (
      currentNode: SpatialStructureNode,
      targetExpressID: number,
      modelID: number,
      currentPathKeys: string[],
      currentStoreyKey: string | null,
    ): PathFindingResult | null => {
      const nodeKey = getNodeKey(currentNode, modelID);
      currentPathKeys.push(nodeKey);

      let newStoreyKey = currentStoreyKey;
      if (currentNode.type.includes("STOREY")) {
        newStoreyKey = nodeKey;
      }

      if (currentNode.expressID === targetExpressID) {
        return {
          pathKeys: [...currentPathKeys],
          storeyKey: newStoreyKey,
          selectedNodeKey: nodeKey,
        };
      }

      if (currentNode.children) {
        for (const child of currentNode.children) {
          const result = findPathToNodeRecursive(
            child,
            targetExpressID,
            modelID,
            [...currentPathKeys],
            newStoreyKey,
          );
          if (result) {
            return result;
          }
        }
      }
      return null;
    },
    [],
  );

  const filterTree = useCallback(
    (
      node: SpatialStructureNode,
      query: string,
      modelId: number | null,
      keys: Set<string>,
    ): SpatialStructureNode | null => {
      const norm = query.toLowerCase();
      const naturalResult = getNaturalIfcClassName(node.type, lang);
      const natural =
        naturalResult && naturalResult.name
          ? naturalResult.name.toLowerCase()
          : "";
      const name = (node.Name || "").toLowerCase();
      const expressIdString = String(node.expressID);
      const matches =
        name.includes(norm) ||
        natural.includes(norm) ||
        node.type.toLowerCase().includes(norm) ||
        expressIdString.includes(norm);
      const filteredChildren: SpatialStructureNode[] = [];
      node.children?.forEach((child) => {
        const res = filterTree(child, query, modelId, keys);
        if (res) filteredChildren.push(res);
      });
      if (matches || filteredChildren.length > 0) {
        if (modelId !== null) {
          keys.add(getNodeKey(node, modelId));
        }
        return { ...node, children: filteredChildren };
      }
      return null;
    },
    [getNaturalIfcClassName, lang],
  );

  const filteredModels = useMemo(() => {
    if (!deferredSearchQuery.trim()) {
      return loadedModels.map((m) => ({
        ...m,
        filteredTree: m.spatialTree,
        matchedKeys: new Set<string>(),
      }));
    }
    return loadedModels.map((m) => {
      if (!m.spatialTree || m.modelID === null)
        return { ...m, filteredTree: null, matchedKeys: new Set<string>() };
      const keys = new Set<string>();
      const tree = filterTree(
        m.spatialTree,
        deferredSearchQuery,
        m.modelID,
        keys,
      );
      return { ...m, filteredTree: tree, matchedKeys: keys };
    });
  }, [loadedModels, deferredSearchQuery, filterTree]);

  const spatialRows = useMemo(
    () =>
      filteredModels.flatMap((entry): SpatialRow[] => {
        if (!entry.filteredTree) return [];
        const root: SpatialStructureNode = {
          expressID: -1,
          type: "MODEL_FILE",
          Name: entry.name,
          children: [entry.filteredTree],
        };
        const model = { id: entry.id, name: entry.name, modelID: entry.modelID };
        return visibleTreeRows(root, expandedNodeKeys, (node, level) =>
          getNodeKey(node, entry.modelID, level === 0),
        ).map((row) => ({ ...row, model }));
      }),
    [filteredModels, expandedNodeKeys],
  );

  useEffect(() => {
    // Only handle spatial tree selection when in spatial view mode
    if (viewMode !== 'spatial') return;

    // Check if this is a new selection
    const isActuallyNewSelection = isNewSelection(selectedElement, lastSelectedElement);

    // Update last selected element
    setLastSelectedElement(selectedElement);

    const newCalculatedKeys = new Set<string>();
    let newScrollKey: string | null = null;

    loadedModels.forEach((modelEntry) => {
      if (modelEntry.modelID !== null) {
        newCalculatedKeys.add(
          getNodeKey({} as SpatialStructureNode, modelEntry.modelID, true),
        );
      }
    });

    if (deferredSearchQuery.trim()) {
      // During search, expand matched keys but don't scroll to any specific element
      filteredModels.forEach((m) => {
        if (m.modelID !== null && m.filteredTree) {
          m.matchedKeys.forEach((k: string) => newCalculatedKeys.add(k));
        }
      });
      newScrollKey = null; // Don't scroll during search
    } else if (
      selectedElement &&
      selectedElement.modelID !== null &&
      loadedModels.length > 0
    ) {
      const targetModelID = selectedElement.modelID;
      const targetExpressID = selectedElement.expressID;
      const model = loadedModels.find((m) => m.modelID === targetModelID);

      if (model && model.spatialTree) {
        const pathResult = findPathToNodeRecursive(
          model.spatialTree,
          targetExpressID,
          targetModelID,
          [],
          null,
        );

        if (pathResult) {
          const exclusiveKeys = new Set<string>();
          loadedModels.forEach((m) => {
            if (m.modelID !== null) {
              exclusiveKeys.add(
                getNodeKey({} as SpatialStructureNode, m.modelID, true),
              );
            }
          });
          pathResult.pathKeys.forEach((key) => exclusiveKeys.add(key));
          if (pathResult.storeyKey) {
            exclusiveKeys.add(pathResult.storeyKey);
          }
          newCalculatedKeys.clear();
          exclusiveKeys.forEach((k) => newCalculatedKeys.add(k));

          // Only set scroll target if it's a new selection and user isn't browsing
          if (isActuallyNewSelection && !isUserBrowsingTree) {
            newScrollKey = pathResult.selectedNodeKey;
          } else {
          }
        }
      }
    }

    setExpandedNodeKeys((currentExpandedKeys) => {
      if (
        newCalculatedKeys.size === currentExpandedKeys.size &&
        Array.from(newCalculatedKeys).every((key) =>
          currentExpandedKeys.has(key),
        )
      ) {
        return currentExpandedKeys;
      }
      return newCalculatedKeys;
    });

    setSelectedNodeKeyForScroll(newScrollKey);
  }, [
    selectedElement,
    loadedModels,
    findPathToNodeRecursive,
    filteredModels,
    deferredSearchQuery,
    viewMode,
    isNewSelection,
    lastSelectedElement,
    isUserBrowsingTree,
  ]);

  const handleNodeSelection = (selection: SelectedElementInfo) => {
    selectElement(selection);
  };

  const handleAttemptRemoveModel = (modelId: string, modelName: string) => {
    setModelToRemove({ id: modelId, name: modelName });
    setIsConfirmRemoveOpen(true);
  };

  const confirmRemove = () => {
    if (modelToRemove) {
      removeIFCModel(modelToRemove.id);
    }
    setIsConfirmRemoveOpen(false);
    setModelToRemove(null);
  };

  if (!parser) {
    return (
      <div className="p-4 text-sm text-muted-foreground h-full flex items-center justify-center">
        {t('apiNotReady')}
      </div>
    );
  }

  if (loadedModels.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center p-6">
          <div className="flex justify-center mb-4">
            <FileText className="h-8 w-8 text-foreground/30" />
          </div>
          <p className="text-base font-medium text-foreground/80 mb-2">
            {t("noModelsLoaded")}
          </p>
          <p className="text-sm text-foreground/60">
            {t("modelViewer.useLoadButton")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-hidden flex flex-col">
      {/* View Switcher Tabs */}
      <div className="p-2 border-b">
        <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as ViewMode)}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="spatial">{t('modelViewer.view.spatial', { defaultValue: 'Spatial' })}</TabsTrigger>
            <TabsTrigger value="types">{t('modelViewer.view.types', { defaultValue: 'Types' })}</TabsTrigger>
            <TabsTrigger value="materials">{t('modelViewer.view.materials', { defaultValue: 'Materials' })}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Search Input */}
      <div className="p-2">
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={
            viewMode === 'spatial'
              ? t("modelViewer.searchTreePlaceholder")
              : viewMode === 'types'
                ? t("modelViewer.searchTypesPlaceholder", { defaultValue: "Search types and instances..." })
                : t("modelViewer.searchMaterialsPlaceholder", { defaultValue: "Search materials..." })
          }
          className="mb-2"
        />
      </div>

      {/* Content Area */}
      {viewMode === 'spatial' ? (
        <div className="flex-1 min-h-0 flex flex-col text-xs">
          <SpatialTreeList
            rows={spatialRows}
            scrollToKey={selectedNodeKeyForScroll}
            onSelectNode={handleNodeSelection}
            selectedElementInfo={selectedElement}
            onAttemptRemoveModel={handleAttemptRemoveModel}
            expandedNodeKeys={expandedNodeKeys}
            toggleNodeExpansion={toggleNodeExpansion}
            t={t}
            searchQuery={searchQuery}
          />
          {filteredModels
            .filter((entry) => !entry.spatialTree)
            .map((entry) => (
              <div
                key={entry.id}
                className="p-2 text-sm text-foreground/80 flex items-center gap-2"
              >
                <span className="animate-pulse block w-2 h-2 bg-foreground/40 rounded-full"></span>
                <span className="text-base font-medium">
                  {t(entry.modelID === null ? 'modelInitializing' : 'modelLoadingStructure', { name: entry.name })}
                </span>
              </div>
            ))}
        </div>
      ) : viewMode === 'types' ? (
        <TypesTreePanel
          loadedModels={loadedModels}
          parser={parser}
          selectElement={selectElement}
          selectedElement={selectedElement}
          getNaturalIfcClassName={getNaturalIfcClassName}
          hiddenModelIds={hiddenModelIds}
          toggleModelVisibility={toggleModelVisibility}
          onAttemptRemoveModel={handleAttemptRemoveModel}
          searchQuery={deferredSearchQuery}
          expandedNodeKeys={expandedNodeKeys}
          toggleNodeExpansion={toggleNodeExpansion}
          expandNodeKeys={expandNodeKeys}
          selectedNodeKeyForScroll={selectedNodeKeyForScroll}
          setSelectedNodeKeyForScroll={setSelectedNodeKeyForScroll}
          isUserBrowsingTree={isUserBrowsingTree}
          isNewSelection={isNewSelection}
          setLastSelectedElement={setLastSelectedElement}
          t={t}
          lang={lang}
        />
      ) : (
        <MaterialsTreePanel
          loadedModels={loadedModels}
          parser={parser}
          selectElement={selectElement}
          selectedElement={selectedElement}
          hiddenModelIds={hiddenModelIds}
          toggleModelVisibility={toggleModelVisibility}
          onAttemptRemoveModel={handleAttemptRemoveModel}
          searchQuery={deferredSearchQuery}
          expandedNodeKeys={expandedNodeKeys}
          toggleNodeExpansion={toggleNodeExpansion}
          expandNodeKeys={expandNodeKeys}
          selectedNodeKeyForScroll={selectedNodeKeyForScroll}
          setSelectedNodeKeyForScroll={setSelectedNodeKeyForScroll}
          isUserBrowsingTree={isUserBrowsingTree}
          isNewSelection={isNewSelection}
          setLastSelectedElement={setLastSelectedElement}
          t={t}
        />
      )}

      {modelToRemove && (
        <Dialog
          open={isConfirmRemoveOpen}
          onOpenChange={setIsConfirmRemoveOpen}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <div className="flex items-center space-x-2">
                <AlertTriangle className="h-6 w-6 text-destructive" />
                <DialogTitle className="text-lg font-medium">
                  {t("models.confirmRemoval")}
                </DialogTitle>
              </div>
            </DialogHeader>
            <DialogDescription className="mt-2 text-sm text-muted-foreground">
              <Trans
                t={t}
                i18nKey="models.confirmRemoveModel"
                values={{ name: modelToRemove.name }}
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
                onClick={confirmRemove}
                className="sm:w-auto w-full"
              >
                {t("modelViewer.removeModel", { name: modelToRemove.name })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
