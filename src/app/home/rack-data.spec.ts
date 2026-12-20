import { describe, expect, it } from 'vitest';
import { slugOf, sortByKind } from './rack-data';

describe('rack data', () => {
  it('names a garment by its file, for links', () => {
    expect(slugOf({ src: '/rack/white-tee.webp' })).toBe('white-tee');
    expect(slugOf({ src: '/rack/dark-jeans.WEBP' })).toBe('dark-jeans');
  });

  it('puts unknown kinds last, keeping their order', () => {
    const list = [{ kind: 'hat' }, { kind: 'jeans' }, {}, { kind: 'shirt' }];
    expect(sortByKind(list)).toEqual([{ kind: 'shirt' }, { kind: 'jeans' }, { kind: 'hat' }, {}]);
  });
});
