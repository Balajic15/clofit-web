import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every file of the app's own code. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.(ts|html)$/.test(f) && !f.endsWith('.spec.ts') ? [p] : [];
  });
}

describe('privacy guard', () => {
  const files = sources(join(process.cwd(), 'src'));

  it('the app never calls an AI service itself: photos go only to CloFit’s server', () => {
    const direct = /hf\.space|huggingface\.co|api\.fashn\.ai|generativelanguage\.googleapis|stability\.ai|photoroom\.com|nvidia\.com/i;
    expect(files.filter((f) => direct.test(readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('the app never opens a live camera (photos come from the phone’s camera app or gallery)', () => {
    expect(files.filter((f) => /getUserMedia|mediaDevices|getDisplayMedia/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
