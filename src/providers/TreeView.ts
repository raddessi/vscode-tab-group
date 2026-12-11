import * as vscode from 'vscode';
import { isAbsolute } from 'node:path';
import { getNormalizedTabId, matchesTabId, reopenSavedTab, toSavedTab } from './TabTypeHandler';
import { WorkspaceStateStore } from '../services/WorkspaceStateStore';
import { SavedGroupsStore } from '../services/SavedGroupsStore';
import { RecentTabs } from '../services/RecentTabs';
import { ExclusiveHandle, ExclusiveHandlePriority } from '../utils/event';
import { asPromise } from '../utils/async';
import {
  Folder,
  getGroupPathLabel,
  Group,
  GroupPathLevel,
  isFolder,
  isGroup,
  isTab,
  Tab,
  TreeElement,
  TreeItemType,
  ViewMode,
} from '../models/types';
import { SavedGroup, SavedTab } from '../models/SavedGroup';
import { getNativeTabs, groupSelectCommandId, TreeDataProvider } from './TreeDataProvider';
import { GroupColorDecorationProvider } from './GroupColorDecorationProvider';
import { StateExporter } from '../services/StateExporter';
import { RecentTabsTreeDataProvider } from './RecentTabsTreeDataProvider';
import { SavedGroupsTreeDataProvider, SavedGroupsTreeItem } from './SavedGroupsTreeDataProvider';
import { Disposable } from '../utils/disposable';
import { ContextKeys, setContext } from '../utils/context';
import {
  getColorSwatchPaths,
  GroupColorId,
  GroupColorOption,
  groupColorOptions,
} from '../utils/color';
import { getSavedTabId, getSavedTabLabel, getSavedTabUri } from '../utils/savedTab';
import {
  findSavedGroupForSource,
  filterRestorableTabs,
  getSavedGroupName,
  sortSavedGroups as sortSavedGroupSnapshots,
  upsertSavedGroupSnapshot,
  updateSavedGroupSnapshotName,
} from '../utils/savedGroup';
import { TabSortDirection } from '../utils/tabSort';
import {
  collapseAllTreeItems,
  expandAllTreeItems,
  focusTreeItem,
  selectTreeItem,
} from '../utils/treePanel';
import { findActiveItem, getSelectedTab } from '../utils/tabSelection';
import { isUriArgument } from '../utils/fileArgument';
import { parseOpenPayload } from '../utils/openLink';

/** The URI for a file argument, or undefined for a relative path, which has no base to resolve against. */
function toFileUri(file: string): vscode.Uri | undefined {
  if (isUriArgument(file)) {
    return vscode.Uri.parse(file);
  }
  return isAbsolute(file) ? vscode.Uri.file(file) : undefined;
}

type GroupColorQuickPickItem = vscode.QuickPickItem & {
  /** Empty for "No color". */
  colorId: GroupColorId | '';
};

type SavedGroupQuickPickItem = vscode.QuickPickItem & {
  savedGroup: SavedGroup;
};

type SavedGroupRestoreResult = {
  readonly restoredTabIds: readonly string[];
  readonly failedTabs: readonly SavedTab[];
};

// Identifies which live tree owns the selection used by the close-tab shortcut.
type SelectedTabView = 'tabs' | 'recent';

export class TabsView extends Disposable {
  private treeDataProvider: TreeDataProvider = this._register(
    new TreeDataProvider(this.extensionUri),
  );
  private recentTabs = new RecentTabs();
  private recentTabsTreeDataProvider = this._register(
    new RecentTabsTreeDataProvider(this.treeDataProvider, this.recentTabs),
  );
  private readonly savedGroupsTreeDataProvider: SavedGroupsTreeDataProvider;
  private readonly groupColorDecorationProvider = this._register(
    new GroupColorDecorationProvider(() => this.treeDataProvider.getState()),
  );
  private readonly stateExporter = this._register(
    new StateExporter(() => this.treeDataProvider.getState()),
  );
  private exclusiveHandle = new ExclusiveHandle();
  private selectedGroup: Group | undefined;
  private selectedTabView: SelectedTabView = 'tabs';
  private expandedSavedGroupIds = new Set<string>();

