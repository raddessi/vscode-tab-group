# Tab Group for VS Code

Organize editor tabs into persistent, named groups from the Tab Group activity-bar view. The extension is inspired by browser tab groups while respecting VS Code's native editor and tab behavior.

![Grouping editor tabs](docs/assets/demo.gif)

## Features

- Drag one or more tabs onto a tab or group to create and populate a named group, or use **Add to New Group...** from a tab's context menu to put the selected tabs in a new group where that tab sits.
- Nest groups inside groups to any depth by dragging a group onto a group at another level, or with **Move to Group...**, and reorder groups by dragging one onto a sibling.
- Give each new group a random color from the twelve-color palette, using every color once before any repeats, and change it or clear it with **No color** at any time.
- See each grouped file's group color on its editor tab, with the group path in the tooltip. Turn this off with the `tabGroup.colorEditorTabs` setting.
- Drag tabs or groups to the view background to move them to the top level.
- Keep the visible Tabs view selection synchronized with the active supported editor tab, opening only its containing group and folder path.
- Switch the Tabs view between a GitLens-style file tree and a flat list from the view overflow menu.
- Use Manual Reorder in List view to reorder tabs and groups without changing group membership.
- Sort tabs by file URI and groups by name, across the whole tree or within one group.
- Sort saved groups by name from the Saved Groups panel.
- Close selected tabs with the row's close button, a live group from its context menu, or either with Ctrl+Backspace/Ctrl+Delete (Cmd+Backspace/Cmd+Delete on macOS) when the item is focused in Tabs or Recent Tabs.
- Rename, recolor, move, sort, save, ungroup, or close a group from its context menu. Change Color is also the group's row button, and clicking a group selects it while its arrow expands or collapses it.
- Add tabs or live tab groups to GitHub Copilot Chat as file attachments.
- Collapse and expand all live groups, or toggle all saved snapshots in the Saved Groups panel.
- Preserve group membership, order, names, colors, and collapsed state in workspace state.
- Save named group snapshots, shown in a collapsed Saved Groups panel, and restore their supported tabs after they are closed.
- Save any folder shown in the Tabs tree as a snapshot directly, without creating a live group first.
- Show an unsaved-file decoration for text editors.
- Track text, text-diff, custom-editor, notebook, notebook-diff, and input-less system editor tabs.
- Show ungrouped tabs in a Recent Tabs view ordered by most recently viewed.

## Usage

Open the **Tab Group** activity-bar view. Drag tabs directly to group them. Each new group gets the lowest unused default name, such as **Group 1**, prefilled in the naming prompt. Keep it or enter a unique name. Use the view title actions to enable **Manual Reorder** and to collapse, expand, or reset all groups.

Drag a group onto one of its siblings to move it just before that sibling, onto a group with a different parent to nest it there, or onto a tab to place it just before that tab in the tab's group. To nest a group inside a sibling, or anywhere else, use **Move to Group...** from its context menu and pick the new parent by its path, or **Top level**. A group cannot be moved inside itself. Group names are unique among the groups that share a parent, so two parents can each hold a group with the same name. **Reload from Disk** on a tab discards its unsaved changes and shows the file as it is on disk. On a file without unsaved changes it does nothing. **Remove from Group** moves a tab up one level, and **Ungroup** puts a group's tabs and subgroups in its place. **Close Grouped Tabs**, **Save Group...** and **Add to Chat** include every tab beneath the group, and a saved snapshot of a nested group holds all of those tabs as one flat group.

A group whose last file closes stays in the tree, collapsed, with its name, color and position, and so does every parent left without a file. A file opened into it later, for example through an open link, lands back in the same group. **Close Grouped Tabs** closes the files beneath a group and removes the group with its subgroups, or removes an empty group. If a modified file's save prompt is cancelled, the group stays.

Empty or whitespace-only names generate a unique default. Cancelling the creation prompt keeps its default; cancelling a rename preserves the current name. Existing groups are never renumbered after deletion, sorting, or reload.

Use the **...** menu in the Tabs view title to switch between **View as Tree** and **View as List**. Tree mode groups resource-backed tabs by workspace-relative directory inside the root and each named group. Resource-backed tabs outside the current workspace, and tabs without a usable resource path, remain direct leaves; external resource tabs show their full location in the tooltip. The selected view is persisted with the workspace. **Manual Reorder** is available only in List view, while the predefined URI sort actions remain available in both views.

![Active editor tab selection](docs/assets/active-tab-selection.gif)

![Sorting grouped tabs](docs/assets/sort.gif)

Dropping an item onto another inserts it immediately before the target. With **Manual Reorder** enabled, tabs and groups can only be reordered within their current parent, so reordering never changes group membership. The view title shows **Tabs (Reordering)** until you select **Done**. The view-title sort control orders the tabs of the root and of every group by File URI, and the groups at every level by name. The view-title control switches to the opposite direction after it is used. **Sort Group: A to Z** and **Sort Group: Z to A** in a group's context menu order only that group's own tabs by File URI and its own subgroups by name. Tabs and groups reorder only among the positions their own kind already holds in the same parent. Sorting changes the Tabs tree only; it does not reorder VS Code's editor tabs. The **Recent Tabs** view lists ungrouped tabs by most recent activation; drag a tab from it onto a group in the **Tabs** view to organize it.

![Saved Groups panel](docs/assets/saved-groups.gif)

Hover a folder in the **Tabs** tree and use the save action on the row to snapshot every open tab below that folder, including nested subfolders, in one step. The snapshot uses the folder's stable identity, so saving the same folder again updates its existing snapshot instead of adding a duplicate.

