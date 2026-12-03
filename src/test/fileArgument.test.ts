import { describe, expect, test } from '@jest/globals';
import { isUriArgument } from '../utils/fileArgument';

describe('isUriArgument', () => {
  test.each(['file:///home/a.ts', 'vscode-remote://ssh-remote+host/a.ts', 'untitled:Untitled-1'])(
    'treats %j as a URI',
    value => {
      expect(isUriArgument(value)).toBe(true);
    },
  );

  test.each(['/home/a.ts', 'relative/a.ts', 'C:\\work\\a.ts', 'C:/work/a.ts'])(
    'treats %j as a path',
    value => {
      expect(isUriArgument(value)).toBe(false);
    },
  );
});
