import * as vscode from 'vscode';
import { Group, Tab } from '../models/types';
import { getGroupColorOption } from '../utils/color';
import { Disposable } from '../utils/disposable';
import {
  collectGroupDecorations,
  GroupDecoration,
  isSameGroupDecoration,
} from '../utils/groupDecoration';
import { getNativeTabs } from './TreeDataProvider';

export const ColorEditorTabsSetting = 'colorEditorTabs';
const configurationSection = 'tabGroup';

/**
 * Decorates every file open in a grouped tab with its group's color and path, which VS Code
 * shows on editor tabs and wherever else the file appears. Call `refresh` whenever groups, colors
 * or open tabs change.
 */
export class GroupColorDecorationProvider
  extends Disposable
  implements vscode.FileDecorationProvider
{
  private decorations = new Map<string, GroupDecoration>();
  private readonly changeEmitter = this._register(new vscode.EventEmitter<vscode.Uri[]>());
  readonly onDidChangeFileDecorations = this.changeEmitter.event;

  constructor(private readonly getState: () => Array<Tab | Group>) {
    super();
    this._register(
      vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration(`${configurationSection}.${ColorEditorTabsSetting}`)) {
          this.refresh();
        }
      }),
    );
  }

  public refresh(): void {
    const enabled = vscode.workspace
      .getConfiguration(configurationSection)
      .get<boolean>(ColorEditorTabsSetting, true);
    const next = enabled
      ? collectGroupDecorations(this.getState(), getResourceKeys)
      : new Map<string, GroupDecoration>();

    const changedKeys = [...new Set([...this.decorations.keys(), ...next.keys()])].filter(
      key => !isSameGroupDecoration(this.decorations.get(key), next.get(key)),
    );
    this.decorations = next;
    if (changedKeys.length > 0) {
      this.changeEmitter.fire(changedKeys.map(key => vscode.Uri.parse(key)));
    }
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    const decoration = this.decorations.get(uri.toString());
    if (!decoration) {
      return undefined;
    }

    const color = getGroupColorOption(decoration.colorId);
    return new vscode.FileDecoration(
      undefined,
      `Tab group: ${decoration.path.join(' › ')}`,
      color ? new vscode.ThemeColor(color.themeColorId) : undefined,
    );
  }
}

/** The file resources of a tab's open editors: text, custom editor and notebook tabs. */
function getResourceKeys(tab: Tab): string[] {
  return getNativeTabs(tab).flatMap(nativeTab => {
    const input = nativeTab.input;
    if (
      input instanceof vscode.TabInputText ||
      input instanceof vscode.TabInputCustom ||
      input instanceof vscode.TabInputNotebook
    ) {
      return [input.uri.toString()];
    }
    return [];
  });
}
