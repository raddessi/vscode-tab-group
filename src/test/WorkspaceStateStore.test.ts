import { describe, expect, jest, test } from '@jest/globals';
import type { Memento } from 'vscode';
import { TreeItemType } from '../models/types';
import { SavedGroupsStore } from '../services/SavedGroupsStore';
import { WorkspaceStateStore } from '../services/WorkspaceStateStore';
import { SerialTaskQueue } from '../utils/async';

function createStore(value: unknown): WorkspaceStateStore {
  const workspaceState = {
    get: jest.fn().mockReturnValue(value),
  } as unknown as Memento;
  return new WorkspaceStateStore(workspaceState);
}

describe('WorkspaceStateStore', () => {
  test('loads a valid main state', () => {
    const state = [
      {
        type: TreeItemType.Group,
        id: 'group',
        colorId: 'charts.blue',
        label: 'Group',
        children: [{ type: TreeItemType.Tab, groupId: 'group', id: 'first' }],
        collapsed: false,
      },
      { type: TreeItemType.Tab, groupId: null, id: 'second' },
    ];

    expect(createStore(state).load()).toEqual(state);
  });

  test('ignores a non-array main state value', () => {
    expect(
      createStore({ type: TreeItemType.Tab, groupId: null, id: 'first' }).load(),
    ).toBeUndefined();
  });

  test('rejects malformed main state items', () => {
    expect(createStore([{ type: TreeItemType.Tab, groupId: 'group' }]).load()).toBeUndefined();
    expect(
      createStore([
        {
          type: TreeItemType.Group,
          id: 'group',
          colorId: 'charts.blue',
          label: 'Group',
          children: {},
          collapsed: false,
        },
      ]).load(),
    ).toBeUndefined();
  });

  test('rejects duplicate or inconsistent persisted IDs', () => {
    expect(
      createStore([
        { type: TreeItemType.Tab, groupId: null, id: 'first' },
        { type: TreeItemType.Tab, groupId: null, id: 'first' },
      ]).load(),
    ).toBeUndefined();
    expect(
      createStore([
        {
          type: TreeItemType.Group,
          id: 'group',
          colorId: 'charts.blue',
          label: 'Group',
          children: [{ type: TreeItemType.Tab, groupId: null, id: 'first' }],
          collapsed: false,
        },
      ]).load(),
    ).toBeUndefined();
  });

  describe('nested groups', () => {
    function createNestedState(
      overrides: { parentId?: unknown; tabGroupId?: unknown; tabId?: string } = {},
    ) {
      return [
        {
          type: TreeItemType.Group,
          id: 'parent',
          parentId: null,
          colorId: 'charts.blue',
          label: 'Parent',
          collapsed: false,
          children: [
            {
              type: TreeItemType.Group,
              id: 'child',
              parentId: 'parentId' in overrides ? overrides.parentId : 'parent',
              colorId: 'charts.red',
              label: 'Child',
              collapsed: true,
              children: [
                {
                  type: TreeItemType.Tab,
                  groupId: 'tabGroupId' in overrides ? overrides.tabGroupId : 'child',
                  id: overrides.tabId ?? 'nested-tab',
                },
              ],
            },
            { type: TreeItemType.Tab, groupId: 'parent', id: 'parent-tab' },
          ],
        },
      ];
    }

    test('loads a nested state', () => {
      const state = createNestedState();

      expect(createStore(state).load()).toEqual(state);
    });

    test('loads a nested group without a parent id', () => {
      const state = createNestedState({ parentId: undefined });

      expect(createStore(state).load()).toEqual(state);
    });

    test('rejects a nested group whose parent id differs from its position', () => {
      expect(createStore(createNestedState({ parentId: 'elsewhere' })).load()).toBeUndefined();
      expect(createStore(createNestedState({ parentId: null })).load()).toBeUndefined();
    });

    test('rejects a nested tab whose group id differs from its position', () => {
      expect(createStore(createNestedState({ tabGroupId: 'parent' })).load()).toBeUndefined();
    });

    test('rejects an id used at two depths', () => {
      expect(createStore(createNestedState({ tabId: 'parent-tab' })).load()).toBeUndefined();
    });
  });

  test('filters invalid recent tab entries at the storage boundary', () => {
    expect(createStore(['first', 42, null, 'second']).loadRecentTabs()).toEqual([
      'first',
      'second',
    ]);
  });

  test('ignores a non-array recent tab value', () => {
    expect(createStore({ tabId: 'first' }).loadRecentTabs()).toBeUndefined();
  });

  test('loads a supported view mode', () => {
    expect(createStore('tree').loadViewMode()).toBe('tree');
    expect(createStore('list').loadViewMode()).toBe('list');
  });

  test('ignores an unsupported view mode', () => {
    expect(createStore('grid').loadViewMode()).toBeUndefined();
  });

  test('saves the selected view mode', async () => {
    const update = jest.fn(async (_key: string, _value: unknown) => undefined);
    const workspaceState = {
      get: jest.fn(),
      update,
    } as unknown as Memento;
    const workspaceStateStore = new WorkspaceStateStore(workspaceState);

    await workspaceStateStore.saveViewMode('tree');

    expect(update).toHaveBeenCalledWith('tabs.workspace.view-mode.key', 'tree');
  });

  test('serializes writes shared by workspace state stores and recovers after failure', async () => {
    const events: string[] = [];
    let releaseFirstWrite!: () => void;
    const firstWriteReleased = new Promise<void>(resolve => {
      releaseFirstWrite = resolve;
    });
    const update = jest.fn(async (key: string) => {
      events.push(`start:${key}`);
      if (events.length === 1) {
        await firstWriteReleased;
        events.push(`fail:${key}`);
        throw new Error('first write failed');
      }
      events.push(`complete:${key}`);
    });
    const workspaceState = {
      get: jest.fn().mockReturnValue(undefined),
      update,
    } as unknown as Memento;
    const writeQueue = new SerialTaskQueue();
    const workspaceStateStore = new WorkspaceStateStore(workspaceState, writeQueue);
    const savedGroupsStore = new SavedGroupsStore(workspaceState, writeQueue);

    const firstWrite = workspaceStateStore.save([]);
    const secondWrite = savedGroupsStore.save([]);

    await Promise.resolve();
    expect(events).toEqual(['start:tabs.workspace.state.key']);

    releaseFirstWrite();
    await expect(firstWrite).rejects.toThrow('first write failed');
    await expect(secondWrite).resolves.toBeUndefined();
    expect(events).toEqual([
      'start:tabs.workspace.state.key',
      'fail:tabs.workspace.state.key',
      'start:tabs.workspace.saved-groups.key',
      'complete:tabs.workspace.saved-groups.key',
    ]);
  });
});
