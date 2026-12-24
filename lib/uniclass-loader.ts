import type { ClassificationItem } from "@/context/ifc-context";
import { UNICLASS_TABLE_BY_CODE, type UniclassTableCode } from "./uniclass";

export type UniclassTables = Partial<Record<UniclassTableCode, ClassificationItem[]>>;

/**
 * Downloads each table once. Kept outside the classification panel, which is
 * unmounted whenever another tab is opened.
 */
export function createUniclassLoader(
  fetchTable: (url: string) => Promise<Response> = (url) => fetch(url),
) {
  const loaded: UniclassTables = {};
  const pending: Partial<Record<UniclassTableCode, Promise<ClassificationItem[]>>> = {};

  const download = async (code: UniclassTableCode) => {
    const response = await fetchTable(UNICLASS_TABLE_BY_CODE[code].file);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    }
    const items: unknown = await response.json();
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error("Empty or invalid Uniclass table data");
    }
    return (loaded[code] = items as ClassificationItem[]);
  };

  return {
    /** The tables downloaded so far. */
    loaded: (): UniclassTables => ({ ...loaded }),

    async load(code: UniclassTableCode): Promise<ClassificationItem[]> {
      const items = loaded[code];
      if (items) return items;
      return (pending[code] ??= download(code).finally(() => {
        delete pending[code];
      }));
    },
  };
}

export const uniclassLoader = createUniclassLoader();
