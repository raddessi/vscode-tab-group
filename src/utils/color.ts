export type GroupColorId =
  | 'charts.blue'
  | 'charts.green'
  | 'charts.yellow'
  | 'charts.orange'
  | 'charts.red'
  | 'charts.purple'
  | 'tabGroup.teal'
  | 'tabGroup.pink'
  | 'tabGroup.brown'
  | 'tabGroup.lime'
  | 'tabGroup.indigo'
  | 'tabGroup.gray';

export type GroupColorOption = {
  /** The id persisted in workspace state and saved groups. */
  readonly id: GroupColorId;
  readonly label: string;
  /**
   * A theme color contributed in `package.json`, so each theme shows the hue the label names.
   * Themes repurpose borrowed workbench colors: Solarized Dark makes most bright ANSI colors gray.
   */
  readonly themeColorId: string;
};

export const groupColorOptions: readonly GroupColorOption[] = [
  { id: 'charts.blue', label: 'Blue', themeColorId: 'tabGroup.blue' },
  { id: 'charts.green', label: 'Green', themeColorId: 'tabGroup.green' },
  { id: 'charts.yellow', label: 'Yellow', themeColorId: 'tabGroup.yellow' },
  { id: 'charts.orange', label: 'Orange', themeColorId: 'tabGroup.orange' },
  { id: 'charts.red', label: 'Red', themeColorId: 'tabGroup.red' },
  { id: 'charts.purple', label: 'Purple', themeColorId: 'tabGroup.purple' },
  { id: 'tabGroup.teal', label: 'Teal', themeColorId: 'tabGroup.teal' },
  { id: 'tabGroup.pink', label: 'Pink', themeColorId: 'tabGroup.pink' },
  { id: 'tabGroup.brown', label: 'Brown', themeColorId: 'tabGroup.brown' },
  { id: 'tabGroup.lime', label: 'Lime', themeColorId: 'tabGroup.lime' },
  { id: 'tabGroup.indigo', label: 'Indigo', themeColorId: 'tabGroup.indigo' },
  { id: 'tabGroup.gray', label: 'Gray', themeColorId: 'tabGroup.gray' },
];

export function getGroupColorOption(colorId: string): GroupColorOption | undefined {
  return groupColorOptions.find(color => color.id === colorId);
}

/**
 * Paths, relative to the extension root, of a color's swatch images: a circle filled with the
 * color's light-theme and dark-theme default. Quick picks ignore theme icon colors, so the color
 * picker shows these instead.
 */
export function getColorSwatchPaths(color: GroupColorOption): ThemedImagePaths {
  return getThemedImagePaths('media/colors', color);
}

/**
 * Paths, relative to the extension root, of the group icon images in a color. A selected tree row
 * draws a theme icon in the plain foreground color, so colored groups use these images instead.
 */
export function getGroupIconPaths(color: GroupColorOption): ThemedImagePaths {
  return getThemedImagePaths('media/groups', color);
}

export type ThemedImagePaths = { readonly light: string; readonly dark: string };

function getThemedImagePaths(directory: string, color: GroupColorOption): ThemedImagePaths {
  const name = color.themeColorId.replace(/^tabGroup\./, '');
  return { light: `${directory}/${name}-light.svg`, dark: `${directory}/${name}-dark.svg` };
}

/**
 * Picks a color for a new group at random from the colors used least often, so every unused color
 * is picked before any color is reused. `random` returns a number in [0, 1).
 */
export function getNextColorId(
  usedColorIds: string[] = [],
  random: () => number = Math.random,
): GroupColorId {
  const colorIdsUseCount = groupColorOptions.map(
    color => usedColorIds.filter(usedColorId => usedColorId === color.id).length,
  );
  const smallestUseCount = Math.min(...colorIdsUseCount);
  const leastUsedColors = groupColorOptions.filter(
    (color, index) => colorIdsUseCount[index] === smallestUseCount,
  );
  return leastUsedColors[Math.floor(random() * leastUsedColors.length)].id;
}
