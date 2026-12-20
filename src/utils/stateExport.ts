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
  /** When the user last changed the document in this window, as an ISO 8601 time. */
  readonly lastEditedAt?: string;
  /** When the document was last saved from this window, as an ISO 8601 time. */
  readonly lastSavedAt?: string;
};

export type DocumentTimes = {
  lastEditedAt?: string;
  lastSavedAt?: string;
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

export type TabDescription = Omit<
  ExportedTab,
  'type' | 'firstSeenAt' | 'lastEditedAt' | 'lastSavedAt'
>;

/**
 * Builds the export of a tree. `describeTab` returns undefined for a tab with no open editor,
 * which is left out. `firstSeenAt` records a time for each tab id the first time it is exported,
 * and loses the ids of tabs no longer exported, so a reopened tab starts afresh. `documentTimes`
 * holds edit and save times by resource URI. Every tab showing a URI gets that URI's times, and
 * URIs no exported tab shows are dropped, so a reopened document starts afresh.
 */
export function buildStateExport(
  items: ReadonlyArray<Tab | Group>,
  describeTab: (tab: Tab) => TabDescription | undefined,
  getColorLabel: (colorId: string) => string,
  firstSeenAt: Map<string, string>,
  documentTimes: Map<string, DocumentTimes>,
  context: Pick<StateExport, 'pid' | 'updatedAt' | 'workspaceFolders'>,
): StateExport {
  const exportedTabIds = new Set<string>();
  const exportedUris = new Set<string>();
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
      if (description.uri) {
        exportedUris.add(description.uri);
      }
      const times = description.uri ? documentTimes.get(description.uri) : undefined;
      return [
        {
          type: 'tab',
          ...description,
          firstSeenAt: firstSeenAt.get(child.id)!,
          ...(times?.lastEditedAt && { lastEditedAt: times.lastEditedAt }),
          ...(times?.lastSavedAt && { lastSavedAt: times.lastSavedAt }),
        },
      ];
    });

  const exported = exportItems(items);
  for (const tabId of firstSeenAt.keys()) {
    if (!exportedTabIds.has(tabId)) {
      firstSeenAt.delete(tabId);
    }
  }
  for (const uri of documentTimes.keys()) {
    if (!exportedUris.has(uri)) {
      documentTimes.delete(uri);
    }
  }
  return { version: 1, ...context, items: exported };
}
