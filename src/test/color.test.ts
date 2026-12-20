import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  getColorSwatchPaths,
  getGroupColorOption,
  getGroupIconPaths,
  getNextColorId,
  groupColorOptions,
} from '../utils/color';

describe('group color palette', () => {
  test('uses a balanced, selectable color palette', () => {
    expect(groupColorOptions.map(color => color.label)).toEqual([
      'Blue',
      'Green',
      'Yellow',
      'Orange',
      'Red',
      'Purple',
      'Teal',
      'Pink',
      'Brown',
      'Lime',
      'Indigo',
      'Gray',
    ]);
    expect(new Set(groupColorOptions.map(color => color.id)).size).toBe(groupColorOptions.length);
    expect(getGroupColorOption('charts.orange')).toMatchObject({
      themeColorId: 'tabGroup.orange',
    });
  });

  const extensionRoot = join(__dirname, '../..');
  const manifest = JSON.parse(readFileSync(join(extensionRoot, 'package.json'), 'utf8')) as {
    contributes: { colors: Array<{ id: string; defaults: { light: string; dark: string } }> };
  };

  test('gives every color its own theme color declared in the manifest', () => {
    const contributedIds = new Set(manifest.contributes.colors.map(color => color.id));

    const themeColorIds = groupColorOptions.map(color => color.themeColorId);

    expect(themeColorIds.filter(id => !contributedIds.has(id))).toEqual([]);
    expect(new Set(themeColorIds).size).toBe(groupColorOptions.length);
  });

  test.each(groupColorOptions.map(color => [color.label, color] as const))(
    'draws the %s swatches and group icons in its declared light and dark colors',
    (label, color) => {
      const defaults = manifest.contributes.colors.find(
        declared => declared.id === color.themeColorId,
      )!.defaults;

      for (const paths of [getColorSwatchPaths(color), getGroupIconPaths(color)]) {
        for (const theme of ['light', 'dark'] as const) {
          const svg = readFileSync(join(extensionRoot, paths[theme]), 'utf8');
          expect(svg).toContain(`fill="${defaults[theme]}"`);
        }
      }
    },
  );
});

describe('getNextColorId', () => {
  test('picks among all colors when none is used', () => {
    expect(getNextColorId([], () => 0)).toBe('charts.blue');
    expect(getNextColorId([], () => 0.999)).toBe('tabGroup.gray');
  });

  test('uses an unassigned color before reusing a color', () => {
    const usedColorIds = groupColorOptions.slice(0, -1).map(color => color.id);

    expect(getNextColorId(usedColorIds, () => 0)).toBe('tabGroup.gray');
    expect(getNextColorId(usedColorIds, () => 0.999)).toBe('tabGroup.gray');
  });

  test('picks at random among the least-used colors', () => {
    const usedColorIds = [
      ...groupColorOptions.map(color => color.id),
      ...groupColorOptions.slice(2).map(color => color.id),
    ];

    expect(getNextColorId(usedColorIds, () => 0)).toBe('charts.blue');
    expect(getNextColorId(usedColorIds, () => 0.5)).toBe('charts.green');
  });
});
