export type OpenRequest = {
  /**
   * The group path: a list of labels, top level first, or one slash-separated string. A label in
   * a list may itself contain `/`.
   */
  readonly group: string | readonly string[];
  /** Absolute file paths or URIs. */
  readonly paths: readonly string[];
};

/**
 * Reads the `payload` of an open link: base64url-encoded JSON `{"group": ["a", "b"], "paths": [...]}`,
 * where `group` may also be a slash-separated string.
 * The encoding uses only characters that URI decoding leaves unchanged, so file names containing
 * `&`, `+`, `%` or `=` arrive intact. Returns undefined for a malformed payload.
 */
export function parseOpenPayload(payload: string): OpenRequest | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }

  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const { group, paths } = value as Record<string, unknown>;
  const isStringList = (candidate: unknown): candidate is string[] =>
    Array.isArray(candidate) && candidate.every(item => typeof item === 'string');
  if ((typeof group !== 'string' && !isStringList(group)) || !isStringList(paths)) {
    return undefined;
  }
  return { group, paths };
}

/** Encodes an open request as the `payload` of an open link. */
export function encodeOpenPayload(request: OpenRequest): string {
  return Buffer.from(JSON.stringify(request), 'utf8').toString('base64url');
}
