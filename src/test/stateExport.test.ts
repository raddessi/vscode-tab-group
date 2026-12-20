import { describe, expect, test } from '@jest/globals';
import { Group, Tab, TreeItemType } from '../models/types';
import { buildStateExport, DocumentTimes, TabDescription } from '../utils/stateExport';

function createTab(id: string, groupId: string | null = null): Tab {
  return { type: TreeItemType.Tab, groupId, id };
}

function createGroup(
  id: string,
  children: Array<Tab | Group>,
  parentId: string | null = null,
): Group {
  return {
    type: TreeItemType.Group,
    parentId,
    id,
    label: id,
    colorId: 'charts.blue',
    collapsed: false,
    children,
  };
}

const describeTab = (tab: Tab): TabDescription | undefined =>
  tab.id === 'closed'
    ? undefined
    : {
        label: tab.id,
        path: `/work/${tab.id}`,
        uri: `file:///work/${tab.id}`,
        active: tab.id === 'a.ts',
        dirty: false,
      };

const context = (updatedAt: string) => ({ pid: 42, updatedAt, workspaceFolders: ['/work'] });

describe('buildStateExport', () => {
  test('exports the tree in display order with group colors by name', () => {
    const session = createGroup('main', [createTab('a.ts', 'main')], 'task');
    const task = createGroup('task', [session, createTab('b.ts', 'task')]);

    const exported = buildStateExport(
      [task, createTab('root.ts')],
      describeTab,
      () => 'Blue',
      new Map(),
      new Map(),
      context('2026-12-03T00:00:00.000Z'),
    );

    expect(exported).toEqual({
      version: 1,
      pid: 42,
      updatedAt: '2026-12-03T00:00:00.000Z',
      workspaceFolders: ['/work'],
      items: [
        {
          type: 'group',
          label: 'task',
          color: 'Blue',
          collapsed: false,
          children: [
            {
              type: 'group',
              label: 'main',
              color: 'Blue',
              collapsed: false,
              children: [
                {
                  type: 'tab',
                  label: 'a.ts',
                  path: '/work/a.ts',
                  uri: 'file:///work/a.ts',
                  active: true,
                  dirty: false,
                  firstSeenAt: '2026-12-03T00:00:00.000Z',
                },
              ],
            },
            expect.objectContaining({ type: 'tab', label: 'b.ts' }),
          ],
        },
        expect.objectContaining({ type: 'tab', label: 'root.ts' }),
      ],
    });
  });

  test('leaves out tabs without an open editor', () => {
    const exported = buildStateExport(
      [createTab('closed'), createTab('open')],
      describeTab,
      () => 'Blue',
      new Map(),
      new Map(),
      context('t1'),
    );

    expect(exported.items.map(item => item.label)).toEqual(['open']);
  });

  test('keeps the first time a tab was seen and forgets tabs that are gone', () => {
    const firstSeenAt = new Map<string, string>();
    const kept = createTab('kept');
    const gone = createTab('gone');

    buildStateExport(
      [kept, gone],
      describeTab,
      () => 'Blue',
      firstSeenAt,
      new Map(),
      context('t1'),
    );
    const second = buildStateExport(
      [kept],
      describeTab,
      () => 'Blue',
      firstSeenAt,
      new Map(),
      context('t2'),
    );

    expect(second.items).toEqual([expect.objectContaining({ label: 'kept', firstSeenAt: 't1' })]);
    expect([...firstSeenAt.keys()]).toEqual(['kept']);

    const third = buildStateExport(
      [kept, gone],
      describeTab,
      () => 'Blue',
      firstSeenAt,
      new Map(),
      context('t3'),
    );
    expect(third.items[1]).toEqual(expect.objectContaining({ label: 'gone', firstSeenAt: 't3' }));
  });

  describe('document times', () => {
    const exportWith = (tabs: Tab[], documentTimes: Map<string, DocumentTimes>) =>
      buildStateExport(tabs, describeTab, () => 'Blue', new Map(), documentTimes, context('t1'));

    test("copies a document's times onto every tab showing it", () => {
      const showA = (tab: Tab): TabDescription | undefined => describeTab({ ...tab, id: 'a.ts' });
      const documentTimes = new Map([
        ['file:///work/a.ts', { lastEditedAt: 'e1', lastSavedAt: 's1' }],
      ]);

      const exported = buildStateExport(
        [createTab('one'), createTab('two')],
        showA,
        () => 'Blue',
        new Map(),
        documentTimes,
        context('t1'),
      );

      expect(exported.items).toEqual([
        expect.objectContaining({ lastEditedAt: 'e1', lastSavedAt: 's1' }),
        expect.objectContaining({ lastEditedAt: 'e1', lastSavedAt: 's1' }),
      ]);
    });

    test('leaves the fields out until a time is known', () => {
      const exported = exportWith(
        [createTab('edited'), createTab('untouched')],
        new Map([['file:///work/edited', { lastEditedAt: 'e1' }]]),
      );

      expect(exported.items[0]).toEqual(expect.objectContaining({ lastEditedAt: 'e1' }));
      expect(exported.items[0]).not.toHaveProperty('lastSavedAt');
      expect(exported.items[1]).not.toHaveProperty('lastEditedAt');
      expect(exported.items[1]).not.toHaveProperty('lastSavedAt');
    });

    test('forgets documents no exported tab shows', () => {
      const documentTimes = new Map([
        ['file:///work/open', { lastEditedAt: 'e1' }],
        ['file:///work/closed', { lastEditedAt: 'e2' }],
      ]);

      exportWith([createTab('open')], documentTimes);

      expect([...documentTimes.keys()]).toEqual(['file:///work/open']);
    });
  });
});
