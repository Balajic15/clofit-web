/** The clothes on the home page rail, from public/rack/garments.json. */

/** The rail's order, left to right. */
export const KIND_ORDER = ['shirt', 'pants', 'gown', 'top', 'jeans', 'other'] as const;
export type GarmentKind = (typeof KIND_ORDER)[number];

/** One garment in public/rack/garments.json. */
export interface ShowcaseGarment {
  /** Which group it hangs with; groups go in KIND_ORDER, anything else last. */
  kind?: GarmentKind;
  /** A WebP with a transparent background, cropped to the garment and its hanger. */
  src: string;
  /** What it is, e.g. "Cream linen shirt"; shown while trying it on. */
  alt: string;
  /** The image's own size, in px. */
  width: number;
  height: number;
  /** Where the hanger hook is, 0–1 across the image. */
  hook: number;
  /** The garment's real length, which sets its size on the rail. */
  lengthCm: number;
  credit?: string;
  source?: string;
}

const MANIFEST = '/rack/garments.json';
let cached: Promise<ShowcaseGarment[]> | null = null;

/** The rail's garments in order; an empty list if the file can't be read. Read once per visit. */
export function loadRack(): Promise<ShowcaseGarment[]> {
  cached ??= fetch(MANIFEST)
    .then((res) => (res.ok ? (res.json() as Promise<{ garments?: ShowcaseGarment[] }>) : { garments: [] }))
    .then((d) => sortByKind((d.garments ?? []).filter((g) => g.src && g.alt && g.width > 0 && g.height > 0 && g.lengthCm > 0)))
    .catch(() => {
      cached = null; // try again next time
      return [];
    });
  return cached;
}

/** A garment's short name for links, from its file: "/rack/white-tee.webp" → "white-tee". */
export function slugOf(g: Pick<ShowcaseGarment, 'src'>): string {
  return (g.src.split('/').pop() ?? '').replace(/\.[a-z0-9]+$/i, '');
}

/** Shirts, then pants, gowns, tops, jeans and the rest; the manifest's order within each group. */
export function sortByKind<T extends { kind?: string }>(list: T[]): T[] {
  const rank = (k?: string) => {
    const i = KIND_ORDER.indexOf(k as GarmentKind);
    return i < 0 ? KIND_ORDER.length : i;
  };
  return list
    .map((g, i) => ({ g, i }))
    .sort((a, b) => rank(a.g.kind) - rank(b.g.kind) || a.i - b.i)
    .map((x) => x.g);
}
