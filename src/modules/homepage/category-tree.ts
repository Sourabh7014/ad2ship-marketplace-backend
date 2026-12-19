export interface CategoryNode {
  id: string;
  name: string;
  slug: string;
  path: string;
  isActive: boolean;
}

/**
 * The whole category tree in memory (a few hundred rows at most), so a page with many category
 * tiles does not query each of them. A category is visible when it and everything above it is on.
 */
export class CategoryTree {
  private readonly byId = new Map<string, CategoryNode>();
  private readonly visibleNodes: CategoryNode[];

  constructor(nodes: CategoryNode[]) {
    const active = new Set(nodes.filter((n) => n.isActive).map((n) => n.path));
    this.visibleNodes = nodes.filter((n) => {
      const parts = n.path.split('/');
      return parts.every((_, i) => active.has(parts.slice(0, i + 1).join('/')));
    });
    for (const node of this.visibleNodes) this.byId.set(node.id, node);
  }

  get(id: string | null | undefined): CategoryNode | null {
    return (id && this.byId.get(id)) || null;
  }

  /** Every visible category with its place in the tree: "Apparel › Topwear › T-Shirts". */
  all(): (CategoryNode & { trail: string })[] {
    const names = new Map(this.visibleNodes.map((n) => [n.path, n.name]));
    return this.visibleNodes.map((n) => {
      const parts = n.path.split('/');
      const trail = parts.map(
        (_, i) => names.get(parts.slice(0, i + 1).join('/')) ?? '',
      );
      return { ...n, trail: trail.join(' › ') };
    });
  }

  /** These categories and every visible one under them; empty when none is visible. */
  subtree(ids: string[]): string[] {
    const roots = ids.flatMap((id) => this.byId.get(id) ?? []);
    return this.visibleNodes
      .filter((n) =>
        roots.some((r) => n.path === r.path || n.path.startsWith(`${r.path}/`)),
      )
      .map((n) => n.id);
  }
}
