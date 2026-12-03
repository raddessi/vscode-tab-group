import { describe, expect, test } from '@jest/globals';
import { Group, isGroup, isTab, Tab, TreeItemType } from '../models/types';
import { TreeState } from '../services/TreeState';

function createTab(id: string): Tab {
  return {
    type: TreeItemType.Tab,
    groupId: null,
    id,
  };
}

function createGroup(id: string): Group {
  return {
    type: TreeItemType.Group,
    parentId: null,
    children: [],
    colorId: '',
    id,
    label: id,
    collapsed: false,
  };
}

function nest(parent: Group, ...children: Array<Tab | Group>): Group {
  for (const child of children) {
    if (isGroup(child)) {
      child.parentId = parent.id;
    } else {
      child.groupId = parent.id;
    }
  }
  parent.children = children;
  return parent;
}

describe('TreeState grouping', () => {
  test('groups a tab dropped onto another root tab', () => {
    const a = createTab('A');
    const b = createTab('B');
    const c = createTab('C');
    const treeState = new TreeState();
    treeState.setState([a, b, c]);
    treeState.group(b, [a]);
    const state = treeState.getState();

    expect(state).toHaveLength(2);
    expect(isGroup(state[0])).toBe(true);
    expect((state[0] as Group).label).toBe('Group 1');
    expect((state[0] as Group).children).toEqual([b, a]);
    expect(isTab(state[1])).toBe(true);
  });

  test('groups multiple tabs dropped onto a root tab', () => {
    const a = createTab('A');
    const b = createTab('B');
    const c = createTab('C');
    const treeState = new TreeState();
    treeState.setState([a, b, c]);
    treeState.group(c, [a, b]);

    const state = treeState.getState();
    expect(state).toHaveLength(1);
    expect(isGroup(state[0])).toBe(true);
    expect((state[0] as Group).children).toEqual([c, a, b]);
  });
});

describe('TreeState group names', () => {
  test.each(['first-group', ' first-group '])(
    'rejects another group name %j without changing the existing name',
    input => {
      const firstGroup = createGroup('first-group');
      const secondGroup = createGroup('second-group');
      const treeState = new TreeState();
      treeState.setState([firstGroup, secondGroup]);

      expect(treeState.renameGroup(secondGroup, input)).toBe(false);
      expect(firstGroup.label).toBe('first-group');
      expect(secondGroup.label).toBe('second-group');
    },
  );

  test('allows keeping the current group name', () => {
    const group = createGroup('group');
    const treeState = new TreeState();
    treeState.setState([group]);

    expect(treeState.renameGroup(group, ' group ')).toBe(true);
    expect(group.label).toBe('group');
  });

  test('accepts a distinct name and trims surrounding whitespace', () => {
    const firstGroup = createGroup('first-group');
    const secondGroup = createGroup('second-group');
    const treeState = new TreeState();
    treeState.setState([firstGroup, secondGroup]);

    expect(treeState.renameGroup(secondGroup, ' New name ')).toBe(true);
    expect(firstGroup.label).toBe('first-group');
    expect(secondGroup.label).toBe('New name');
  });

  test('generates unique defaults for empty and whitespace-only names', () => {
    const firstGroup = createGroup('first-group');
    const secondGroup = createGroup('second-group');
    const treeState = new TreeState();
    treeState.setState([firstGroup, secondGroup]);

    expect(treeState.renameGroup(firstGroup, '')).toBe(true);
    expect(treeState.renameGroup(secondGroup, ' ')).toBe(true);
    expect(firstGroup.label).toBe('Group 1');
    expect(secondGroup.label).toBe('Group 2');
  });

  test('uses the lowest available default without renaming existing groups', () => {
    const firstGroup = createGroup('first-group');
    const thirdGroup = createGroup('third-group');
    firstGroup.label = 'Group 1';
    thirdGroup.label = ' Group 3 ';
    const firstTab = createTab('first-tab');
    const secondTab = createTab('second-tab');
    const treeState = new TreeState();
    treeState.setState([firstGroup, thirdGroup, firstTab, secondTab]);

    treeState.group(firstTab, [secondTab]);

    expect(treeState.getGroup(firstTab.groupId!)?.label).toBe('Group 2');
    expect(firstGroup.label).toBe('Group 1');
    expect(thirdGroup.label).toBe(' Group 3 ');
  });

  test('excludes the renamed group when choosing its default name', () => {
    const firstGroup = createGroup('first-group');
    const secondGroup = createGroup('second-group');
    firstGroup.label = 'Group 1';
    secondGroup.label = 'Group 2';
    const treeState = new TreeState();
    treeState.setState([firstGroup, secondGroup]);

    expect(treeState.renameGroup(firstGroup, '')).toBe(true);
    expect(firstGroup.label).toBe('Group 1');
    expect(secondGroup.label).toBe('Group 2');
  });

  test('keeps surviving default names after ungrouping and state reload', () => {
    const tabs = ['first', 'second', 'third', 'fourth'].map(createTab);
    const treeState = new TreeState();
    treeState.setState(tabs.slice());
    treeState.group(tabs[0], [tabs[1]]);
    treeState.group(tabs[2], [tabs[3]]);
    const firstGroup = treeState.getGroup(tabs[0].groupId!)!;
    const secondGroup = treeState.getGroup(tabs[2].groupId!)!;

    treeState.ungroup(firstGroup);
    const restoredState = new TreeState();
    restoredState.setState(JSON.parse(JSON.stringify(treeState.getState())));

    expect(restoredState.getGroup(secondGroup.id)?.label).toBe('Group 2');
    const firstTab = restoredState.getTab(tabs[0].id)!;
    const secondTab = restoredState.getTab(tabs[1].id)!;
    restoredState.group(firstTab, [secondTab]);
    expect(restoredState.getGroup(firstTab.groupId!)?.label).toBe('Group 1');
    expect(restoredState.getGroup(secondGroup.id)?.label).toBe('Group 2');
  });
});