Use **Save Group...** from a group context menu to create or update a snapshot without entering a name. The snapshot uses the live group's ID as its stable identity and its group label as the display name, showing **untitled** when the group has no name. Renaming a live group automatically updates the title of its saved snapshot. Saving the same live group again updates its existing snapshot. Expand the **Saved Groups** panel to see snapshots and their tab counts, then expand a snapshot to inspect its saved files. Duplicate file names show the shortest distinguishing parent path. Use the panel toolbar to sort snapshots by name, expand or collapse all snapshots, restore all snapshots, or delete all snapshots. Saved snapshot order is persisted, and when snapshots share a tab, **Restore All Saved Groups** gives that tab to the first snapshot shown in the panel. Use a snapshot's folder action to restore it or its trash action to remove it from saved workspace storage. **Restore Saved Group...** is also available from the Command Palette.

## Opening Files Into A Group

Scripts and other tools can open files straight into a group. Each level of the slash-separated group path is matched against existing group names and created when missing, and a file already open in another group moves to this one.

From a shell, open a link whose `payload` is base64url-encoded JSON naming the group and the files:

```bash
payload=$(printf '%s' '{"group":[{"label":"work","color":"none"},"project","task","main"],"paths":["/abs/path/a.ts","/abs/path/b.ts"]}' | basenc --base64url -w0 | tr -d '=')
code --open-url "vscode://raddessi.tab-group/open?payload=$payload"
```

`group` is a list of levels, top level first. A level is a label, which may contain `/`, or `{"label": ..., "color": ...}`, where `color` is a color id such as `charts.red`, or `none`, and applies only when the link creates that group. A group created without a color takes its parent's color when it is the parent's first subgroup, and a random least-used color otherwise, so a project, its first task and that task's first session share one color. An existing group always keeps its color. `group` may also be one slash-separated string. Each path is absolute or a URI. The encoding keeps file names containing `&`, `+`, `%` or `=` intact through VS Code's URI decoding. From another extension, run the `tabsTreeView.addToGroup` command with the group path (a slash-separated string or an array of levels) and an array of URIs or absolute paths.

## Reading Open Tabs From Other Programs

Each VS Code window keeps its tabs and groups in `$XDG_STATE_HOME/tab-group/windows/<pid>.json` (`~/.local/state/tab-group/windows/` when `XDG_STATE_HOME` is unset), where `pid` is that window's extension host process. The file is rewritten on every change and removed when the window closes. Files left behind by a window that exited without cleaning up are removed when the next window starts, and a file whose `pid` is no longer running is stale.

The file holds `version`, `pid`, `updatedAt`, `workspaceFolders`, and `items`: the tree in display order. A group has `label`, `color`, `collapsed` and `children`. A tab has `label`, `path` (local files), `uri`, `active` (the active tab of its editor split), `dirty`, `firstSeenAt` (the time this window first saw the tab), and, once this window has seen one, `lastEditedAt` and `lastSavedAt`. These two belong to the document, so every tab showing the same file has the same values. `lastEditedAt` is the time of the last change typed or pasted into a document that then had unsaved changes. A file rewritten on disk by another program, and an undo back to the saved text, leave it unchanged. `lastSavedAt` is the time of the last save made in VS Code. All three times are ISO 8601, are kept in memory only, and reset when the window reloads or the tab closes. While a document is being edited, the file is rewritten at most once every two seconds.

## Tab support

### Add to Chat

![Add to Chat](docs/assets/add-to-chat.gif)

With GitHub Copilot Chat enabled, right-click a tab or live group in **Tabs**, a tab in **Recent Tabs**, or a saved group or file in **Saved Groups**, and choose **Add to Chat**. Tab and saved-group rows also offer it as their leftmost inline button. Select multiple tabs or groups to attach their files together. The action adds context to the chat input without sending a message or changing your tab groups. Saved groups use their stored file URIs without reopening tabs or restoring the snapshot.

Duplicate files are attached once. Text, custom-editor, and notebook tabs use their file resource; diffs use the modified file, matching VS Code's **Add File to Chat** behavior. Local, remote, and untitled resources are supported. System tabs and unsupported URI schemes are skipped; a selection with no supported files shows an informational message. Saved files must still be accessible for chat to read their contents.

### Supported Inputs

Tab Group supports text editors, text diffs, custom editors, notebooks, and notebook diffs with stable IDs. Saved tab groups restore the same resource-backed input types.

System editor tabs that VS Code exposes without a public input, including Settings, Keyboard Shortcuts, and extension detail pages, appear in the Tabs tree. They can be grouped and closed while open. VS Code does not expose a public operation to activate or reopen an individual system-editor instance, so these tabs are not included in Saved Groups. When saving a mixed group, Tab Group saves its restorable tabs and reports any skipped live-only tabs; a group containing only live-only tabs cannot be saved. Restoring into the existing live group preserves any currently open live-only system tabs while replacing its saved-tab members.

Terminal and webview panel tabs remain omitted. `TabInputTerminal` has no public identity fields, while `TabInputWebview` exposes only a view type rather than an individual instance identity. Unknown and future tab inputs are also skipped when a stable current-session identity cannot be derived.

## Development

```bash
npm ci
npm run compile
npm run test:unit
npm run test:e2e
```

Use **Run Extension** in VS Code to launch an Extension Development Host. See [docs/testing.md](docs/testing.md) for automated and manual testing, and [docs/development.md](docs/development.md) for packaging, CI, and Marketplace releases.

Automatic stable and preview releases skip documentation-, test-, and CI-only changes; regular CI still runs.
Release-prep PRs can be merged by the release app after CI without bypassing the separate `dev` checks.

## Contributing and Support

Please report defects and feature requests in the [issue tracker](https://github.com/billgoo/vscode-tab-group/issues). Read [SUPPORT.md](SUPPORT.md) for support expectations.
