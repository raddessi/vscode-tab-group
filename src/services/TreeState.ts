import { randomUUID } from 'node:crypto';
import {
  Group,
  GroupPathLevel,
  Slot,
  TreeItemType,
  Tab,
  getGroupPathLabel,
  isGroup,
  isSlot,
  isTab,
  noGroupColor,
} from '../models/types';
import { safeRemove, sortItemsInPlace } from '../utils/arrays';
import { GroupColorId, getNextColorId } from '../utils/color';

export class TreeState {
  private root: Array<Tab | Group> = [];
  private groupMap: Record<string, Group> = {};
  private tabMap: Record<string, Tab> = {};
  /** Groups seen with no tab beneath them, so each is collapsed once, when it becomes empty. */
  private emptyGroupIds = new Set<string>();

  /**
   * Replaces the tree. Each item's `groupId` or `parentId` is set from its position, which also
   * accepts state persisted before groups could nest.
   */
  public setState(state: Array<Tab | Group>) {
    this.root = state;
    this.tabMap = {};
    this.groupMap = {};
    this.indexItems(this.root, null);
    this.emptyGroupIds = new Set(
      Object.values(this.groupMap)
        .filter(group => this.isEmptyGroup(group))
        .map(group => group.id),
    );
  }

  private indexItems(items: Array<Tab | Group>, containerId: string | null) {
    for (const item of items) {
      if (isTab(item)) {
        item.groupId = containerId;
        this.tabMap[item.id] = item;
        continue;
      }
      item.parentId = containerId;
      this.groupMap[item.id] = item;
      this.indexItems(item.children, item.id);
    }
  }

  public getState(): Array<Tab | Group> {
    this.collapseNewlyEmptyGroups();
    return this.root;
  }

  /** Whether no tab lies anywhere beneath the group. */
  public isEmptyGroup(group: Group): boolean {
    return this.getDescendantTabs(group).length === 0;
  }

  /**
   * Collapses each group that has lost its last tab since it was last seen. An empty group stays
   * in the tree, keeping its name, color and position, until it is removed explicitly.
   */
  private collapseNewlyEmptyGroups() {
    for (const group of Object.values(this.groupMap)) {
      if (!this.isEmptyGroup(group)) {
        this.emptyGroupIds.delete(group.id);
      } else if (!this.emptyGroupIds.has(group.id)) {
        group.collapsed = true;
        this.emptyGroupIds.add(group.id);
      }
    }
  }

  /** Removes the group with everything beneath it. */
  public removeGroup(group: Group) {
    this.detach(group);
    const forget = (item: Tab | Group) => {
      if (isTab(item)) {
        delete this.tabMap[item.id];
        return;
      }
      delete this.groupMap[item.id];
      this.emptyGroupIds.delete(item.id);
      item.children.forEach(forget);
    };
    forget(group);
  }

  getChildren(element?: Tab | Group): Array<Tab | Group> | null {
    if (!element) {
      this.collapseNewlyEmptyGroups();
      return this.root;
    }
    if (element.type === TreeItemType.Tab) {
      return null;
    }
    return element.children;
  }

  getParent(element: Tab | Group): Group | undefined {
    const containerId = this.getContainerId(element);
    return containerId === null ? undefined : this.groupMap[containerId];
  }

  /** Every tab beneath the group, at any depth, in display order. */
  public getDescendantTabs(group: Group): Tab[] {
    return group.children.flatMap(child =>
      isTab(child) ? [child] : this.getDescendantTabs(child),
    );
  }

  private getContainerId(item: Tab | Group): string | null {
    return isGroup(item) ? item.parentId : item.groupId;
  }

  private getContainer(containerId: string | null): Array<Tab | Group> {
    return containerId === null ? this.root : this.groupMap[containerId].children;
  }

  private setContainerId(item: Tab | Group, containerId: string | null) {
    if (isGroup(item)) {
      item.parentId = containerId;
    } else {
      item.groupId = containerId;
    }
  }

  /** Detaches the item from its container, leaving it ready to be inserted elsewhere. */
  private detach(item: Tab | Group) {
    safeRemove(this.getContainer(this.getContainerId(item)), item);
    this.setContainerId(item, null);
  }

  private insert(item: Tab | Group, containerId: string | null, index?: number) {
    const container = this.getContainer(containerId);
    this.setContainerId(item, containerId);
    container.splice(index ?? container.length, 0, item);
  }

  private move(item: Tab | Group, containerId: string | null, index?: number) {
    this.detach(item);
    this.insert(item, containerId, index);
  }

