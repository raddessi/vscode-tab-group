# Fork notes

This is `raddessi/vscode-tab-group`, a fork of `billgoo/vscode-tab-group` (upstream release 3.6.0). It exists so that Claude Code sessions run by Showrunner can open files into VS Code tab groups, one group per session, and so other programs can see which tabs are open and in which group. Upstream groups are flat and offer other programs no way to open a file into a group or read the open tabs, so the fork adds those. It publishes as `raddessi.tab-group` and is installed from a locally built `.vsix`.

Each entry below says what the fork does, why, and how.

## Nested groups

A group can contain other groups, so a session's files sit in `showrunner` > project > task > session.

- **Why:** a flat list of groups cannot show which session opened a file when many sessions run at once.
- **How:** a group's `children` holds tabs and groups in display order. A group records its parent in `parentId` (`null` at the root) and a tab records its immediate group in `groupId`. State saved before nesting existed loads unchanged, with a missing `parentId` filled in from the group's position.
- **Names** are unique among siblings, because the same session name recurs under every task.
- **Drag and drop:** dropping tabs on a tab or group joins that group. Dropping a group on a sibling moves it just before the sibling, and dropping it on a group with a different parent nests it there as the last child. A drop that would put a group inside itself or a descendant is ignored.
- **Move to Group...** (context menu) nests a group anywhere by choosing the new parent from a list of group paths, or Top level.
- **Remove from Group** moves a tab one level up. **Ungroup** puts a group's children in its place. Close, Add to Chat and Save act on every tab beneath a group, and saved groups are flat snapshots of every tab beneath.
- **Sort** sorts tabs and groups in every container from the view title, and a group's own sort sorts its direct children.

## Own publisher id

- **What:** the extension is `raddessi.tab-group`, not `jiapeiyao.tab-group`.
- **Why:** the marketplace copy then never updates over the fork. Both register the same view and command IDs, so only one of the two is installed at a time.
- **How:** workspace state is keyed by extension ID, so groups made under the upstream ID are not visible to the fork. Upstream's release workflows and marketplace docs are left as they are.

## Group colours

- **Twelve colours.** The six original ids (`charts.*`) are persisted in workspace state and saved groups, so they never change. Each colour renders through a `tabGroup.*` theme colour the extension declares, with dark, light and high-contrast values, because themes repurpose borrowed colours such as `terminal.ansiBright*`.
- **Colour picker** shows each colour as an SVG circle in `media/colors/`, because quick picks ignore theme icon colours. A unit test keeps the SVGs in step with the declared defaults.
- **Random unused colour:** a new group takes a random colour among those used least, so every colour is used once before any repeats.
- **Inherited colour:** a group created from a path takes its parent's colour when it is the parent's first subgroup, so a project, its first task and that task's first session share a colour. A path level can also name its colour (an id or `none`), applied only when the level is created.
- **No colour:** a group can be uncoloured (`colorId` is empty), offered in the picker as "No color".
- **Colour on editor tabs:** a file decoration provider colours every file open in a grouped text, custom editor or notebook tab with its group's colour, with the group path as the tooltip. `tabGroup.colorEditorTabs` turns it off.
- **Group icons** for a coloured group are SVGs in `media/groups/`, because VS Code draws a selected row's theme icon in the plain foreground colour. An uncoloured group uses the `layout-sidebar-left` theme icon.

## Opening files into a group

- **What:** the command `tabsTreeView.addToGroup(groupPath, files)` opens each file and moves its tab into the group at that path, creating missing levels and matching existing ones by name. A file already in another group moves, so the latest opener owns it. Paths must be absolute or URIs.
- **Why:** Showrunner's `showrunner-open` script needs a way to put a file in a session's group from outside VS Code.
- **How:** `vscode://raddessi.tab-group/open?payload=<base64url JSON {group, paths}>` calls the same command from `code --open-url`. The payload is base64url because VS Code percent-decodes a URI's query before the handler sees it, which would alter file names containing `&` or `+`. The group travels as a list of levels because task names can contain `/`. VS Code decides which window handles a link.

## Open-tabs export

- **What:** each window keeps `$XDG_STATE_HOME/tab-group/windows/<extension host pid>.json` (default `~/.local/state/...`) up to date with its workspace folders and the tree of groups and tabs. A tab has its label, path or URI, whether it is active in its split, whether it has unsaved changes, `firstSeenAt`, and, once seen, `lastEditedAt` and `lastSavedAt`.
- **Why:** other programs, such as Showrunner, need to know which files are open, who opened them, and whether the user is editing them, so an agent does not overwrite a file the user has changed.
- **How:** the exporter rewrites the file on every change, through a temporary file and a rename so readers never see a partial file. An edit is a text document change that leaves the document with unsaved changes. A program rewriting the file on disk reloads a clean document, so it does not count. Edits are tracked per document URI, and a save is a save made in VS Code. Edits rewrite the file at most once every two seconds, and saves rewrite it at once. `firstSeenAt`, `lastEditedAt` and `lastSavedAt` are in memory only, so they reset when the window reloads. The file is removed when the window closes, and files of exited processes are removed on start.

## Reload from Disk

- **What:** the context menu of a tab in the Tabs and Recent Tabs trees has **Reload from Disk**. It discards the unsaved changes of the tab's file and shows the file as it is on disk. On a file without unsaved changes it does nothing.
- **Why:** an agent or another program rewrites a file the user has open with unsaved changes. VS Code keeps the editor's text and asks only when the user saves, so the user needs a one-click way to take the disk version.
- **How:** the command shows the tab's document in its editor group, then runs VS Code's `workbench.action.files.revert`, which acts on the active editor. A tab selection reloads each selected tab.

## Groups survive their files

- **What:** a group with no tab beneath it stays in the tree with its name, colour and position, collapsed. It is removed only explicitly, by Close Grouped Tabs (once every tab beneath has closed, so a cancelled save prompt keeps the group), Ungroup or Reset.
- **Why:** a session's group should survive when its files close, so reopening a file puts it back in the same group.
- **How:** VS Code applies a row's collapsed state only when it creates the row, so an empty group's row id is `<id>:empty`, which recreates the row collapsed, and again, as stored, when the group gains a tab.

## Tree view interactions

- **Group rows** carry a no-op click command, because VS Code toggles a tree row on any click unless the row has a command. Clicking selects the group and only the twistie expands or collapses it. The only row button on a group is Change Color, and the rest of its actions are in the context menu.
- **Tab rows** have two row buttons, Add to Chat and Close. Remove from Group is in the context menu only. Close is also in the context menu and on Ctrl+Backspace and Delete.
- **Add to New Group...** (tab context menu) creates a group where the clicked tab sits, in its parent, moves the selected tabs into it with the clicked tab first, then asks for the name. Dragging creates a group only from two top-level tabs, which is rare once everything is grouped.
