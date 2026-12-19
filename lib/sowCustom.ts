// Custom sections of a SOW: extra titled blocks the admin adds (for example "Assumptions" or "Out of scope") and places
// anywhere between the built-in sections. Stored as JSON in sows.custom_sections. The body is the same lightweight formatted
// text as the terms. Section numbers run in reading order, so inserting one renumbers everything after it.

// the built-in sections a custom section can be placed after (the signatures always stay last)
export type Slot = 'parties' | 'scope' | 'timeline' | 'payment' | 'terms';
export const SLOTS: { key: Slot; label: string }[] = [
  { key: 'parties', label: 'Parties' },
  { key: 'scope', label: 'Scope of Work' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'payment', label: 'Payment Terms' },
  { key: 'terms', label: 'Terms & Conditions' },
];
export const DEFAULT_SLOT: Slot = 'terms'; // where a section sits unless placed elsewhere (and where all earlier ones are)
const isSlot = (v: unknown): v is Slot => SLOTS.some((s) => s.key === v);

export type CustomSection = { id: string; title: string; body: string; after: Slot };

export const MAX_CUSTOM_SECTIONS = 10;
let counter = 0;
export const newSectionId = () => `cs-${Date.now().toString(36)}-${(counter++).toString(36)}`;

// whatever came out of the database, as a safe list (anything malformed is dropped, never thrown on)
export function parseCustomSections(raw: unknown): CustomSection[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
    .map((s, i) => ({
      id: typeof s.id === 'string' && s.id ? s.id : `cs-old-${i}`,
      title: typeof s.title === 'string' ? s.title : '',
      body: typeof s.body === 'string' ? s.body : '',
      after: isSlot(s.after) ? s.after : DEFAULT_SLOT,
    }))
    .filter((s) => s.title.trim() !== '' || s.body.trim() !== '');
}

// what gets saved and shown: a section needs a title and some text; spaces are trimmed
export function cleanCustomSections(list: CustomSection[]): CustomSection[] {
  return list
    .map((s) => ({ id: s.id, title: s.title.trim(), body: s.body.trim(), after: isSlot(s.after) ? s.after : DEFAULT_SLOT }))
    .filter((s) => s.title !== '' && s.body !== '')
    .slice(0, MAX_CUSTOM_SECTIONS);
}

export const sectionNumber = (n: number) => String(n).padStart(2, '0');

// the custom sections that come right after a built-in one, in the order they were arranged
export const customAfter = (list: CustomSection[], slot: Slot) => list.filter((c) => c.after === slot);

// Numbers in reading order. "Parties" has none; the numbered built-ins and the custom sections are counted as they appear,
// and the signatures take the next number after everything.
export function layoutNumbers(list: CustomSection[]): { builtin: Record<Exclude<Slot, 'parties'>, string>; custom: Record<string, string>; signatures: string } {
  let n = 0;
  const custom: Record<string, string> = {};
  for (const c of customAfter(list, 'parties')) custom[c.id] = sectionNumber(++n);
  const builtin = {} as Record<Exclude<Slot, 'parties'>, string>;
  for (const slot of ['scope', 'timeline', 'payment', 'terms'] as const) {
    builtin[slot] = sectionNumber(++n);
    for (const c of customAfter(list, slot)) custom[c.id] = sectionNumber(++n);
  }
  return { builtin, custom, signatures: sectionNumber(++n) };
}
