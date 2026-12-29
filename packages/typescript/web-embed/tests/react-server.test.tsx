// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Snap4ID } from '../src/react';

describe('server rendering', () => {
  it('renders the button or an empty div without a window', () => {
    expect(typeof window).toBe('undefined');
    const props = { partnerId: 'demo-school', unlockUrl: '/unlock' };
    expect(renderToString(<Snap4ID {...props} />)).toBe('<button type="button">Take ID photo</button>');
    expect(renderToString(<Snap4ID {...props} display="inline" className="a" />)).toBe('<div class="a"></div>');
  });
});
