// Typed signatures: the handwriting styles a signer can pick. `classic` is the original look (Georgia italic), so every SOW
// signed before this existed still looks the same. The fonts load from Google Fonts at runtime (see SignatureFonts.tsx).
export type SignatureFont = { key: string; label: string; family: string; css: string; size: number };

export const SIGNATURE_FONTS: SignatureFont[] = [
  { key: 'classic', label: 'Classic', family: '', css: "Georgia, 'Times New Roman', serif", size: 24 },
  { key: 'dancing', label: 'Dancing Script', family: 'Dancing Script:wght@600', css: "'Dancing Script', cursive", size: 30 },
  { key: 'greatvibes', label: 'Great Vibes', family: 'Great Vibes', css: "'Great Vibes', cursive", size: 34 },
  { key: 'allura', label: 'Allura', family: 'Allura', css: "'Allura', cursive", size: 34 },
  { key: 'sacramento', label: 'Sacramento', family: 'Sacramento', css: "'Sacramento', cursive", size: 34 },
  { key: 'caveat', label: 'Caveat', family: 'Caveat:wght@600', css: "'Caveat', cursive", size: 32 },
  { key: 'homemade', label: 'Homemade Apple', family: 'Homemade Apple', css: "'Homemade Apple', cursive", size: 22 },
  { key: 'satisfy', label: 'Satisfy', family: 'Satisfy', css: "'Satisfy', cursive", size: 28 },
];

export const fontByKey = (key: string | null | undefined): SignatureFont => SIGNATURE_FONTS.find((f) => f.key === key) ?? SIGNATURE_FONTS[0];

// one stylesheet for all of them (the classic one needs none)
export const SIGNATURE_FONTS_HREF = `https://fonts.googleapis.com/css2?${SIGNATURE_FONTS.filter((f) => f.family)
  .map((f) => `family=${f.family.replace(/ /g, '+')}`)
  .join('&')}&display=swap`;

// inline style for a typed signature in the chosen font (a script font is upright; Georgia stays italic like before)
export function signatureStyle(key: string | null | undefined): { fontFamily: string; fontStyle: 'italic' | 'normal'; fontSize: number } {
  const f = fontByKey(key);
  return { fontFamily: f.css, fontStyle: f.key === 'classic' ? 'italic' : 'normal', fontSize: f.size };
}
