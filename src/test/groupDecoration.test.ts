import { describe, expect, test } from '@jest/globals';
import { Group, Tab, TreeItemType } from '../models/types';
import { collectGroupDecorations, isSameGroupDecoration } from '../utils/groupDecoration';

function createTab(id: string, groupId: string | null = null): Tab {
  return { type: TreeItemType.Tab, groupId, id };
}

function createGroup(
  id: string,
  colorId: string,
  children: Array<Tab | Group>,
  parentId: string | null = null,
): Group {
  return { type: TreeItemType.Group, parentId, id, label: id, colorId, collapsed: false, children };
}

const getResourceKeys = (tab: Tab) => [`file:///${tab.id}`];

describe('collectGroupDecorations', () => {
  test('gives each grouped tab the color and label path of its own group', () => {
    const session = createGroup(
      'session',
      'charts.red',
      [createTab('session.ts', 'session')],
      'task',
    );
    const task = createGroup(
      'task',
      'charts.green',
      [session, createTab('task.ts', 'task')],
      'project',
    );
    const project = createGroup('project', 'charts.blue', [task]);

    const decorations = collectGroupDecorations([project], getResourceKeys);

    expect(decorations.get('file:///session.ts')).toEqual({
      colorId: 'charts.red',
      path: ['project', 'task', 'session'],
    });
    expect(decorations.get('file:///task.ts')).toEqual({
      colorId: 'charts.green',
      path: ['project', 'task'],
    });
  });

  test('leaves root tabs and tabs without a resource undecorated', () => {
    const group = createGroup('group', 'charts.blue', [createTab('settings', 'group')]);

    const decorations = collectGroupDecorations([createTab('root.ts'), group], tab =>
      tab.id === 'settings' ? [] : getResourceKeys(tab),
    );

    expect(decorations.size).toBe(0);
  });

  test('keeps the first group in tree order for a resource held by two groups', () => {
    const first = createGroup('first', 'charts.blue', [createTab('first-tab', 'first')]);
    const second = createGroup('second', 'charts.red', [createTab('second-tab', 'second')]);

    const decorations = collectGroupDecorations([first, second], () => ['file:///shared.ts']);

    expect(decorations.get('file:///shared.ts')?.colorId).toBe('charts.blue');
  });
});

describe('isSameGroupDecoration', () => {
  test('compares color and path', () => {
    const decoration = { colorId: 'charts.blue', path: ['a', 'b'] };

    expect(isSameGroupDecoration(decoration, { colorId: 'charts.blue', path: ['a', 'b'] })).toBe(
      true,
    );
    expect(isSameGroupDecoration(decoration, { colorId: 'charts.red', path: ['a', 'b'] })).toBe(
      false,
    );
    expect(isSameGroupDecoration(decoration, { colorId: 'charts.blue', path: ['a'] })).toBe(false);
    expect(isSameGroupDecoration(decoration, undefined)).toBe(false);
    expect(isSameGroupDecoration(undefined, undefined)).toBe(true);
  });
});
