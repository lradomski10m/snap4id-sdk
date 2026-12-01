import { describe, expect, it } from 'vitest';

import * as api from '../src/index';

describe('partner-api scaffold', () => {
  it('loads', () => {
    expect(api).toBeDefined();
  });
});
