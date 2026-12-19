import { describe, expect, it } from 'vitest';
import { snapReady } from './engine';

const ids = { shirt: '1', kurta: '2', dress: '3', trousers: '4' };

describe('mirror engine choice', () => {
  it('uses Snap only when the token, Lens group and all four Lenses are set', () => {
    expect(snapReady({ apiToken: 't', lensGroupId: 'g', remoteApiSpecId: 's', lensIds: ids })).toBe(true);
    expect(snapReady({ apiToken: 't', lensGroupId: 'g', remoteApiSpecId: 's', lensIds: { ...ids, dress: '' } })).toBe(false);
    expect(snapReady({ apiToken: '', lensGroupId: 'g', remoteApiSpecId: 's', lensIds: ids })).toBe(false);
    expect(snapReady({ apiToken: 't', lensGroupId: '', remoteApiSpecId: '', lensIds: ids })).toBe(false);
  });
});