  /** Whether `candidate` is `group` or lies anywhere beneath it. */
  private isSelfOrDescendant(group: Group, candidate: Tab | Group): boolean {
    let groupId = isGroup(candidate) ? candidate.id : candidate.groupId;
    while (groupId !== null) {
      if (groupId === group.id) {
        return true;
      }
      groupId = this.groupMap[groupId]?.parentId ?? null;
    }
    return false;
  }

  private getUsedColorIds(): string[] {
    return Object.values(this.groupMap).map(group => group.colorId);
  }

  private getSiblingGroups(containerId: string | null, excludedGroupId?: string): Group[] {
    return this.getContainer(containerId)
      .filter(isGroup)
      .filter(group => group.id !== excludedGroupId);
  }

  private getDefaultGroupName(containerId: string | null, groupId?: string): string {
    const usedNames = new Set(
      this.getSiblingGroups(containerId, groupId).map(group => group.label.trim()),
    );
    let number = 1;
    while (usedNames.has(`Group ${number}`)) {
      number++;
    }
    return `Group ${number}`;
  }

  private createGroup(
    containerId: string | null,
    {
      id,
      colorId,
      label,
      collapsed,
    }: Partial<Pick<Group, 'id' | 'colorId' | 'label' | 'collapsed'>> = {},
  ): Group {
    const group: Group = {
      type: TreeItemType.Group,
      id: id ?? randomUUID(),
      parentId: containerId,
      colorId: colorId ?? getNextColorId(this.getUsedColorIds()),
      label: label ?? this.getDefaultGroupName(containerId),
      children: [],
      collapsed: collapsed ?? false,
    };
    this.groupMap[group.id] = group;
    return group;
  }

  public group(target: Tab | Group, tabs: Tab[]) {
    if (tabs.length === 0) {
      return;
    }

    if (isGroup(target)) {
      tabs.forEach(tab => this.move(tab, target.id));
      return;
    }

    if (target.groupId) {
      const group = this.groupMap[target.groupId];
      const index = group.children.indexOf(target);
      tabs.forEach(tab => this.move(tab, group.id, index));
      return;
    }

    const group = this.createGroup(null);
    this.root.splice(this.root.indexOf(target), 1, group);
    this.insert(target, group.id);

    tabs.forEach(tab => this.move(tab, group.id));
  }

  /**
   * Creates a group where the first tab sits, in that tab's group or the root, and moves the tabs
   * into it in order. Returns undefined when there are no tabs.
   */
  public groupInNewGroup(tabs: Tab[]): Group | undefined {
    if (tabs.length === 0) {
      return undefined;
    }
    const containerId = tabs[0].groupId;
    const group = this.createGroup(containerId);
    this.insert(group, containerId, this.getContainer(containerId).indexOf(tabs[0]));
    tabs.forEach(tab => this.move(tab, group.id));
    return group;
  }

  /**
   * Moves groups dropped onto `target`: into a target group as its last children, into a target
   * tab's container just before the tab, or to the end of the root when there is no target.
   * Returns false, changing nothing, when any move would place a group inside itself.
   */
  public nestGroups(target: Tab | Group | undefined, groups: Group[]): boolean {
    const movedGroups = groups.filter(
      group => !groups.some(other => other !== group && this.isSelfOrDescendant(other, group)),
    );
    if (movedGroups.length === 0) {
      return false;
    }
    if (target && movedGroups.some(group => this.isSelfOrDescendant(group, target))) {
      return false;
    }

    if (!target) {
      movedGroups.forEach(group => this.move(group, null));
      return true;
    }

    if (isGroup(target)) {
      movedGroups.forEach(group => this.move(group, target.id));
      return true;
    }

    movedGroups.forEach(group => {
      this.detach(group);
      this.insert(group, target.groupId, this.getContainer(target.groupId).indexOf(target));
    });
    return true;
  }

  /**
   * Moves groups that share `target`'s parent to just before `target`, keeping their display
   * order. Returns false, changing nothing, unless every group is a sibling of `target`.
   */
  public placeGroupsBefore(target: Group, groups: Group[]): boolean {
    const movedGroups = groups.filter(group => group !== target);
    if (movedGroups.length === 0 || movedGroups.some(group => group.parentId !== target.parentId)) {
      return false;
    }

    const container = this.getContainer(target.parentId);
    movedGroups.sort((a, b) => container.indexOf(a) - container.indexOf(b));
    movedGroups.forEach(group => this.detach(group));
    movedGroups.forEach(group => this.insert(group, target.parentId, container.indexOf(target)));
    return true;
  }

