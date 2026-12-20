import { GroupPathLevel, noGroupColor } from '../models/types';
import { getGroupColorOption } from './color';

export type OpenRequest = {
  /**
   * The group path: a list of levels, top level first, or one slash-separated string. A level is a
   * label, which may itself contain `/`, or `{label, color}` giving the color its group gets when
   * this link creates it.
   */
  readonly group: string | readonly GroupPathLevel[];
  /** Absolute file paths or URIs. */
  readonly paths: readonly string[];
};

/**
 * Reads the `payload` of an open link: base64url-encoded JSON `{"group": [...], "paths": [...]}`.
 * Each `group` entry is a label or `{"label": ..., "color": ...}`, where `color` is a group color
 * id or `"none"`, and `group` may also be one slash-separated string.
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
  const isLevelList = (candidate: unknown): candidate is GroupPathLevel[] =>
    Array.isArray(candidate) && candidate.every(isGroupPathLevel);
  if ((typeof group !== 'string' && !isLevelList(group)) || !isStringList(paths)) {
    return undefined;
  }
  return { group, paths };
}

function isGroupPathLevel(candidate: unknown): candidate is GroupPathLevel {
  if (typeof candidate === 'string') {
    return true;
  }
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return false;
  }
  const { label, color } = candidate as Record<string, unknown>;
  return (
    typeof label === 'string' &&
    (color === undefined ||
      color === noGroupColor ||
      (typeof color === 'string' && getGroupColorOption(color) !== undefined))
  );
}

/** Encodes an open request as the `payload` of an open link. */
export function encodeOpenPayload(request: OpenRequest): string {
  return Buffer.from(JSON.stringify(request), 'utf8').toString('base64url');
}
