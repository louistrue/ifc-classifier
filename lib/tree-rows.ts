interface TreeBranch {
  expressID: number;
  children: this[];
}

export interface TreeRow<T> {
  key: string;
  node: T;
  level: number;
}

/** The rows a tree shows from top to bottom, given which nodes are expanded. */
export function visibleTreeRows<T extends TreeBranch>(
  root: T,
  expandedKeys: ReadonlySet<string>,
  keyOf: (node: T, level: number) => string,
): TreeRow<T>[] {
  const rows: TreeRow<T>[] = [];
  const visit = (node: T, level: number) => {
    const key = keyOf(node, level);
    rows.push({ key, node, level });
    if (!expandedKeys.has(key)) return;
    for (const child of node.children ?? []) visit(child, level + 1);
  };
  visit(root, 0);
  return rows;
}

/** Express IDs of a node and everything below it. */
export function descendantIds(node: TreeBranch, ids: number[] = []): number[] {
  ids.push(node.expressID);
  for (const child of node.children ?? []) descendantIds(child, ids);
  return ids;
}