describe('TreeState ungrouping', () => {
  test('dissolves a group while preserving tab order and other root items', () => {
    const group = createGroup('group');
    const firstTab = createTab('first');
    const secondTab = createTab('second');
    const rootTab = createTab('root');
    firstTab.groupId = group.id;
    secondTab.groupId = group.id;
    group.children = [firstTab, secondTab];
    const treeState = new TreeState();
    treeState.setState([group, rootTab]);

    treeState.ungroup(group);

    expect(treeState.getState()).toEqual([
      { type: TreeItemType.Tab, id: 'first', groupId: null },
      { type: TreeItemType.Tab, id: 'second', groupId: null },
      { type: TreeItemType.Tab, id: 'root', groupId: null },
    ]);
  });

  test('returns a grouped tab to the root after its group', () => {
    const group = createGroup('G');
    const a = createTab('A');
    const b = createTab('B');
    const c = createTab('C');
    a.groupId = group.id;
    b.groupId = group.id;
    group.children = [a, b];

    const treeState = new TreeState();
    treeState.setState([group, c]);
    treeState.removeTabsFromGroup([a]);

    const state = treeState.getState();
    expect(state).toHaveLength(3);
    expect(isGroup(state[0])).toBe(true);
    expect(state[1]).toBe(a);
    expect(state[2]).toBe(c);
  });
});

