import { describe, expect, test } from '@jest/globals';
import { encodeOpenPayload, parseOpenPayload } from '../utils/openLink';

describe('open link payload', () => {
  test('round-trips file names that URI decoding would otherwise split', () => {
    const request = { group: 'project/task/main', paths: ['/a&b=c.ts', '/d+e%20f.ts', '/ü.ts'] };

    const payload = encodeOpenPayload(request);

    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parseOpenPayload(payload)).toEqual(request);
    expect(parseOpenPayload(decodeURIComponent(payload))).toEqual(request);
  });

  test('keeps a slash inside a label of a group list', () => {
    const request = { group: ['ansible-edge', 'feat/meta#28 AWS-LC', 'main'], paths: ['/x.ts'] };

    expect(parseOpenPayload(encodeOpenPayload(request))).toEqual(request);
  });

  test('keeps levels that name the color of their group', () => {
    const request = {
      group: [
        { label: 'showrunner', color: 'none' },
        { label: 'project', color: 'charts.red' },
        'main',
      ],
      paths: ['/x.ts'],
    };

    expect(parseOpenPayload(encodeOpenPayload(request))).toEqual(request);
  });

  test('reads a payload written by another program', () => {
    const payload = Buffer.from('{"group":"a/b","paths":["/x.ts"]}').toString('base64url');

    expect(parseOpenPayload(payload)).toEqual({ group: 'a/b', paths: ['/x.ts'] });
  });

  test.each([
    ['not base64 JSON', '%%%'],
    ['a JSON array', Buffer.from('[]').toString('base64url')],
    ['a missing group', Buffer.from('{"paths":[]}').toString('base64url')],
    ['a non-string path', Buffer.from('{"group":"a","paths":[1]}').toString('base64url')],
    ['a non-string label', Buffer.from('{"group":["a",1],"paths":[]}').toString('base64url')],
    [
      'a level without a label',
      Buffer.from('{"group":[{"color":"none"}],"paths":[]}').toString('base64url'),
    ],
    [
      'a level with an unknown color',
      Buffer.from('{"group":[{"label":"a","color":"mauve"}],"paths":[]}').toString('base64url'),
    ],
  ])('rejects %s', (description, payload) => {
    expect(parseOpenPayload(payload)).toBeUndefined();
  });
});
