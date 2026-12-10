import * as vscode from 'vscode';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Group, Tab } from '../models/types';
import { getNativeTabs } from '../providers/TreeDataProvider';
import { getGroupColorOption } from '../utils/color';
import { IDisposable } from '../utils/disposable';
import { TrailingThrottle } from '../utils/async';
import { buildStateExport, DocumentTimes, TabDescription } from '../utils/stateExport';

const EDIT_REFRESH_MS = 2000;

const nowIso = (): string => new Date().toISOString();

/** `$XDG_STATE_HOME/tab-group/windows`, or `~/.local/state/tab-group/windows` when unset. */
export function getStateExportDirectory(): string {
  const stateHome = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state');
  return join(stateHome, 'tab-group', 'windows');
}

/**
 * Keeps this window's tabs and groups in `<directory>/<pid>.json`, where pid is this extension
 * host's process id, so other programs can see what is open and in which group. Call `refresh`
 * after any change to groups or tabs. The file is removed on dispose, and files left by exited
 * processes are removed on start.
 */
export class StateExporter implements IDisposable {
  private readonly filePath: string;
  private readonly firstSeenAt = new Map<string, string>();
  private readonly documentTimes = new Map<string, DocumentTimes>();
  private readonly editRefresh = new TrailingThrottle(() => this.refresh(), EDIT_REFRESH_MS);
  private writing = false;
  private pending = false;
  private disposed = false;

  constructor(
    private readonly getState: () => Array<Tab | Group>,
    private readonly directory: string = getStateExportDirectory(),
  ) {
    this.filePath = join(directory, `${process.pid}.json`);
    try {
      mkdirSync(directory, { recursive: true });
      removeStaleFiles(directory);
    } catch (error) {
      console.error('Could not prepare the tab state export directory', error);
    }
  }

  /**
   * Notes a change to the document at `uri`. A keystroke fires this, so the export is rewritten at
   * most once every `EDIT_REFRESH_MS`, and always after the last change.
   */
  public recordEdit(uri: string): void {
    this.documentTimes.set(uri, { ...this.documentTimes.get(uri), lastEditedAt: nowIso() });
    this.editRefresh.schedule();
  }

  /** Notes that the document at `uri` was saved, and rewrites the export now. */
  public recordSave(uri: string): void {
    this.documentTimes.set(uri, { ...this.documentTimes.get(uri), lastSavedAt: nowIso() });
    this.refresh();
  }

  /** Writes the current state, merging calls made while a write is in flight into one more write. */
  public refresh(): void {
    if (this.disposed) {
      return;
    }
    if (this.writing) {
      this.pending = true;
      return;
    }

    this.writing = true;
    void this.write().finally(() => {
      this.writing = false;
      if (this.pending) {
        this.pending = false;
        this.refresh();
      }
    });
  }

  private async write(): Promise<void> {
    const content = buildStateExport(
      this.getState(),
      describeTab,
      colorId => getGroupColorOption(colorId)?.label ?? colorId,
      this.firstSeenAt,
      this.documentTimes,
      {
        pid: process.pid,
        updatedAt: new Date().toISOString(),
        workspaceFolders: (vscode.workspace.workspaceFolders ?? []).map(folder =>
          folder.uri.scheme === 'file' ? folder.uri.fsPath : folder.uri.toString(),
        ),
      },
    );

    // Writing to a temporary file and renaming it means readers never see a partial file.
    const temporaryPath = `${this.filePath}.tmp`;
    try {
      await writeFile(temporaryPath, JSON.stringify(content, null, 2));
      if (this.disposed) {
        rmSync(temporaryPath, { force: true });
        return;
      }
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      console.error('Could not write the tab state export', error);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.editRefresh.cancel();
    rmSync(this.filePath, { force: true });
  }
}

function describeTab(tab: Tab): TabDescription | undefined {
  const nativeTabs = getNativeTabs(tab);
  const nativeTab = nativeTabs.find(candidate => candidate.isActive) ?? nativeTabs[0];
  if (!nativeTab) {
    return undefined;
  }

  const input = nativeTab.input;
  const resource =
    input instanceof vscode.TabInputText ||
    input instanceof vscode.TabInputCustom ||
    input instanceof vscode.TabInputNotebook
      ? input.uri
      : input instanceof vscode.TabInputTextDiff || input instanceof vscode.TabInputNotebookDiff
        ? input.modified
        : undefined;

  return {
    label: nativeTab.label,
    path: resource?.scheme === 'file' ? resource.fsPath : undefined,
    uri: resource?.toString(),
    active: nativeTabs.some(candidate => candidate.isActive),
    dirty: nativeTabs.some(candidate => candidate.isDirty),
  };
}

/** Removes export files whose writing process has exited. */
function removeStaleFiles(directory: string): void {
  for (const name of readdirSync(directory)) {
    const pid = Number(name.replace(/\.json(\.tmp)?$/, ''));
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid || isProcessAlive(pid)) {
      continue;
    }
    rmSync(join(directory, name), { force: true });
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to another user.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
