// Loads the typed-signature fonts. React 19 moves this stylesheet link into <head> and loads it once, however many
// signatures are on the page. Used by the SOW document (so the client sees the same handwriting) and the agency sign box.
import { SIGNATURE_FONTS_HREF } from '@/lib/signatureFonts';

export default function SignatureFonts() {
  return <link rel="stylesheet" href={SIGNATURE_FONTS_HREF} precedence="default" />;
}
