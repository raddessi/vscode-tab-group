import * as vscode from 'vscode';
import { Group, Tab, TreeItemType, ViewMode } from '../models/types';
import { SerialTaskQueue } from '../utils/async';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isViewMode(value: unknown): value is ViewMode {
  return value === 'list' || value === 'tree';
}

function isTabValue(value: unknown): value is Tab {
  return (
    isRecord(value) &&
    value.type === TreeItemType.Tab &&
    isValidId(value.id) &&
    (value.groupId === null || isValidId(value.groupId))
  );
}

/**
 * A group's own fields. `parentId` may be absent, as in state persisted before groups could nest;
 * its position in the tree supplies it.
 */
function isGroupValue(value: unknown): value is Group {
  return (
    isRecord(value) &&
    value.type === TreeItemType.Group &&
    isValidId(value.id) &&
    (value.parentId === undefined || value.parentId === null || isValidId(value.parentId)) &&
    typeof value.colorId === 'string' &&
    typeof value.label === 'string' &&
    typeof value.collapsed === 'boolean' &&
    Array.isArray(value.children)
  );
}

/**
 * Whether every item is a well-formed tab or group whose recorded container matches its position,
 * with no id used twice anywhere in the tree.
 */
function isValidItems(
  items: readonly unknown[],
  containerId: string | null,
  ids: Set<string>,
): boolean {
  for (const item of items) {
    if (isTabValue(item)) {
      if (item.groupId !== containerId || ids.has(item.id)) {
        return false;
      }
      ids.add(item.id);
      continue;
    }

    if (!isGroupValue(item) || ids.has(item.id)) {
      return false;
    }
    if (item.parentId !== undefined && item.parentId !== containerId) {
      return false;
    }

    ids.add(item.id);
    if (!isValidItems(item.children, item.id, ids)) {
      return false;
    }
  }

  return true;
}

function isValidState(value: unknown): value is Array<Tab | Group> {
  return Array.isArray(value) && isValidItems(value, null, new Set<string>());
}

export class WorkspaceStateStore {
  private static readonly stateKey = 'tabs.workspace.state.key';
  private static readonly recentTabsStateKey = 'tabs.workspace.recent-tabs.key';
  private static readonly viewModeStateKey = 'tabs.workspace.view-mode.key';

  constructor(
    private readonly workspaceState: vscode.Memento,
    private readonly writeQueue = new SerialTaskQueue(),
  ) {}

  load(): Array<Tab | Group> | undefined {
    const value = this.workspaceState.get<unknown>(WorkspaceStateStore.stateKey);
    return isValidState(value) ? value : undefined;
  }

  save(state: Array<Tab | Group>): Promise<void> {
    return this.writeQueue.run(() =>
      this.workspaceState.update(WorkspaceStateStore.stateKey, state),
    );
  }

  loadRecentTabs(): string[] | undefined {
    const value = this.workspaceState.get<unknown>(WorkspaceStateStore.recentTabsStateKey);
    if (!Array.isArray(value)) {
      return undefined;
    }

    return value.filter((tabId): tabId is string => typeof tabId === 'string');
  }

  saveRecentTabs(tabIds: readonly string[]): Promise<void> {
    return this.writeQueue.run(() =>
      this.workspaceState.update(WorkspaceStateStore.recentTabsStateKey, [...tabIds]),
    );
  }

  loadViewMode(): ViewMode | undefined {
    const value = this.workspaceState.get<unknown>(WorkspaceStateStore.viewModeStateKey);
    return isViewMode(value) ? value : undefined;
  }

  saveViewMode(viewMode: ViewMode): Promise<void> {
    return this.writeQueue.run(() =>
      this.workspaceState.update(WorkspaceStateStore.viewModeStateKey, viewMode),
    );
  }
}