describe('TreeState sorting', () => {
  test('reorders tabs within their existing group', () => {
    const group = createGroup('group');
    const firstTab = createTab('first');
    const secondTab = createTab('second');
    const thirdTab = createTab('third');
    firstTab.groupId = group.id;
    secondTab.groupId = group.id;
    thirdTab.groupId = group.id;
    group.children = [firstTab, secondTab, thirdTab];
    const treeState = new TreeState();
    treeState.setState([group]);

    expect(treeState.sort(secondTab, [thirdTab])).toBe(true);
    expect(group.children).toEqual([firstTab, thirdTab, secondTab]);
    expect(thirdTab.groupId).toBe(group.id);
  });

  test('rejects sort operations across group boundaries', () => {
    const rootTab = createTab('root');
    const group = createGroup('group');
    const groupedTab = createTab('grouped');
    groupedTab.groupId = group.id;
    group.children = [groupedTab];
    const treeState = new TreeState();
    treeState.setState([rootTab, group]);

    expect(treeState.sort(groupedTab, [rootTab])).toBe(false);
    expect(treeState.sort(undefined, [groupedTab])).toBe(false);
    expect(treeState.getState()).toEqual([rootTab, group]);
    expect(group.children).toEqual([groupedTab]);
  });

  test('sorts root tabs without moving groups or their children', () => {
    const firstRootTab = createTab('charlie');
    const group = createGroup('group');
    const secondRootTab = createTab('alpha');
    const thirdRootTab = createTab('bravo');
    const firstGroupedTab = createTab('zulu');
    const secondGroupedTab = createTab('echo');
    firstGroupedTab.groupId = group.id;
    secondGroupedTab.groupId = group.id;
    group.children = [firstGroupedTab, secondGroupedTab];
    const treeState = new TreeState();
    treeState.setState([firstRootTab, group, secondRootTab, thirdRootTab]);

    expect(treeState.sortTabs((leftTab, rightTab) => leftTab.id.localeCompare(rightTab.id))).toBe(
      true,
    );
    expect(treeState.getState()).toEqual([secondRootTab, group, thirdRootTab, firstRootTab]);
    expect(group.children).toEqual([firstGroupedTab, secondGroupedTab]);
    expect(firstGroupedTab.groupId).toBe(group.id);
    expect(secondGroupedTab.groupId).toBe(group.id);
  });

  test('sorts groups by label in both directions without moving root tabs or group children', () => {
    const firstRootTab = createTab('first-root');
    const firstGroup = createGroup('first-group');
    const secondRootTab = createTab('second-root');
    const secondGroup = createGroup('second-group');
    const firstGroupedTab = createTab('first-grouped');
    const secondGroupedTab = createTab('second-grouped');
    firstGroup.label = 'Zulu';
    secondGroup.label = 'Alpha';
    firstGroupedTab.groupId = firstGroup.id;
    secondGroupedTab.groupId = secondGroup.id;
    firstGroup.children = [firstGroupedTab];
    secondGroup.children = [secondGroupedTab];
    const treeState = new TreeState();
    treeState.setState([firstRootTab, firstGroup, secondRootTab, secondGroup]);

    expect(
      treeState.sortGroups((leftGroup, rightGroup) =>
        leftGroup.label.localeCompare(rightGroup.label),
      ),
    ).toBe(true);
    expect(treeState.getState()).toEqual([firstRootTab, secondGroup, secondRootTab, firstGroup]);
    expect(firstGroup.children).toEqual([firstGroupedTab]);

    expect(
      treeState.sortGroups((leftGroup, rightGroup) =>
        rightGroup.label.localeCompare(leftGroup.label),
      ),
    ).toBe(true);
    expect(treeState.getState()).toEqual([firstRootTab, firstGroup, secondRootTab, secondGroup]);
    expect(firstGroup.children).toEqual([firstGroupedTab]);
    expect(secondGroup.children).toEqual([secondGroupedTab]);
    expect(secondGroup.children).toEqual([secondGroupedTab]);
  });

  test('sorts tabs in one group without changing root tabs or another group', () => {
    const firstGroup = createGroup('first-group');
    const secondGroup = createGroup('second-group');
    const firstRootTab = createTab('root-zulu');
    const secondRootTab = createTab('root-alpha');
    const firstGroupZuluTab = createTab('zulu');
    const firstGroupAlphaTab = createTab('alpha');
    const secondGroupZuluTab = createTab('second-zulu');
    const secondGroupAlphaTab = createTab('second-alpha');
    firstGroupZuluTab.groupId = firstGroup.id;
    firstGroupAlphaTab.groupId = firstGroup.id;
    secondGroupZuluTab.groupId = secondGroup.id;
    secondGroupAlphaTab.groupId = secondGroup.id;
    firstGroup.children = [firstGroupZuluTab, firstGroupAlphaTab];
    secondGroup.children = [secondGroupZuluTab, secondGroupAlphaTab];
    const treeState = new TreeState();
    treeState.setState([firstRootTab, firstGroup, secondRootTab, secondGroup]);

    expect(
      treeState.sortTabs(
        (leftTab, rightTab) => leftTab.id.localeCompare(rightTab.id),
        firstGroup.id,
      ),
    ).toBe(true);
    expect(treeState.getState()).toEqual([firstRootTab, firstGroup, secondRootTab, secondGroup]);
    expect(firstGroup.children).toEqual([firstGroupAlphaTab, firstGroupZuluTab]);
    expect(secondGroup.children).toEqual([secondGroupZuluTab, secondGroupAlphaTab]);
  });

  test('sorts root tabs and every group without changing group membership', () => {
    const firstRootTab = createTab('root-zulu');
    const secondRootTab = createTab('root-alpha');
    const firstGroup = createGroup('first-group');
    const secondGroup = createGroup('second-group');
    const firstGroupZuluTab = createTab('first-zulu');
    const firstGroupAlphaTab = createTab('first-alpha');
    const secondGroupZuluTab = createTab('second-zulu');
    const secondGroupAlphaTab = createTab('second-alpha');
    firstGroupZuluTab.groupId = firstGroup.id;
    firstGroupAlphaTab.groupId = firstGroup.id;
    secondGroupZuluTab.groupId = secondGroup.id;
    secondGroupAlphaTab.groupId = secondGroup.id;
    firstGroup.children = [firstGroupZuluTab, firstGroupAlphaTab];
    secondGroup.children = [secondGroupZuluTab, secondGroupAlphaTab];
    const treeState = new TreeState();
    treeState.setState([firstRootTab, firstGroup, secondRootTab, secondGroup]);

    expect(
      treeState.sortAllTabs((leftTab, rightTab) => leftTab.id.localeCompare(rightTab.id)),
    ).toBe(true);
    expect(treeState.getState()).toEqual([secondRootTab, firstGroup, firstRootTab, secondGroup]);
    expect(firstGroup.children).toEqual([firstGroupAlphaTab, firstGroupZuluTab]);
    expect(secondGroup.children).toEqual([secondGroupAlphaTab, secondGroupZuluTab]);
    expect(firstGroupAlphaTab.groupId).toBe(firstGroup.id);
    expect(secondGroupAlphaTab.groupId).toBe(secondGroup.id);
  });

  test('does not report a state change when every tab is already sorted', () => {
    const firstTab = createTab('alpha');
    const secondTab = createTab('bravo');
    const treeState = new TreeState();
    treeState.setState([firstTab, secondTab]);

    expect(treeState.sortTabs((leftTab, rightTab) => leftTab.id.localeCompare(rightTab.id))).toBe(
      false,
    );
    expect(treeState.getState()).toEqual([firstTab, secondTab]);
  });

  test('does not report a state change when every group is already sorted', () => {
    const firstGroup = createGroup('alpha');
    const secondGroup = createGroup('bravo');
    const firstGroupedTab = createTab('first-grouped');
    const secondGroupedTab = createTab('second-grouped');
    firstGroupedTab.groupId = firstGroup.id;
    secondGroupedTab.groupId = secondGroup.id;
    firstGroup.children = [firstGroupedTab];
    secondGroup.children = [secondGroupedTab];
    const treeState = new TreeState();
    treeState.setState([firstGroup, secondGroup]);

    expect(
      treeState.sortGroups((leftGroup, rightGroup) =>
        leftGroup.label.localeCompare(rightGroup.label),
      ),
    ).toBe(false);
    expect(treeState.getState()).toEqual([firstGroup, secondGroup]);
  });
});

