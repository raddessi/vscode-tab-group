export const enum TreeItemType {
  Tab,
  Group,
  Slot,
  Folder,
}

export type Group = {
  readonly type: TreeItemType.Group;
  readonly id: string;
  /** The containing group's id, or `null` for a group at the root. */
  parentId: string | null;
  colorId: string;
  label: string;
  /** Tabs and nested groups, in display order. */
  children: Array<Tab | Group>;
  collapsed: boolean;
};

/** The `color` of a group path level that creates its group without a color. */
export const noGroupColor = 'none';

/**
 * One level of a group path: a label, or a label with the color its group gets when this level
 * creates it. `color` is a group color id or {@link noGroupColor}.
 */
export type GroupPathLevel = string | { readonly label: string; readonly color?: string };

export function getGroupPathLabel(level: GroupPathLevel): string {
  return (typeof level === 'string' ? level : level.label).trim();
}

export type Tab = {
  readonly type: TreeItemType.Tab;
  groupId: string | null;
  id: string;
};

export type Slot = {
  type: TreeItemType.Slot;
  index: number;
  groupId: string | null;
};

export type Folder = {
  readonly type: TreeItemType.Folder;
  readonly id: string;
  readonly label: string;
  readonly groupId: string | null;
  readonly children: Array<Folder | Tab>;
};

export type ViewMode = 'list' | 'tree';

export type TreeElement = Tab | Group | Slot | Folder;

export function isTab(item: TreeElement): item is Tab {
  return item.type === TreeItemType.Tab;
}

export function isGroup(item: TreeElement): item is Group {
  return item.type === TreeItemType.Group;
}

export function isSlot(item: TreeElement): item is Slot {
  return item.type === TreeItemType.Slot;
}

export function isFolder(item: TreeElement): item is Folder {
  return item.type === TreeItemType.Folder;
}
