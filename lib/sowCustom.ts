// Custom sections of a SOW: extra titled blocks the admin adds after "Terms & Conditions" (for example "Assumptions" or
// "Out of scope"). Stored as JSON in sows.custom_sections. The body is the same lightweight formatted text as the terms.
export type CustomSection = { id: string; title: string; body: string };

export const MAX_CUSTOM_SECTIONS = 10;
let counter = 0;
export const newSectionId = () => `cs-${Date.now().toString(36)}-${(counter++).toString(36)}`;

// whatever came out of the database, as a safe list (anything malformed is dropped, never thrown on)
export function parseCustomSections(raw: unknown): CustomSection[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
    .map((s, i) => ({ id: typeof s.id === 'string' && s.id ? s.id : `cs-old-${i}`, title: typeof s.title === 'string' ? s.title : '', body: typeof s.body === 'string' ? s.body : '' }))
    .filter((s) => s.title.trim() !== '' || s.body.trim() !== '');
}

// what gets saved and shown: a section needs a title and some text; spaces are trimmed
export function cleanCustomSections(list: CustomSection[]): CustomSection[] {
  return list
    .map((s) => ({ id: s.id, title: s.title.trim(), body: s.body.trim() }))
    .filter((s) => s.title !== '' && s.body !== '')
    .slice(0, MAX_CUSTOM_SECTIONS);
}

// section numbers: scope, timeline, payment, terms are 01-04, custom sections follow, signatures come last
export const sectionNumber = (n: number) => String(n).padStart(2, '0');