  constructor(
    private readonly workspaceStateStore: WorkspaceStateStore,
    private readonly savedGroupsStore: SavedGroupsStore,
    private readonly extensionUri: vscode.Uri,
  ) {
    super();

    this.savedGroupsTreeDataProvider = this._register(
      new SavedGroupsTreeDataProvider(this.savedGroupsStore),
    );

    const initialState = this.initializeState();
    const initialViewMode = this.workspaceStateStore.loadViewMode() ?? 'list';

    this.recentTabs.setState(this.workspaceStateStore.loadRecentTabs() ?? []);
    this.saveState(initialState);
    this.treeDataProvider.setState(initialState);
    this.treeDataProvider.setViewMode(initialViewMode);
    this.refreshRecentTabs(this.getActiveNativeTab());

    setContext(ContextKeys.SortMode, false);
    setContext(ContextKeys.ViewMode, initialViewMode);
    setContext(ContextKeys.AllCollapsed, this.treeDataProvider.isAllCollapsed());
    setContext(ContextKeys.HasGroups, initialState.some(isGroup));
    setContext(ContextKeys.HasSavedGroups, this.getSavedGroups().length > 0);
    setContext(ContextKeys.SavedGroupsAllExpanded, false);
    setContext(ContextKeys.NextSavedGroupsSortAscending, true);
    setContext(ContextKeys.SelectedGroup, false);
    setContext(ContextKeys.NextRootSortAscending, true);

    const view = this._register(
      vscode.window.createTreeView('tabsTreeView', {
        treeDataProvider: this.treeDataProvider,
        dragAndDropController: this.treeDataProvider,
        canSelectMany: true,
      }),
    );
    const recentView = this._register(
      vscode.window.createTreeView('recentTabsTreeView', {
        treeDataProvider: this.recentTabsTreeDataProvider,
        dragAndDropController: this.recentTabsTreeDataProvider,
        canSelectMany: true,
      }),
    );
    const savedGroupsView = this._register(
      vscode.window.createTreeView('savedGroupsTreeView', {
        treeDataProvider: this.savedGroupsTreeDataProvider,
        canSelectMany: true,
      }),
    );

    this._register(vscode.window.registerFileDecorationProvider(this.groupColorDecorationProvider));
    this.groupColorDecorationProvider.refresh();
    this.stateExporter.refresh();

    this._register(
      this.treeDataProvider.onDidChangeState(() => {
        this.saveState(this.treeDataProvider.getState());
        this.recentTabsTreeDataProvider.refresh();
        this.groupColorDecorationProvider.refresh();
        this.stateExporter.refresh();
      }),
    );

    this._register(
      vscode.commands.registerCommand(
        'tabsTreeView.addToChat',
        async (
          target?: TreeElement | SavedGroupsTreeItem,
          selection?: readonly (TreeElement | SavedGroupsTreeItem)[],
        ) => {
          if (!target) {
            return;
          }

          const targets = selection?.includes(target) ? selection : [target];
          const tabs = targets.flatMap((item): readonly SavedTab[] => {
            if ('tabs' in item) {
              return item.tabs;
            }
            if ('savedTab' in item) {
              return [item.savedTab];
            }

            const liveTabs = isGroup(item)
              ? this.treeDataProvider.getDescendantTabs(item)
              : isTab(item)
                ? [item]
                : [];
            return liveTabs.flatMap(tab =>
              getNativeTabs(tab).flatMap(nativeTab => {
                const savedTab = toSavedTab(nativeTab);
                return savedTab ? [savedTab] : [];
              }),
            );
          });
          const resources = new Map<string, vscode.Uri>();
          for (const savedTab of tabs) {
            const uri = vscode.Uri.parse(getSavedTabUri(savedTab));
            if (['file', 'vscode-remote', 'untitled'].includes(uri.scheme)) {
              resources.set(uri.toString(), uri);
            }
          }

          if (resources.size === 0) {
            await vscode.window.showInformationMessage(
              'No supported files in the selected tabs to add to chat.',
            );
            return;
          }

          try {
            const uris = [...resources.values()];
            await vscode.commands.executeCommand('workbench.action.chat.attachFile', uris[0], uris);
          } catch (error) {
            await vscode.window.showErrorMessage(
              `Unable to add tabs to chat. Make sure GitHub Copilot Chat is available. ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        },
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.tab.close', (target?: TreeElement) => {
        const selectedView = this.selectedTabView === 'recent' ? recentView : view;
        const selectedItem =
          target ?? (selectedView.selection.length === 1 ? selectedView.selection[0] : undefined);
        const nativeTabs =
          selectedItem && isGroup(selectedItem)
            ? this.treeDataProvider
                .getDescendantTabs(selectedItem)
                .flatMap(tab => getNativeTabs(tab))
            : selectedItem && isTab(selectedItem)
              ? getNativeTabs(selectedItem)
              : [];
        return nativeTabs.length > 0 ? vscode.window.tabGroups.close(nativeTabs, true) : undefined;
      }),
    );

    this._register(
      vscode.commands.registerCommand(
        'tabsTreeView.tab.reloadFromDisk',
        async (target?: TreeElement, selection?: readonly TreeElement[]) => {
          if (!target) {
            return;
          }

          const targets = selection?.includes(target) ? selection : [target];
          for (const nativeTab of targets.filter(isTab).flatMap(tab => getNativeTabs(tab))) {
            if (!(nativeTab.input instanceof vscode.TabInputText)) {
              continue;
            }
            const uri = nativeTab.input.uri.toString();
            const document = vscode.workspace.textDocuments.find(
              candidate => candidate.uri.toString() === uri,
            );
            if (!document?.isDirty) {
              continue;
            }
            // `workbench.action.files.revert` takes no file argument and reverts the active editor.
            await vscode.window.showTextDocument(document, {
              viewColumn: nativeTab.group.viewColumn,
            });
            await vscode.commands.executeCommand('workbench.action.files.revert');
          }
        },
      ),
    );

    this._register(
      vscode.commands.registerCommand(
        'tabsTreeView.addToGroup',
        (
          groupPath: string | readonly GroupPathLevel[],
          files: ReadonlyArray<vscode.Uri | string>,
        ) => this.addToGroup(groupPath, files),
      ),
    );

    this._register(
      vscode.window.registerUriHandler({
        handleUri: uri => this.handleUri(uri),
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.tab.removeFromGroup', (tab: Tab) =>
        this.treeDataProvider.removeFromGroup(tab),
      ),
    );

    this._register(
      vscode.commands.registerCommand(
        'tabsTreeView.tab.addToNewGroup',
        async (tab?: Tab, selection?: readonly TreeElement[]) => {
          if (!tab) {
            return;
          }
          // The clicked tab comes first, so the new group takes its place.
          const others = (selection?.includes(tab) ? selection : [])
            .filter(isTab)
            .filter(selected => selected !== tab);
          await this.treeDataProvider.addToNewGroup([tab, ...others]);
          setContext(ContextKeys.AllCollapsed, this.treeDataProvider.isAllCollapsed());
        },
      ),
    );

    this._register(vscode.commands.registerCommand(groupSelectCommandId, () => undefined));

    this._register(
      vscode.commands.registerCommand('tabsTreeView.group.rename', async (group: Group) => {
        const input = await vscode.window.showInputBox({
          placeHolder: 'Name this Group',
          value: group.label,
          validateInput: input => this.treeDataProvider.validateGroupName(group, input),
        });
        if (input === undefined || !this.treeDataProvider.renameGroup(group, input)) {
          return;
        }

        await this.updateSavedGroupName(group);
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.group.changeColor', async (group?: Group) => {
        const targetGroup = group ?? this.selectedGroup;
        if (!targetGroup) {
          return;
        }

        const selectedColor = await vscode.window.showQuickPick<GroupColorQuickPickItem>(
          [
            ...groupColorOptions.map(color => ({
              label: color.label,
              iconPath: this.getColorSwatch(color),
              colorId: color.id,
            })),
            {
              label: 'No color',
              iconPath: new vscode.ThemeIcon('circle-outline'),
              colorId: '' as const,
            },
          ].map(item => ({
            ...item,
            description: item.colorId === targetGroup.colorId ? 'Current color' : undefined,
          })),
          { placeHolder: `Choose a color for ${targetGroup.label || 'this group'}` },
        );

        if (selectedColor) {
          this.treeDataProvider.setGroupColor(targetGroup, selectedColor.colorId);
        }
      }),
    );

    this._register(
      vscode.commands.registerCommand(
        'tabsTreeView.group.moveTo',
        async (group?: Group, selection?: readonly TreeElement[]) => {
          const target = group ?? this.selectedGroup;
          if (!target) {
            return;
          }
          const groups = (selection?.includes(target) ? selection : [target]).filter(isGroup);

          const topLevel = { label: 'Top level', group: undefined };
          const picked = await vscode.window.showQuickPick(
            [
              topLevel,
              ...this.treeDataProvider
                .getMoveTargets(groups)
                .map(({ group, path }) => ({ label: path.join(' › '), group })),
            ],
            { placeHolder: `Move ${groups.length === 1 ? target.label : 'groups'} to` },
          );
          if (picked) {
            this.treeDataProvider.moveGroups(picked.group, groups);
          }
        },
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.sortTabsAscending', () =>
        this.sortTabs('ascending'),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.sortTabsDescending', () =>
        this.sortTabs('descending'),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.group.sortTabsAscending', (group?: Group) => {
        if (group) {
          return this.sortTabs('ascending', group);
        }
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.group.sortTabsDescending', (group?: Group) => {
        if (group) {
          return this.sortTabs('descending', group);
        }
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.group.save', async (group?: Group) => {
        if (group) {
          await this.saveGroup(group);
        }
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.folder.save', async (folder?: Folder) => {
        if (folder) {
          await this.saveFolder(folder);
        }
      }),
    );

    this._register(
      vscode.commands.registerCommand(
        'tabsTreeView.savedGroup.restore',
        (savedGroup?: SavedGroup) => this.restoreSavedGroup(savedGroup),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.savedGroup.delete', (savedGroup?: SavedGroup) =>
        this.deleteSavedGroup(savedGroup),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.savedGroups.restoreAll', () =>
        this.restoreAllSavedGroups(),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.savedGroups.deleteAll', () =>
        this.deleteAllSavedGroups(),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.savedGroups.sortAscending', () =>
        this.sortSavedGroups('ascending'),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.savedGroups.sortDescending', () =>
        this.sortSavedGroups('descending'),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.group.ungroup', (group: Group) =>
        this.treeDataProvider.ungroup(group),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.tab.ungroup', (tab: Tab) =>
        vscode.commands.executeCommand('tabsTreeView.tab.removeFromGroup', tab),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.group.cancelGroup', (group: Group) =>
        vscode.commands.executeCommand('tabsTreeView.group.ungroup', group),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.group.close', async (group: Group) => {
        const tabs = this.treeDataProvider.getDescendantTabs(group);
        await vscode.window.tabGroups.close(tabs.flatMap(tab => getNativeTabs(tab)));
        // A tab whose save prompt was cancelled stays open, and so does its group.
        if (tabs.every(tab => getNativeTabs(tab).length === 0)) {
          this.treeDataProvider.removeGroup(group);
        }
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.reset', async () => {
        if (!this.treeDataProvider.getState().some(isGroup)) {
          return;
        }

        const choice = await vscode.window.showWarningMessage(
          'Reset all live tab groups? This removes group membership and custom ordering. Open tabs and saved groups will remain.',
          { modal: true },
          'Reset All',
        );
        if (choice !== 'Reset All') {
          return;
        }

        this.selectedGroup = undefined;
        setContext(ContextKeys.SelectedGroup, false);
        const initialState = this.mergeState([], this.getNativeTabs());
        this.treeDataProvider.setState(initialState);
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.enableSortMode', () => {
        if (this.treeDataProvider.getViewMode() !== 'list') {
          return;
        }

        setContext(ContextKeys.SortMode, true);
        view.title = (view.title ?? '') + ' (Reordering)';
        this.treeDataProvider.toggleSortMode(true);
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.disableSortMode', () => {
        setContext(ContextKeys.SortMode, false);
        view.title = (view.title ?? '').replace(' (Reordering)', '');
        this.treeDataProvider.toggleSortMode(false);
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.viewAsList', () =>
        this.setViewMode(view, 'list'),
      ),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.viewAsTree', () =>
        this.setViewMode(view, 'tree'),
      ),
    );

    this._register(
      vscode.workspace.onDidChangeTextDocument(e => {
        // A program writing the file on disk makes VS Code reload a clean document, which fires
        // this event too. Only a document that stays dirty has been changed by the user.
        if (e.contentChanges.length > 0 && e.document.isDirty) {
          this.stateExporter.recordEdit(e.document.uri.toString());
        }
      }),
    );
    this._register(
      vscode.workspace.onDidSaveTextDocument(document => {
        this.stateExporter.recordSave(document.uri.toString());
      }),
    );

    this._register(
      vscode.window.tabGroups.onDidChangeTabs(e => {
        const openedTabsChanged = this.treeDataProvider.appendTabs(e.opened);
        const closedTabsChanged = this.treeDataProvider.closeTabs(e.closed);

        this.revealActiveTab(view, findActiveItem(e.changed));

        this.treeDataProvider.triggerRerender();
        const recentTabsChanged = this.refreshRecentTabs(this.getActiveNativeTab());
        if (!recentTabsChanged) {
          this.recentTabsTreeDataProvider.refresh();
        }
        if (openedTabsChanged || closedTabsChanged) {
          this.saveState(this.treeDataProvider.getState());
          this.groupColorDecorationProvider.refresh();
        }
        this.stateExporter.refresh();
      }),
    );

    this._register(
      view.onDidChangeVisibility(e => {
        if (e.visible) {
          this.revealActiveTab(view, this.getActiveNativeTab());
        }
      }),
    );

    this._register(
      vscode.window.tabGroups.onDidChangeTabGroups(() => {
        this.refreshRecentTabs(this.getActiveNativeTab());
      }),
    );

    this._register(
      recentView.onDidChangeSelection(e => {
        const selectedTab = getSelectedTab(e.selection);
        this.selectedTabView = 'recent';
        if (selectedTab) {
          this.exclusiveHandle.run(
            () => asPromise(this.treeDataProvider.activate(selectedTab)),
            ExclusiveHandlePriority.UserAction,
          );
        }
      }),
    );

    this._register(
      view.onDidChangeSelection(e => {
        const item = e.selection.length > 0 ? e.selection[e.selection.length - 1] : undefined;
        const selectedTab = getSelectedTab(e.selection);
        this.selectedTabView = 'tabs';
        this.selectedGroup = item && isGroup(item) ? item : undefined;
        setContext(ContextKeys.SelectedGroup, Boolean(this.selectedGroup));

        if (selectedTab) {
          this.exclusiveHandle.run(
            () => asPromise(this.treeDataProvider.activate(selectedTab)),
            ExclusiveHandlePriority.UserAction,
          );
        }
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.collapseAll', async () => {
        const firstExpandableItem = this.treeDataProvider.getExpandableItems()[0];
        await collapseAllTreeItems(
          view,
          () => vscode.commands.executeCommand('list.collapseAll'),
          firstExpandableItem,
        );
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.expandAll', async () => {
        const expandableItems = this.treeDataProvider.getExpandableItems();
        const firstExpandableItem = expandableItems[0];
        if (firstExpandableItem) {
          await focusTreeItem(view, firstExpandableItem);
        }
        await expandAllTreeItems(view, expandableItems, () => true);
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.savedGroups.collapseAll', async () => {
        this.expandedSavedGroupIds.clear();
        await setContext(ContextKeys.SavedGroupsAllExpanded, false);
        const savedGroups = this.savedGroupsTreeDataProvider.getChildren();
        const firstSavedGroup = savedGroups.find(item => 'tabs' in item && item.tabs.length > 0);
        await collapseAllTreeItems(
          savedGroupsView,
          () => vscode.commands.executeCommand('list.collapseAll'),
          firstSavedGroup,
        );
      }),
    );

    this._register(
      vscode.commands.registerCommand('tabsTreeView.savedGroups.expandAll', async () => {
        this.expandedSavedGroupIds.clear();
        const savedGroups = this.savedGroupsTreeDataProvider.getChildren();
        const firstSavedGroup = savedGroups.find(item => 'tabs' in item && item.tabs.length > 0);
        if (firstSavedGroup) {
          await focusTreeItem(savedGroupsView, firstSavedGroup);
        }
        await expandAllTreeItems(
          savedGroupsView,
          savedGroups,
          item => 'tabs' in item && item.tabs.length > 0,
          { select: false },
          item => {
            if ('tabs' in item) {
              this.expandedSavedGroupIds.add(item.id);
            }
          },
        );
        await this.updateSavedGroupsExpansionContext();
      }),
    );

    this._register(
      savedGroupsView.onDidExpandElement(element => {
        if ('tabs' in element.element) {
          this.expandedSavedGroupIds.add(element.element.id);
          void this.updateSavedGroupsExpansionContext();
        }
      }),
    );

    this._register(
      savedGroupsView.onDidCollapseElement(element => {
        if ('tabs' in element.element) {
          this.expandedSavedGroupIds.delete(element.element.id);
          void this.updateSavedGroupsExpansionContext();
        }
      }),
    );

    this._register(
      view.onDidExpandElement(element => {
        if (isGroup(element.element)) {
          this.treeDataProvider.setCollapsedState(element.element, false);
          this.saveState(this.treeDataProvider.getState());
          setContext(ContextKeys.AllCollapsed, false);
        }
      }),
    );

    this._register(
      view.onDidCollapseElement(element => {
        if (isGroup(element.element)) {
          this.treeDataProvider.setCollapsedState(element.element, true);
          this.saveState(this.treeDataProvider.getState());
          setContext(ContextKeys.AllCollapsed, this.treeDataProvider.isAllCollapsed());
        }
      }),
    );
  }

  /** Handles `vscode://raddessi.tab-group/open?payload=<payload>`, as read by `parseOpenPayload`. */
  private async handleUri(uri: vscode.Uri): Promise<void> {
    if (uri.path !== '/open') {
      void vscode.window.showErrorMessage(`Tab Group cannot handle the link path "${uri.path}".`);
      return;
    }

    const request = parseOpenPayload(new URLSearchParams(uri.query).get('payload') ?? '');
    if (!request) {
      void vscode.window.showErrorMessage(
        'Tab Group could not read the files to open from the link.',
      );
      return;
    }
    await this.addToGroup(request.group, request.paths);
  }

  /**
   * Opens each file and moves its tab into the group at `groupPath` (a slash-separated string or
   * a list of levels), creating any missing level. A file already open in another group moves.
   */
  private async addToGroup(
    groupPath: string | readonly GroupPathLevel[],
    files: ReadonlyArray<vscode.Uri | string>,
  ): Promise<Group | undefined> {
    const levels = typeof groupPath === 'string' ? groupPath.split('/') : groupPath;
    if (!levels.some(level => getGroupPathLabel(level))) {
      void vscode.window.showErrorMessage('Tab Group needs a group to add files to.');
      return undefined;
    }

    const tabs: Tab[] = [];
    const failedFiles: string[] = [];
    for (const file of files) {
      const fileUri = typeof file === 'string' ? toFileUri(file) : file;
      if (!fileUri) {
        failedFiles.push(`${String(file)} (not an absolute path)`);
        continue;
      }
      try {
        await vscode.commands.executeCommand('vscode.open', fileUri, { preview: false });
      } catch (error) {
        console.error('Failed to open file for tab group', error);
      }

      const nativeTab = this.findNativeTabForResource(fileUri);
      if (nativeTab) {
        this.treeDataProvider.appendTabs([nativeTab]);
      }
      const tab = nativeTab && this.treeDataProvider.getTab(nativeTab);
      if (tab) {
        tabs.push(tab);
      } else {
        failedFiles.push(fileUri.scheme === 'file' ? fileUri.fsPath : fileUri.toString());
      }
    }

    if (failedFiles.length > 0) {
      void vscode.window.showWarningMessage(`Tab Group could not open: ${failedFiles.join(', ')}.`);
    }
    if (tabs.length === 0) {
      return undefined;
    }

    const group = this.treeDataProvider.addTabsToGroupPath(levels, tabs);
    setContext(ContextKeys.AllCollapsed, this.treeDataProvider.isAllCollapsed());
    return group;
  }

  private findNativeTabForResource(resource: vscode.Uri): vscode.Tab | undefined {
    const key = resource.toString();
    const matches = this.getNativeTabs().filter(nativeTab => {
      const input = nativeTab.input;
      return (
        (input instanceof vscode.TabInputText ||
          input instanceof vscode.TabInputCustom ||
          input instanceof vscode.TabInputNotebook) &&
        input.uri.toString() === key
      );
    });
    return matches.find(nativeTab => nativeTab.isActive) ?? matches[0];
  }

  private async sortTabs(direction: TabSortDirection, target?: TreeElement): Promise<void> {
    const group = target && isGroup(target) ? target : undefined;
    this.treeDataProvider.sortTabs(direction, group);
    if (!group) {
      await setContext(ContextKeys.NextRootSortAscending, direction === 'descending');
    }
  }

  private async sortSavedGroups(direction: TabSortDirection): Promise<void> {
    const saved = await this.persistSavedGroups(savedGroups => {
      const sortedSavedGroups = sortSavedGroupSnapshots(savedGroups, direction);
      const changed = sortedSavedGroups.some(
        (savedGroup, index) => savedGroup !== savedGroups[index],
      );
      return changed ? sortedSavedGroups : savedGroups;
    }, 'Could not sort saved tab groups.');
    if (!saved) {
      return;
    }

    await setContext(ContextKeys.NextSavedGroupsSortAscending, direction === 'descending');
  }

  private async updateSavedGroupsExpansionContext(): Promise<void> {
    const savedGroupIds = new Set(this.getSavedGroups().map(savedGroup => savedGroup.id));
    for (const savedGroupId of this.expandedSavedGroupIds) {
      if (!savedGroupIds.has(savedGroupId)) {
        this.expandedSavedGroupIds.delete(savedGroupId);
      }
    }

    const allExpanded =
      savedGroupIds.size > 0 &&
      [...savedGroupIds].every(savedGroupId => this.expandedSavedGroupIds.has(savedGroupId));
    await setContext(ContextKeys.SavedGroupsAllExpanded, allExpanded);
  }

  private async saveGroup(group: Group): Promise<void> {
    await this.saveTabsAsGroup(group, this.treeDataProvider.getDescendantTabs(group));
  }

  private async saveFolder(folder: Folder): Promise<void> {
    const tabs = this.collectFolderTabs(folder);
    if (tabs.length === 0) {
      void vscode.window.showWarningMessage('Cannot save a folder that contains no tabs.');
      return;
    }

    await this.saveTabsAsGroup(
      { id: `saved-folder:${folder.id}`, label: folder.label, colorId: '', collapsed: false },
      tabs,
    );
  }

  private getColorSwatch(color: GroupColorOption): { light: vscode.Uri; dark: vscode.Uri } {
    const { light, dark } = getColorSwatchPaths(color);
    return {
      light: vscode.Uri.joinPath(this.extensionUri, light),
      dark: vscode.Uri.joinPath(this.extensionUri, dark),
    };
  }

  private collectFolderTabs(folder: Folder): Tab[] {
    const tabs: Tab[] = [];
    for (const child of folder.children) {
      if (isTab(child)) {
        tabs.push(child);
      } else if (isFolder(child)) {
        tabs.push(...this.collectFolderTabs(child));
      }
    }

    return tabs;
  }

  private async saveTabsAsGroup(
    source: Pick<Group, 'id' | 'label' | 'colorId' | 'collapsed'>,
    groupTabs: readonly Tab[],
  ): Promise<void> {
    const nativeTabs: vscode.Tab[] = [];
    for (const tab of groupTabs) {
      const nativeTab = getNativeTabs(tab)[0];
      if (!nativeTab) {
        void vscode.window.showWarningMessage(
          'Cannot save this group because one or more tabs are no longer open.',
        );
        return;
      }
      nativeTabs.push(nativeTab);
    }

    if (nativeTabs.length === 0) {
      void vscode.window.showWarningMessage('Cannot save an empty group.');
      return;
    }

    const tabs = filterRestorableTabs(nativeTabs.map(toSavedTab));
    if (tabs.length === 0) {
      void vscode.window.showWarningMessage(
        'Cannot save this group because it contains no restorable tabs.',
      );
      return;
    }

    const skippedTabCount = nativeTabs.length - tabs.length;
    const skippedTabsMessage =
      skippedTabCount === 0
        ? ''
        : ` Skipped ${skippedTabCount} tab${skippedTabCount === 1 ? '' : 's'} that cannot be restored.`;

    let successMessage = '';
    const saved = await this.persistSavedGroups(
      savedGroups => {
        const result = upsertSavedGroupSnapshot(savedGroups, source, tabs);
        successMessage = `${result.updated ? 'Updated' : 'Saved'} tab group "${result.savedGroup.name}".${skippedTabsMessage}`;
        return result.savedGroups;
      },
      `Could not save tab group "${getSavedGroupName(source.label)}".`,
    );
    if (saved) {
      void vscode.window.showInformationMessage(successMessage);
    }
  }

  private async updateSavedGroupName(group: Group): Promise<void> {
    const saved = await this.persistSavedGroups(
      savedGroups => {
        const existingGroup = findSavedGroupForSource(savedGroups, group.id);
        const nextName = getSavedGroupName(group.label);
        if (
          !existingGroup ||
          (existingGroup.name === nextName && existingGroup.groupLabel === group.label)
        ) {
          return savedGroups;
        }
        return updateSavedGroupSnapshotName(savedGroups, group.id, group.label);
      },
      `Could not update saved tab group "${getSavedGroupName(group.label)}".`,
    );
    if (!saved) {
      return;
    }
  }

  private async restoreSavedGroup(selectedSavedGroup?: SavedGroup): Promise<void> {
    const savedGroup =
      selectedSavedGroup ?? (await this.pickSavedGroup('Choose a saved tab group to restore'));
    if (!savedGroup) {
      return;
    }

    const result = await this.restoreSavedGroupTabs(savedGroup);
    this.showRestoreResult(savedGroup, result);
  }

  private async restoreSavedGroupTabs(savedGroup: SavedGroup): Promise<SavedGroupRestoreResult> {
    const tabs: Tab[] = [];
    const failedTabs: SavedTab[] = [];
    for (const savedTab of savedGroup.tabs) {
      const tabId = getSavedTabId(savedTab);
      let nativeTab = this.findNativeTab(tabId);
      if (!nativeTab) {
        try {
          await reopenSavedTab(savedTab);
          nativeTab = this.findNativeTab(tabId);
        } catch (error) {
          console.error('Failed to restore saved tab', error);
        }
      }

      if (!nativeTab) {
        failedTabs.push(savedTab);
        continue;
      }

      this.treeDataProvider.appendTabs([nativeTab]);
      const tab = this.treeDataProvider.getTab(nativeTab);
      if (tab) {
        tabs.push(tab);
      } else {
        failedTabs.push(savedTab);
      }
    }

    const sourceGroup = savedGroup.sourceGroupId
      ? this.treeDataProvider.getGroup(savedGroup.sourceGroupId)
      : undefined;
    const retainedTabIds =
      sourceGroup?.children
        .filter(isTab)
        .flatMap(tab =>
          getNativeTabs(tab).some(nativeTab => toSavedTab(nativeTab) === undefined) ? [tab.id] : [],
        ) ?? [];
    const restoredGroup = this.treeDataProvider.restoreGroup(
      tabs,
      {
        colorId: savedGroup.colorId,
        label: savedGroup.groupLabel,
        collapsed: savedGroup.collapsed,
      },
      savedGroup.sourceGroupId,
      retainedTabIds,
    );
    if (!restoredGroup) {
      return { restoredTabIds: [], failedTabs };
    }

    setContext(ContextKeys.AllCollapsed, this.treeDataProvider.isAllCollapsed());
    return { restoredTabIds: tabs.map(tab => tab.id), failedTabs };
  }

  private showRestoreResult(savedGroup: SavedGroup, result: SavedGroupRestoreResult): void {
    if (result.restoredTabIds.length === 0) {
      void vscode.window.showErrorMessage(`Could not restore tab group "${savedGroup.name}".`);
      return;
    }

    if (result.failedTabs.length > 0) {
      const failedTabLabels = result.failedTabs.map(getSavedTabLabel).join(', ');
      void vscode.window.showWarningMessage(
        `Restored "${savedGroup.name}", but could not open: ${failedTabLabels}.`,
      );
      return;
    }

    void vscode.window.showInformationMessage(`Restored tab group "${savedGroup.name}".`);
  }

  private async restoreAllSavedGroups(): Promise<void> {
    const savedGroups = this.getSavedGroups();
    if (savedGroups.length === 0) {
      void vscode.window.showInformationMessage('No saved tab groups are available.');
      return;
    }

    const restoredTabIds = new Set<string>();
    let restoredGroupCount = 0;
    let overlappingTabCount = 0;
    let failedTabCount = 0;
    for (const savedGroup of savedGroups) {
      const tabs = savedGroup.tabs.filter(savedTab => !restoredTabIds.has(getSavedTabId(savedTab)));
      overlappingTabCount += savedGroup.tabs.length - tabs.length;
      if (tabs.length === 0) {
        continue;
      }

      const result = await this.restoreSavedGroupTabs({ ...savedGroup, tabs });
      result.restoredTabIds.forEach(tabId => restoredTabIds.add(tabId));
      failedTabCount += result.failedTabs.length;
      if (result.restoredTabIds.length > 0) {
        restoredGroupCount++;
      }
    }

    const message = `Restored ${restoredGroupCount} of ${savedGroups.length} saved tab groups.`;
    if (overlappingTabCount > 0 || restoredGroupCount !== savedGroups.length) {
      const details = [];
      if (overlappingTabCount > 0) {
        details.push('Shared tabs stayed with the first matching saved group.');
      }
      if (failedTabCount > 0) {
        details.push(
          `Could not restore ${failedTabCount} saved tab${failedTabCount === 1 ? '' : 's'}.`,
        );
      }
      if (restoredGroupCount !== savedGroups.length) {
        details.push('Some snapshots had no restorable tabs.');
      }
      void vscode.window.showWarningMessage(`${message} ${details.join(' ')}`);
      return;
    }

    void vscode.window.showInformationMessage(message);
  }

  private async deleteSavedGroup(selectedSavedGroup?: SavedGroup): Promise<void> {
    const savedGroup =
      selectedSavedGroup ?? (await this.pickSavedGroup('Choose a saved tab group to delete'));
    if (!savedGroup) {
      return;
    }

    const choice = await vscode.window.showWarningMessage(
      `Delete the saved tab group "${savedGroup.name}"?`,
      { modal: true },
      'Delete',
    );
    if (choice !== 'Delete') {
      return;
    }

    await this.saveSavedGroups(
      savedGroups => savedGroups.filter(candidate => candidate.id !== savedGroup.id),
      `Deleted saved tab group "${savedGroup.name}".`,
      `Could not delete tab group "${savedGroup.name}".`,
    );
  }

  private async deleteAllSavedGroups(): Promise<void> {
    const savedGroups = this.getSavedGroups();
    if (savedGroups.length === 0) {
      void vscode.window.showInformationMessage('No saved tab groups are available.');
      return;
    }

    const choice = await vscode.window.showWarningMessage(
      `Delete all ${savedGroups.length} saved tab groups?`,
      { modal: true },
      'Delete All',
    );
    if (choice !== 'Delete All') {
      return;
    }

    await this.saveSavedGroups(
      () => [],
      `Deleted ${savedGroups.length} saved tab groups.`,
      'Could not delete all saved tab groups.',
    );
  }

  private async pickSavedGroup(placeHolder: string): Promise<SavedGroup | undefined> {
    const savedGroups = this.getSavedGroups();
    if (savedGroups.length === 0) {
      void vscode.window.showInformationMessage('No saved tab groups are available.');
      return undefined;
    }

    const selected = await vscode.window.showQuickPick<SavedGroupQuickPickItem>(
      savedGroups.map(savedGroup => ({
        label: savedGroup.name,
        description: `${savedGroup.tabs.length} tab${savedGroup.tabs.length === 1 ? '' : 's'}`,
        savedGroup,
      })),
      { placeHolder },
    );
    return selected?.savedGroup;
  }

  private getSavedGroups(): readonly SavedGroup[] {
    return this.savedGroupsStore.load() ?? [];
  }

  private revealActiveTab(
    view: vscode.TreeView<TreeElement>,
    activeTab: vscode.Tab | undefined,
  ): void {
    if (!activeTab || !view.visible) {
      return;
    }

    const tab = this.treeDataProvider.getTab(activeTab);
    if (!tab) {
      return;
    }

    const group = this.treeDataProvider.getGroup(tab.groupId);
    let hasCollapsedAncestor = false;
    for (
      let ancestor = group;
      ancestor;
      ancestor = this.treeDataProvider.getGroup(ancestor.parentId)
    ) {
      hasCollapsedAncestor ||= ancestor.collapsed;
    }
    this.exclusiveHandle.run(() =>
      selectTreeItem(view, tab, hasCollapsedAncestor ? group : undefined),
    );
  }

  private async setViewMode(view: vscode.TreeView<TreeElement>, viewMode: ViewMode): Promise<void> {
    if (this.treeDataProvider.getViewMode() === viewMode) {
      return;
    }

    if (viewMode === 'tree' && this.treeDataProvider.isSortMode()) {
      setContext(ContextKeys.SortMode, false);
      view.title = (view.title ?? '').replace(' (Reordering)', '');
      this.treeDataProvider.toggleSortMode(false);
    }

    this.treeDataProvider.setViewMode(viewMode);
    await setContext(ContextKeys.ViewMode, viewMode);
    void this.persist(
      () => this.workspaceStateStore.saveViewMode(viewMode),
      'Could not save tab view mode.',
    );
  }

  private async saveSavedGroups(
    mutator: (savedGroups: readonly SavedGroup[]) => readonly SavedGroup[],
    successMessage: string,
    failureMessage: string,
  ): Promise<void> {
    const saved = await this.persistSavedGroups(mutator, failureMessage);
    if (!saved) {
      return;
    }

    void vscode.window.showInformationMessage(successMessage);
  }

  private async persistSavedGroups(
    mutator: (savedGroups: readonly SavedGroup[]) => readonly SavedGroup[],
    failureMessage: string,
  ): Promise<readonly SavedGroup[] | undefined> {
    let snapshot: readonly SavedGroup[] | undefined;
    const saved = await this.persist(async () => {
      snapshot = await this.savedGroupsStore.update(mutator);
    }, failureMessage);
    if (!saved || !snapshot) {
      return undefined;
    }

    void setContext(ContextKeys.HasSavedGroups, snapshot.length > 0);
    this.savedGroupsTreeDataProvider.refresh();
    void this.updateSavedGroupsExpansionContext();
    return snapshot;
  }

  private findNativeTab(tabId: string): vscode.Tab | undefined {
    return this.getNativeTabs().find(nativeTab => {
      try {
        return getNormalizedTabId(nativeTab) === tabId;
      } catch {
        return false;
      }
    });
  }

  private initializeState(): Array<Tab | Group> {
    const jsonItems = this.workspaceStateStore.load() ?? [];
    return this.mergeState(jsonItems, this.getNativeTabs());
  }

  private mergeState(jsonItems: Array<Tab | Group>, nativeTabs: vscode.Tab[]): Array<Tab | Group> {
    // Keeps persisted items whose native tabs are still open, consuming each matched native tab.
    const mergeItems = (items: Array<Tab | Group>): Array<Tab | Group> => {
      const merged: Array<Tab | Group> = [];
      for (const item of items) {
        if (isGroup(item)) {
          const children = mergeItems(item.children);
          if (children.length > 0) {
            merged.push({ ...item, children });
          }
          continue;
        }

        const nativeTab = this.findCorrespondingTab(nativeTabs, item);
        if (nativeTab) {
          merged.push(this.withNormalizedTabId(item, nativeTab));
          nativeTabs = this.removeNativeTab(nativeTabs, nativeTab);
        }
      }
      return merged;
    };
    const mergedTabs = mergeItems(jsonItems);

    const tabMap: Record<string, Tab> = {}; // if there are same resources in multiple tab group, add only one
    nativeTabs.forEach(tab => {
      try {
        const id = getNormalizedTabId(tab);
        if (!tabMap[id]) {
          tabMap[id] = { type: TreeItemType.Tab, groupId: null, id };
          mergedTabs.push(tabMap[id]);
        }
      } catch {
        // won't add unimplemented-typed tab into tree
      }
    });

    return mergedTabs;
  }

  private saveState(state: Array<Tab | Group>): void {
    const copyItem = (item: Tab | Group): Tab | Group =>
      isGroup(item) ? { ...item, children: item.children.map(copyItem) } : { ...item };
    const snapshot = state.map(copyItem);
    void setContext(ContextKeys.HasGroups, snapshot.some(isGroup));
    void this.persist(
      () => this.workspaceStateStore.save(snapshot),
      'Could not save tab group state.',
    );
  }

  private saveRecentTabs(): void {
    const snapshot = this.recentTabs.getState();
    void this.persist(
      () => this.workspaceStateStore.saveRecentTabs(snapshot),
      'Could not save recent tabs.',
    );
  }

  private persist(task: () => PromiseLike<void>, failureMessage: string): Promise<boolean> {
    return Promise.resolve()
      .then(task)
      .then(
        () => true,
        error => {
          console.error(failureMessage, error);
          void vscode.window.showErrorMessage(failureMessage);
          return false;
        },
      );
  }

  private refreshRecentTabs(activeTab: vscode.Tab | undefined): boolean {
    const nativeTabIds = this.collectNativeTabIds(this.getNativeTabs());

    let changed = this.recentTabs.reconcile([...nativeTabIds]);
    if (activeTab) {
      try {
        const tabId = getNormalizedTabId(activeTab);
        if (nativeTabIds.has(tabId)) {
          changed = this.recentTabs.touch(tabId) || changed;
        }
      } catch {
        // skip unsupported tab inputs
      }
    }

    if (changed) {
      this.saveRecentTabs();
      this.recentTabsTreeDataProvider.refresh();
    }
    return changed;
  }

  private getNativeTabs(): vscode.Tab[] {
    return vscode.window.tabGroups.all.flatMap(tabGroup => tabGroup.tabs);
  }

  private getActiveNativeTab(): vscode.Tab | undefined {
    return vscode.window.tabGroups.activeTabGroup?.activeTab;
  }

  private collectNativeTabIds(nativeTabs: readonly vscode.Tab[]): Set<string> {
    const nativeTabIds = new Set<string>();
    nativeTabs.forEach(nativeTab => {
      try {
        nativeTabIds.add(getNormalizedTabId(nativeTab));
      } catch {
        // skip unsupported tab inputs
      }
    });
    return nativeTabIds;
  }

  private isCorrespondingTab(tab: vscode.Tab, jsonTab: Tab): boolean {
    return matchesTabId(tab, jsonTab.id);
  }

  private findCorrespondingTab(
    nativeTabs: readonly vscode.Tab[],
    jsonTab: Tab,
  ): vscode.Tab | undefined {
    return nativeTabs.find(nativeTab => this.isCorrespondingTab(nativeTab, jsonTab));
  }

  private removeNativeTab(nativeTabs: readonly vscode.Tab[], nativeTab: vscode.Tab): vscode.Tab[] {
    const tabId = getNormalizedTabId(nativeTab);
    return nativeTabs.filter(tab => {
      try {
        return getNormalizedTabId(tab) !== tabId;
      } catch {
        return true;
      }
    });
  }

  private withNormalizedTabId(tab: Tab, nativeTab: vscode.Tab): Tab {
    return { ...tab, id: getNormalizedTabId(nativeTab) };
  }
}
