import type { ClassificationItem } from "@/context/ifc-context";
import { UNICLASS_TABLE_BY_CODE, type UniclassTableCode } from "./uniclass";

type PerTable<T> = Readonly<Partial<Record<UniclassTableCode, T>>>;

export interface UniclassState {
  tables: PerTable<ClassificationItem[]>;
  loading: PerTable<boolean>;
  errors: PerTable<string>;
}

/**
 * The downloaded Uniclass tables and the state of running downloads. Shared,
 * because the classification panel is unmounted when another tab is opened and
 * exists twice in the page (desktop and mobile).
 */
export function createUniclassStore(
  fetchTable: (url: string) => Promise<Response> = (url) => fetch(url),
) {
  let state: UniclassState = { tables: {}, loading: {}, errors: {} };
  let resets = 0;
  const listeners = new Set<() => void>();
  const pending: Partial<Record<UniclassTableCode, Promise<ClassificationItem[]>>> = {};

  const update = (change: Partial<UniclassState>) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };

  const download = async (code: UniclassTableCode) => {
    const response = await fetchTable(UNICLASS_TABLE_BY_CODE[code].file);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    }
    const items: unknown = await response.json();
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error("Empty or invalid Uniclass table data");
    }
    update({ tables: { ...state.tables, [code]: items as ClassificationItem[] } });
    return items as ClassificationItem[];
  };

  return {
    getState: () => state,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Downloads a table once. Null when it failed, or when `reset` was called meanwhile. */
    async load(code: UniclassTableCode): Promise<ClassificationItem[] | null> {
      const loaded = state.tables[code];
      if (loaded) return loaded;

      const startedAt = resets;
      update({
        loading: { ...state.loading, [code]: true },
        errors: { ...state.errors, [code]: undefined },
      });
      let error: string | undefined;
      try {
        const items = await (pending[code] ??= download(code).finally(() => {
          delete pending[code];
        }));
        return startedAt === resets ? items : null;
      } catch (reason) {
        console.error(`Error loading Uniclass ${code} data:`, reason);
        error = reason instanceof Error ? reason.message : "Unknown error";
        return null;
      } finally {
        if (startedAt === resets) {
          update({
            loading: { ...state.loading, [code]: false },
            errors: { ...state.errors, [code]: error },
          });
        }
      }
    },

    dismissError(code: UniclassTableCode) {
      update({ errors: { ...state.errors, [code]: undefined } });
    },

    /** Drops the results of running downloads. Downloaded tables are kept. */
    reset() {
      resets++;
      update({ loading: {}, errors: {} });
    },
  };
}

export const uniclassStore = createUniclassStore();