  /**
   * The groups that `groups` can move into, in display order, each with its labels from the top
   * level down. The moved groups and everything beneath them are left out.
   */
  public getMoveTargets(groups: Group[]): Array<{ group: Group; path: string[] }> {
    const targets: Array<{ group: Group; path: string[] }> = [];
    const visit = (items: Array<Tab | Group>, parentPath: string[]) => {
      for (const item of items) {
        if (!isGroup(item) || groups.includes(item)) {
          continue;
        }
        const path = [...parentPath, item.label];
        targets.push({ group: item, path });
        visit(item.children, path);
      }
    };
    visit(this.root, []);
    return targets;
  }

  /**
   * Returns the group reached by following `levels` down from the root, matching each label
   * against sibling group names and creating any level that is missing at the end of its
   * container. Returns undefined when `levels` holds no non-blank label.
   *
   * A created level takes its explicit `color`. Without one, the first subgroup of a colored
   * group takes the parent's color, and any other group a random least-used color. An existing
   * group keeps its color.
   */
  public ensureGroupPath(levels: readonly GroupPathLevel[]): Group | undefined {
    let group: Group | undefined;
    for (const level of levels) {
      const label = getGroupPathLabel(level);
      if (!label) {
        continue;
      }
      const containerId = group?.id ?? null;
      const color = typeof level === 'string' ? undefined : level.color;
      group =
        this.getSiblingGroups(containerId).find(sibling => sibling.label.trim() === label) ??
        this.appendGroup(containerId, label, this.getPathGroupColorId(group, color));
    }
    return group;
  }

  /**
   * The color for a group a path creates in `parent`, or undefined for a random least-used color.
   */
  private getPathGroupColorId(parent: Group | undefined, color: string | undefined) {
    if (color !== undefined) {
      return color === noGroupColor ? '' : color;
    }
    if (parent?.colorId && this.getSiblingGroups(parent.id).length === 0) {
      return parent.colorId;
    }
    return undefined;
  }

  private appendGroup(containerId: string | null, label: string, colorId?: string): Group {
    const group = this.createGroup(containerId, { label, colorId });
    this.getContainer(containerId).push(group);
    return group;
  }

  public restoreGroup(
    tabs: Tab[],
    { colorId, label, collapsed }: Pick<Group, 'colorId' | 'label' | 'collapsed'>,
    sourceGroupId?: string,
    retainedTabIds: readonly string[] = [],
  ): Group | undefined {
    if (tabs.length === 0) {
      return undefined;
    }

    const group = sourceGroupId ? this.groupMap[sourceGroupId] : undefined;
    if (group) {
      const savedTabIds = new Set(tabs.map(tab => tab.id));
      const retainedIds = new Set([...savedTabIds, ...retainedTabIds]);
      this.removeTabsFromGroup(
        group.children
          .filter(isTab)
          .filter(tab => !retainedIds.has(tab.id))
          .reverse(),
      );
      group.colorId = colorId;
      group.label = label;
      group.collapsed = collapsed;
      tabs.forEach(tab => this.move(tab, group.id));
      return group;
    }

    const restoredGroup = this.createGroup(null, { id: sourceGroupId, colorId, label, collapsed });
    this.root.push(restoredGroup);
    tabs.forEach(tab => this.move(tab, restoredGroup.id));
    return restoredGroup;
  }

  /**
   * Moves each grouped tab one level up, just after its group, or to the end of the root when
   * `pushBack` is set.
   */
  public removeTabsFromGroup(tabs: Tab[], pushBack: boolean = false) {
    tabs.forEach(tab => {
      if (tab.groupId === null) {
        return;
      }
      if (pushBack) {
        this.move(tab, null);
        return;
      }
      const group = this.groupMap[tab.groupId];
      this.detach(tab);
      this.insert(tab, group.parentId, this.getContainer(group.parentId).indexOf(group) + 1);
    });
  }

  public appendTab(tabId: string) {
    if (!this.tabMap[tabId]) {
      this.tabMap[tabId] = {
        type: TreeItemType.Tab,
        groupId: null,
        id: tabId,
      };
      this.root.push(this.tabMap[tabId]);
    }
  }

  public deleteTab(tabId: string) {
    const tab = this.tabMap[tabId];
    this.detach(tab);
    delete this.tabMap[tabId];
  }

  public getTab(tabId: string): Tab | undefined {
    return this.tabMap[tabId];
  }

  public getGroup(groupId: string): Group | undefined {
    return this.groupMap[groupId];
  }