describe('TreeState appending', () => {
  test('appends a new tab to the root when a group exists', () => {
    const group = createGroup('G');
    const existingTab = createTab('A');
    group.children = [existingTab];
    existingTab.groupId = group.id;

    const treeState = new TreeState();
    treeState.setState([group]);
    treeState.appendTab('B');

    const appendedTab = treeState.getTab('B');
    expect(appendedTab?.groupId).toBeNull();
    expect(group.children).toEqual([existingTab]);
    expect(treeState.getState()).toEqual([group, appendedTab]);
  });
});

describe('TreeState group colors', () => {
  test('updates a persisted group color by group id', () => {
    const group = createGroup('G');
    const tab = createTab('A');
    group.colorId = 'charts.blue';
    tab.groupId = group.id;
    group.children = [tab];
    const treeState = new TreeState();
    treeState.setState([group]);

    treeState.setGroupColor(group.id, 'charts.orange');

    expect(treeState.getGroup(group.id)?.colorId).toBe('charts.orange');
    expect((treeState.getState()[0] as Group).colorId).toBe('charts.orange');
  });

  test('does not change another group when the group id is unknown', () => {
    const group = createGroup('G');
    group.colorId = 'charts.blue';
    const treeState = new TreeState();
    treeState.setState([group]);

    treeState.setGroupColor('unknown', 'charts.orange');

    expect(treeState.getGroup(group.id)?.colorId).toBe('charts.blue');
  });
});

describe('TreeState saved group restoration', () => {
  test('creates a new group with saved metadata and moves tabs in saved order', () => {
    const firstTab = createTab('first');
    const previousGroup = createGroup('previous');
    const secondTab = createTab('second');
    const remainingTab = createTab('remaining');
    secondTab.groupId = previousGroup.id;
    previousGroup.children = [secondTab];

    const treeState = new TreeState();
    treeState.setState([firstTab, previousGroup, remainingTab]);

    const restoredGroup = treeState.restoreGroup([secondTab, firstTab], {
      colorId: 'charts.green',
      label: 'Saved group',
      collapsed: true,
    });

    expect(restoredGroup).toMatchObject({
      type: TreeItemType.Group,
      colorId: 'charts.green',
      label: 'Saved group',
      collapsed: true,
      children: [secondTab, firstTab],
    });
    expect(restoredGroup?.id).not.toBe(previousGroup.id);
    expect(treeState.getState()).toEqual([previousGroup, remainingTab, restoredGroup]);
    expect(previousGroup).toMatchObject({ children: [], collapsed: true });
  });

  test('reuses a saved group source id instead of creating a second live group', () => {
    const firstTab = createTab('first');
    const secondTab = createTab('second');
    const extraTab = createTab('extra');
    const treeState = new TreeState();
    treeState.setState([firstTab, secondTab, extraTab]);
    const savedGroup = {
      colorId: 'charts.green',
      label: 'Saved group',
      collapsed: false,
    };

    const firstRestore = treeState.restoreGroup([firstTab, secondTab], savedGroup, 'source-group');
    treeState.group(firstRestore!, [extraTab]);
    const secondRestore = treeState.restoreGroup([secondTab, firstTab], savedGroup, 'source-group');

    expect(firstRestore?.id).toBe('source-group');
    expect(secondRestore).toBe(firstRestore);
    expect(secondRestore?.children).toEqual([secondTab, firstTab]);
    expect(extraTab.groupId).toBeNull();
    expect(treeState.getState()).toEqual([firstRestore, extraTab]);
  });

  test('retains explicitly live-only tabs when restoring an existing group', () => {
    const firstTab = createTab('first');
    const secondTab = createTab('second');
    const systemTab = createTab('Settings');
    const treeState = new TreeState();
    treeState.setState([firstTab, secondTab, systemTab]);
    const savedGroup = {
      colorId: 'charts.green',
      label: 'Saved group',
      collapsed: false,
    };

    const firstRestore = treeState.restoreGroup([firstTab, secondTab], savedGroup, 'source-group');
    treeState.group(firstRestore!, [systemTab]);
    const secondRestore = treeState.restoreGroup(
      [secondTab, firstTab],
      savedGroup,
      'source-group',
      [systemTab.id],
    );

    expect(secondRestore?.children).toEqual([systemTab, secondTab, firstTab]);
    expect(systemTab.groupId).toBe('source-group');
    expect(treeState.getState()).toEqual([firstRestore]);
  });

  test('keeps nested groups when restoring an existing group', () => {
    const tab = createTab('tab');
    const extraTab = createTab('extra');
    const childTab = createTab('child-tab');
    const child = nest(createGroup('child'), childTab);
    const source = nest(createGroup('source'), tab, child, extraTab);
    const treeState = new TreeState();
    treeState.setState([source]);

    treeState.restoreGroup(
      [tab],
      { colorId: 'charts.green', label: 'Saved', collapsed: false },
      source.id,
    );

    expect(source.children).toEqual([child, tab]);
    expect(child.children).toEqual([childTab]);
    expect(treeState.getState()).toEqual([source, extraTab]);
  });
});

