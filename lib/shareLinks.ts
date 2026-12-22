// Share links for client-portal pages (SOW, payment request) that the admin sends over WhatsApp.
// The link opens the real portal page; if the client is not signed in, the sign-in page returns them here afterwards.

export function clientPageUrl(path: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${path}`;
}

export const paymentLinkPath = (projectId: string, invoiceId: string) => `/client/project/${projectId}/payments/confirm?invoice=${invoiceId}`;
export const sowLinkPath = (projectId: string) => `/client/project/${projectId}/sow`;

function waDigits(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '880' + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith('1')) digits = '880' + digits;
  return digits;
}

// wa.me link with the message prefilled; with a phone it opens that chat, without one WhatsApp asks who to send it to
export function whatsappShareUrl(message: string, phone?: string | null): string {
  const digits = phone ? waDigits(phone) : '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

// only same-site client paths are allowed as a post-sign-in destination (no open redirect)
export function safeClientNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/client/') || next.startsWith('//') || next.includes('\\')) return null;
  return next;
}