  public validateGroupName(group: Group, input: string): string | undefined {
    const label = input.trim();
    if (
      label.length > 0 &&
      this.getSiblingGroups(group.parentId, group.id).some(
        sibling => sibling.label.trim() === label,
      )
    ) {
      return 'A group with this name already exists.';
    }
    return undefined;
  }

  public renameGroup(group: Group, input: string): boolean {
    if (this.validateGroupName(group, input)) {
      return false;
    }
    group.label = input.trim() || this.getDefaultGroupName(group.parentId, group.id);
    return true;
  }

  public setGroupColor(groupId: string, colorId: GroupColorId | ''): void {
    const group = this.groupMap[groupId];
    if (group) {
      group.colorId = colorId;
    }
  }

  /** Dissolves the group, putting its tabs and subgroups in its place in its container. */
  public ungroup(group: Group): void {
    const container = this.getContainer(group.parentId);
    const children = group.children.splice(0);
    children.forEach(child => this.setContainerId(child, group.parentId));
    container.splice(container.indexOf(group), 1, ...children);
    delete this.groupMap[group.id];
  }

  public sort(target: Tab | Group | Slot | undefined, draggeds: Array<Tab | Group>): boolean {
    if (draggeds.length === 0) {
      return false;
    }

    const targetContainerId = this.getSortContainerId(target);
    if (draggeds.some(dragged => this.getContainerId(dragged) !== targetContainerId)) {
      return false;
    }

    if (!target || isSlot(target)) {
      this.pushBack(targetContainerId, draggeds);
    } else {
      this.moveTo(target, draggeds);
    }
    return true;
  }

  /** Sorts the tabs of one container (the root when `groupId` is omitted), leaving its groups in place. */
  public sortTabs(compare: (leftTab: Tab, rightTab: Tab) => number, groupId?: string): boolean {
    const containerId = groupId ?? null;
    if (containerId !== null && !this.groupMap[containerId]) {
      return false;
    }
    return this.sortContainerItems(containerId, isTab, compare);
  }

  public sortAllTabs(compare: (leftTab: Tab, rightTab: Tab) => number): boolean {
    let changed = this.sortTabs(compare);
    for (const group of Object.values(this.groupMap)) {
      changed = this.sortTabs(compare, group.id) || changed;
    }
    return changed;
  }

  /**
   * Sorts the groups of one container, leaving its tabs in place, or of every container when
   * `groupId` is omitted.
   */
  public sortGroups(
    compare: (leftGroup: Group, rightGroup: Group) => number,
    groupId?: string,
  ): boolean {
    if (groupId !== undefined) {
      return this.groupMap[groupId] ? this.sortContainerItems(groupId, isGroup, compare) : false;
    }

    let changed = this.sortContainerItems(null, isGroup, compare);
    for (const group of Object.values(this.groupMap)) {
      changed = this.sortContainerItems(group.id, isGroup, compare) || changed;
    }
    return changed;
  }

  /** Sorts the items of one kind within a container, keeping the positions held by that kind. */
  private sortContainerItems<T extends Tab | Group>(
    containerId: string | null,
    isKind: (item: Tab | Group) => item is T,
    compare: (left: T, right: T) => number,
  ): boolean {
    const container = this.getContainer(containerId);
    const items = container.filter(isKind);
    if (!sortItemsInPlace(items, compare)) {
      return false;
    }
    let itemIndex = 0;
    container.forEach((item, index) => {
      if (isKind(item)) {
        container[index] = items[itemIndex++];
      }
    });
    return true;
  }

  private getSortContainerId(item: Tab | Group | Slot | undefined): string | null {
    if (!item) {
      return null;
    }
    return isSlot(item) ? item.groupId : this.getContainerId(item);
  }

  /** Moves the dragged items just before the target, within the target's container. */
  public moveTo(target: Tab | Group, draggeds: Array<Tab | Group>) {
    const containerId = this.getContainerId(target);
    draggeds.forEach(dragged => this.detach(dragged));
    const index = this.getContainer(containerId).indexOf(target);
    draggeds.forEach((dragged, offset) => this.insert(dragged, containerId, index + offset));
  }

  /** Moves the dragged items to the end of a container. */
  public pushBack(containerId: string | null, draggeds: Array<Tab | Group>) {
    draggeds.forEach(dragged => this.move(dragged, containerId));
  }

  public isAllCollapsed(): boolean {
    return Object.values(this.groupMap).every(group => group.collapsed);
  }

  public setCollapsedState(group: Group, collapsed: boolean) {
    this.groupMap[group.id].collapsed = collapsed;
  }
}