describe('TreeState nesting', () => {
  function createTree() {
    const rootTab = createTab('root-tab');
    const sessionTab = createTab('session-tab');
    const otherSessionTab = createTab('other-session-tab');
    const taskTab = createTab('task-tab');
    const session = nest(createGroup('session'), sessionTab);
    const otherSession = nest(createGroup('other-session'), otherSessionTab);
    const task = nest(createGroup('task'), session, taskTab, otherSession);
    const project = nest(createGroup('project'), task);
    const treeState = new TreeState();
    treeState.setState([project, rootTab]);
    return {
      treeState,
      rootTab,
      sessionTab,
      otherSessionTab,
      taskTab,
      session,
      otherSession,
      task,
      project,
    };
  }

  test('indexes tabs and groups at every depth', () => {
    const { treeState, sessionTab, session, task, project } = createTree();

    expect(treeState.getTab(sessionTab.id)).toBe(sessionTab);
    expect(treeState.getGroup(session.id)).toBe(session);
    expect(treeState.getParent(sessionTab)).toBe(session);
    expect(treeState.getParent(session)).toBe(task);
    expect(treeState.getParent(task)).toBe(project);
    expect(treeState.getParent(project)).toBeUndefined();
    expect(treeState.getChildren(task)).toEqual(task.children);
  });

  test('fills a missing parent id from the group position', () => {
    const tab = createTab('tab');
    const child = nest(createGroup('child'), tab);
    const parent = nest(createGroup('parent'), child);
    const legacyParent = parent as Partial<Group>;
    const legacyChild = child as Partial<Group>;
    delete legacyParent.parentId;
    delete legacyChild.parentId;
    const treeState = new TreeState();

    treeState.setState([parent]);

    expect(parent.parentId).toBeNull();
    expect(child.parentId).toBe(parent.id);
  });

  test('lists every tab beneath a group in display order', () => {
    const { treeState, sessionTab, taskTab, otherSessionTab, project } = createTree();

    expect(treeState.getDescendantTabs(project)).toEqual([sessionTab, taskTab, otherSessionTab]);
  });

  test('nests a group dropped onto another group as its last child', () => {
    const { treeState, session, otherSession, task } = createTree();

    expect(treeState.nestGroups(session, [otherSession])).toBe(true);

    expect(session.children[session.children.length - 1]).toBe(otherSession);
    expect(otherSession.parentId).toBe(session.id);
    expect(task.children).not.toContain(otherSession);
    expect(treeState.getParent(otherSession)).toBe(session);
  });

  test('places a group dropped onto a tab just before that tab in its container', () => {
    const { treeState, rootTab, taskTab, task } = createTree();
    const loose = nest(createGroup('loose'), createTab('loose-tab'));
    treeState.setState([...treeState.getState(), loose]);

    expect(treeState.nestGroups(taskTab, [loose])).toBe(true);

    expect(task.children.indexOf(loose)).toBe(task.children.indexOf(taskTab) - 1);
    expect(loose.parentId).toBe(task.id);
    expect(treeState.getState()).not.toContain(loose);
    expect(treeState.getState()).toContain(rootTab);
  });

  test('moves a group dropped onto the background to the end of the root', () => {
    const { treeState, session, task, rootTab, project } = createTree();

    expect(treeState.nestGroups(undefined, [session])).toBe(true);

    expect(treeState.getState()).toEqual([project, rootTab, session]);
    expect(session.parentId).toBeNull();
    expect(task.children).not.toContain(session);
  });

  test('ignores a drop that would place a group inside itself or a descendant', () => {
    const { treeState, session, task, project } = createTree();
    const before = JSON.stringify(treeState.getState());

    expect(treeState.nestGroups(session, [project])).toBe(false);
    expect(treeState.nestGroups(task, [task])).toBe(false);
    expect(treeState.nestGroups(session.children[0], [task])).toBe(false);

    expect(JSON.stringify(treeState.getState())).toBe(before);
  });

  test('moves a dragged group only once when its ancestor is dragged with it', () => {
    const { treeState, session, task, project, rootTab } = createTree();

    expect(treeState.nestGroups(undefined, [task, session])).toBe(true);

    expect(treeState.getState()).toEqual([project, rootTab, task]);
    expect(task.children).toContain(session);
    expect(project).toMatchObject({ children: [], collapsed: true });
  });

  test('joins a tab dropped onto a nested tab to that tab group', () => {
    const { treeState, rootTab, sessionTab, session } = createTree();

    treeState.group(sessionTab, [rootTab]);

    expect(rootTab.groupId).toBe(session.id);
    expect(session.children).toEqual([rootTab, sessionTab]);
  });

  test('moves a tab removed from a nested group one level up, after its group', () => {
    const { treeState, sessionTab, session, task } = createTree();

    treeState.removeTabsFromGroup([sessionTab]);

    expect(sessionTab.groupId).toBe(task.id);
    expect(task.children.indexOf(sessionTab)).toBe(task.children.indexOf(session) + 1);
  });

  test('moves a tab dropped onto the background to the end of the root', () => {
    const { treeState, sessionTab, rootTab } = createTree();

    treeState.removeTabsFromGroup([sessionTab], true);

    const state = treeState.getState();
    expect(state[state.length - 1]).toBe(sessionTab);
    expect(sessionTab.groupId).toBeNull();
    expect(state).toContain(rootTab);
  });

  test('puts the children of an ungrouped nested group in its place', () => {
    const { treeState, session, sessionTab, otherSession, taskTab, task, project } = createTree();
    const inner = nest(createGroup('inner'), createTab('inner-tab'));
    session.children.push(inner);
    inner.parentId = session.id;
    treeState.setState(treeState.getState());

    treeState.ungroup(session);

    expect(task.children).toEqual([sessionTab, inner, taskTab, otherSession]);
    expect(sessionTab.groupId).toBe(task.id);
    expect(inner.parentId).toBe(task.id);
    expect(treeState.getGroup(session.id)).toBeUndefined();
    expect(project.children).toEqual([task]);
  });

  test('keeps and collapses each group left with no tab beneath it', () => {
    const { treeState, sessionTab, otherSessionTab, taskTab, project, task, session, rootTab } =
      createTree();

    treeState.deleteTab(sessionTab.id);
    treeState.deleteTab(otherSessionTab.id);
    expect(treeState.getState()).toEqual([project, rootTab]);
    expect(session.collapsed).toBe(true);
    expect(task.collapsed).toBe(false);

    treeState.deleteTab(taskTab.id);
    expect(treeState.getState()).toEqual([project, rootTab]);
    expect(treeState.isEmptyGroup(project)).toBe(true);
    expect(task.collapsed).toBe(true);
    expect(project.collapsed).toBe(true);
  });

  test('collapses an empty group once, and again only after it regains a tab', () => {
    const { treeState, sessionTab, session } = createTree();

    treeState.deleteTab(sessionTab.id);
    treeState.getState();
    treeState.setCollapsedState(session, false);
    treeState.getState();
    expect(session.collapsed).toBe(false);

    treeState.appendTab('returning');
    treeState.group(session, [treeState.getTab('returning')!]);
    treeState.getState();
    treeState.deleteTab('returning');
    treeState.getState();
    expect(session.collapsed).toBe(true);
  });

  test('leaves empty groups loaded from state as they were stored', () => {
    const empty = createGroup('empty');
    const treeState = new TreeState();
    treeState.setState([empty]);

    treeState.getState();

    expect(empty.collapsed).toBe(false);
  });

  test('creates a new group where the first tab sits, inside its group', () => {
    const { treeState, task, session, taskTab, otherSession, rootTab } = createTree();

    const created = treeState.groupInNewGroup([taskTab, rootTab])!;

    expect(task.children).toEqual([session, created, otherSession]);
    expect(created.parentId).toBe(task.id);
    expect(created.children).toEqual([taskTab, rootTab]);
    expect(created.label).toBe('Group 1');
    expect(created.colorId).not.toBe('');
  });

  test('creates a new group at the root for a root tab', () => {
    const { treeState, project, rootTab } = createTree();

    const created = treeState.groupInNewGroup([rootTab])!;

    expect(treeState.getState()).toEqual([project, created]);
    expect(created.parentId).toBeNull();
    expect(created.children).toEqual([rootTab]);
    expect(treeState.groupInNewGroup([])).toBeUndefined();
  });

  test('removes a group with everything beneath it', () => {
    const { treeState, project, task, session, sessionTab, rootTab } = createTree();

    treeState.removeGroup(task);

    expect(project.children).toEqual([]);
    expect(treeState.getGroup(task.id)).toBeUndefined();
    expect(treeState.getGroup(session.id)).toBeUndefined();
    expect(treeState.getTab(sessionTab.id)).toBeUndefined();
    expect(treeState.getState()).toEqual([project, rootTab]);
  });

  test('requires group names to be unique among siblings only', () => {
    const { treeState, session, otherSession } = createTree();
    const elsewhere = nest(createGroup('elsewhere'), createTab('elsewhere-tab'));
    treeState.setState([...treeState.getState(), elsewhere]);

    expect(treeState.validateGroupName(otherSession, session.label)).toBeDefined();
    expect(treeState.validateGroupName(elsewhere, session.label)).toBeUndefined();
    expect(treeState.renameGroup(elsewhere, session.label)).toBe(true);
  });

  test('chooses a default group name from sibling names only', () => {
    const { treeState, sessionTab, session } = createTree();
    session.label = 'Group 1';
    const first = createTab('first');
    const second = createTab('second');
    treeState.setState([...treeState.getState(), first, second]);

    treeState.group(first, [second]);

    expect(treeState.getGroup(first.groupId!)?.label).toBe('Group 1');
    expect(sessionTab.groupId).toBe(session.id);
  });

  test('reorders groups within their container and rejects moves across containers', () => {
    const { treeState, session, otherSession, taskTab, task, project } = createTree();

    expect(treeState.sort(session, [otherSession])).toBe(true);
    expect(task.children).toEqual([otherSession, session, taskTab]);

    expect(treeState.sort(undefined, [session])).toBe(false);
    expect(treeState.sort(task, [session])).toBe(false);
    expect(treeState.sort(undefined, [project])).toBe(true);
  });

  test('sorts groups and tabs in every nested container', () => {
    const { treeState, session, otherSession, task } = createTree();
    const extraTab = createTab('a-extra');
    task.children.push(extraTab);
    extraTab.groupId = task.id;
    treeState.setState(treeState.getState());

    expect(treeState.sortGroups((left, right) => left.label.localeCompare(right.label))).toBe(true);
    expect(task.children.filter(isGroup)).toEqual([otherSession, session]);

    expect(treeState.sortAllTabs((left, right) => left.id.localeCompare(right.id))).toBe(true);
    expect(task.children.filter(isTab).map(tab => tab.id)).toEqual(['a-extra', 'task-tab']);
    expect(task.children.map(child => child.type)).toEqual([
      TreeItemType.Group,
      TreeItemType.Tab,
      TreeItemType.Group,
      TreeItemType.Tab,
    ]);
  });

  test('sorts the groups of one container only', () => {
    const { treeState, session, otherSession, task } = createTree();
    const a = nest(createGroup('b-root'), createTab('b-root-tab'));
    const b = nest(createGroup('a-root'), createTab('a-root-tab'));
    treeState.setState([...treeState.getState(), a, b]);
    const compare = (left: Group, right: Group) => left.label.localeCompare(right.label);

    expect(treeState.sortGroups(compare, task.id)).toBe(true);

    expect(task.children.filter(isGroup)).toEqual([otherSession, session]);
    expect(
      treeState
        .getState()
        .filter(isGroup)
        .map(group => group.id),
    ).toEqual(['project', 'b-root', 'a-root']);
  });

  test('reports all groups collapsed only when nested groups are collapsed too', () => {
    const { treeState, session, otherSession, task, project } = createTree();
    project.collapsed = true;
    task.collapsed = true;
    otherSession.collapsed = true;

    expect(treeState.isAllCollapsed()).toBe(false);
    treeState.setCollapsedState(session, true);
    expect(treeState.isAllCollapsed()).toBe(true);
  });
});

