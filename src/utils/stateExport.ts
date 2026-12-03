import { Group, isTab, Tab } from '../models/types';

export type ExportedTab = {
  readonly type: 'tab';
  readonly label: string;
  /** The file path for a local file, otherwise absent. */
  readonly path?: string;
  /** The resource URI for a tab backed by one, otherwise absent. */
  readonly uri?: string;
  /** Whether the tab is the active one in its editor split. */
  readonly active: boolean;
  /** Whether the tab has unsaved changes. */
  readonly dirty: boolean;
  /** When this window first saw the tab, as an ISO 8601 time. */
  readonly firstSeenAt: string;
};

export type ExportedGroup = {
  readonly type: 'group';
  readonly label: string;
  /** The color's display name, such as `Blue`. */
  readonly color: string;
  readonly collapsed: boolean;
  readonly children: ReadonlyArray<ExportedTab | ExportedGroup>;
};

export type StateExport = {
  readonly version: 1;
  /** The extension host process that wrote the file; the file is stale once it has exited. */
  readonly pid: number;
  readonly updatedAt: string;
  readonly workspaceFolders: readonly string[];
  readonly items: ReadonlyArray<ExportedTab | ExportedGroup>;
};

export type TabDescription = Omit<ExportedTab, 'type' | 'firstSeenAt'>;

/**
 * Builds the export of a tree. `describeTab` returns undefined for a tab with no open editor,
 * which is left out. `firstSeenAt` records a time for each tab id the first time it is exported,
 * and loses the ids of tabs no longer exported, so a reopened tab starts afresh.
 */
export function buildStateExport(
  items: ReadonlyArray<Tab | Group>,
  describeTab: (tab: Tab) => TabDescription | undefined,
  getColorLabel: (colorId: string) => string,
  firstSeenAt: Map<string, string>,
  context: Pick<StateExport, 'pid' | 'updatedAt' | 'workspaceFolders'>,
): StateExport {
  const exportedTabIds = new Set<string>();
  const exportItems = (children: ReadonlyArray<Tab | Group>): Array<ExportedTab | ExportedGroup> =>
    children.flatMap((child): Array<ExportedTab | ExportedGroup> => {
      if (!isTab(child)) {
        return [
          {
            type: 'group',
            label: child.label,
            color: getColorLabel(child.colorId),
            collapsed: child.collapsed,
            children: exportItems(child.children),
          },
        ];
      }

      const description = describeTab(child);
      if (!description) {
        return [];
      }
      exportedTabIds.add(child.id);
      if (!firstSeenAt.has(child.id)) {
        firstSeenAt.set(child.id, context.updatedAt);
      }
      return [{ type: 'tab', ...description, firstSeenAt: firstSeenAt.get(child.id)! }];
    });

  const exported = exportItems(items);
  for (const tabId of firstSeenAt.keys()) {
    if (!exportedTabIds.has(tabId)) {
      firstSeenAt.delete(tabId);
    }
  }
  return { version: 1, ...context, items: exported };
}
