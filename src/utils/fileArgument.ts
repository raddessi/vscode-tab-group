/**
 * Whether a file argument is a URI (`file:///a`, `vscode-remote://host/a`) rather than a path.
 * A Windows drive path such as `C:\a` is a path: URI schemes have at least two characters.
 */
export function isUriArgument(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(value);
}