describe('TreeState group reordering and move targets', () => {
  function createSiblings() {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id =>
      nest(createGroup(id), createTab(`${id}-tab`)),
    );
    const parent = nest(createGroup('parent'), a, b, c, d);
    const treeState = new TreeState();
    treeState.setState([parent]);
    return { treeState, parent, a, b, c, d };
  }

  test('moves a group up or down to just before a sibling', () => {
    const { treeState, parent, a, b, c, d } = createSiblings();

    expect(treeState.placeGroupsBefore(b, [d])).toBe(true);
    expect(parent.children).toEqual([a, d, b, c]);

    expect(treeState.placeGroupsBefore(c, [a])).toBe(true);
    expect(parent.children).toEqual([d, b, a, c]);
  });

  test('keeps the display order of several moved groups', () => {
    const { treeState, parent, a, b, c, d } = createSiblings();

    expect(treeState.placeGroupsBefore(a, [d, b])).toBe(true);

    expect(parent.children).toEqual([b, d, a, c]);
  });

  test('refuses to reorder a group that is not a sibling of the target', () => {
    const { treeState, parent, a, b, c, d } = createSiblings();

    expect(treeState.placeGroupsBefore(b, [parent])).toBe(false);
    expect(treeState.placeGroupsBefore(b, [b])).toBe(false);
    expect(parent.children).toEqual([a, b, c, d]);
  });

  test('lists move targets with paths, leaving out the moved groups and their subgroups', () => {
    const inner = nest(createGroup('inner'), createTab('inner-tab'));
    const moved = nest(createGroup('moved'), inner);
    const session = nest(createGroup('main'), createTab('session-tab'));
    const task = nest(createGroup('task'), session);
    const other = nest(createGroup('other'), createTab('other-tab'));
    const treeState = new TreeState();
    treeState.setState([task, moved, other]);

    expect(treeState.getMoveTargets([moved])).toEqual([
      { group: task, path: ['task'] },
      { group: session, path: ['task', 'main'] },
      { group: other, path: ['other'] },
    ]);
  });
});

