import { Group, isTab, Tab } from '../models/types';

export type GroupDecoration = {
  /** The color of the tab's own group. */
  readonly colorId: string;
  /** Group labels from the top level down to the tab's own group. */
  readonly path: readonly string[];
};

/**
 * Maps each resource of a grouped tab to the decoration of the group holding it. Tabs at the root
 * are left out. A resource held by tabs in more than one group takes the first group in tree order.
 */
export function collectGroupDecorations(
  items: ReadonlyArray<Tab | Group>,
  getResourceKeys: (tab: Tab) => readonly string[],
): Map<string, GroupDecoration> {
  const decorations = new Map<string, GroupDecoration>();

  const visit = (children: ReadonlyArray<Tab | Group>, group?: Group, path: string[] = []) => {
    for (const child of children) {
      if (!isTab(child)) {
        visit(child.children, child, [...path, child.label]);
        continue;
      }
      if (!group) {
        continue;
      }
      for (const key of getResourceKeys(child)) {
        if (!decorations.has(key)) {
          decorations.set(key, { colorId: group.colorId, path });
        }
      }
    }
  };

  visit(items);
  return decorations;
}

export function isSameGroupDecoration(left?: GroupDecoration, right?: GroupDecoration): boolean {
  return (
    left?.colorId === right?.colorId && left?.path.join('\u0000') === right?.path.join('\u0000')
  );
}