describe('TreeState group paths', () => {
  test('reuses the existing groups along a path', () => {
    const tab = createTab('tab');
    const session = nest(createGroup('main'), tab);
    const task = nest(createGroup('task'), session);
    const project = nest(createGroup('project'), task);
    const treeState = new TreeState();
    treeState.setState([project]);

    expect(treeState.ensureGroupPath([' project ', 'task', 'main'])).toBe(session);
    expect(treeState.getState()).toEqual([project]);
  });

  test('creates each missing level at the end of its container', () => {
    const rootTab = createTab('root');
    const projectTab = createTab('project-tab');
    const project = nest(createGroup('project'), projectTab);
    const treeState = new TreeState();
    treeState.setState([project, rootTab]);

    const session = treeState.ensureGroupPath(['project', 'task', 'main'])!;
    const task = treeState.getParent(session)!;

    expect(session.label).toBe('main');
    expect(task.label).toBe('task');
    expect(task.parentId).toBe(project.id);
    expect(project.children).toEqual([projectTab, task]);
    expect(task.children).toEqual([session]);
    expect(session.colorId).not.toBe('');
  });

  test('ignores blank labels and returns nothing for an empty path', () => {
    const treeState = new TreeState();
    treeState.setState([]);

    expect(treeState.ensureGroupPath(['', '  '])).toBeUndefined();
    expect(treeState.ensureGroupPath(['a', '', 'b'])?.label).toBe('b');
    expect(treeState.getParent(treeState.ensureGroupPath(['a', 'b'])!)?.label).toBe('a');
  });

  test('gives the first created subgroup its parent color and a later one another', () => {
    const treeState = new TreeState();
    treeState.setState([]);

    const firstSession = treeState.ensureGroupPath(['project', 'task', 'main'])!;
    const firstTask = treeState.getParent(firstSession)!;
    const project = treeState.getParent(firstTask)!;
    const secondTask = treeState.ensureGroupPath(['project', 'other task'])!;
    const secondSession = treeState.ensureGroupPath(['project', 'task', 'worker'])!;

    expect(project.colorId).not.toBe('');
    expect(firstTask.colorId).toBe(project.colorId);
    expect(firstSession.colorId).toBe(project.colorId);
    expect(secondTask.colorId).not.toBe(project.colorId);
    expect(secondSession.colorId).not.toBe(project.colorId);
  });

  test('gives the first subgroup of an uncolored group a color of its own', () => {
    const treeState = new TreeState();
    treeState.setState([]);

    const project = treeState.ensureGroupPath([{ label: 'showrunner', color: 'none' }, 'project'])!;
    const top = treeState.getParent(project)!;

    expect(top.colorId).toBe('');
    expect(project.colorId).not.toBe('');
  });

  test('applies an explicit color only to the group a level creates', () => {
    const existing = createGroup('existing');
    existing.colorId = 'charts.blue';
    nest(existing, createTab('tab'));
    const treeState = new TreeState();
    treeState.setState([existing]);

    const created = treeState.ensureGroupPath([
      { label: 'existing', color: 'none' },
      { label: 'created', color: 'charts.red' },
    ])!;

    expect(existing.colorId).toBe('charts.blue');
    expect(created.colorId).toBe('charts.red');
  });

  test('moves tabs into a created path, keeping the emptied group collapsed', () => {
    const tab = createTab('tab');
    const old = nest(createGroup('old'), tab);
    const treeState = new TreeState();
    treeState.setState([old]);

    treeState.group(treeState.ensureGroupPath(['project', 'main'])!, [tab]);

    const state = treeState.getState();
    expect(state.map(item => (item as Group).label)).toEqual(['old', 'project']);
    expect(old).toMatchObject({ children: [], collapsed: true });
    expect(treeState.getParent(tab)?.label).toBe('main');
  });

  test('reuses an empty group on a path, keeping its color', () => {
    const tab = createTab('tab');
    const session = nest(createGroup('main'), tab);
    session.colorId = 'charts.red';
    const treeState = new TreeState();
    treeState.setState([session]);
    treeState.deleteTab(tab.id);
    treeState.getState();

    expect(treeState.ensureGroupPath(['main'])).toBe(session);
    expect(session.colorId).toBe('charts.red');
  });
});
