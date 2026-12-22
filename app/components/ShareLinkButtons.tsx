'use client';

import { useState } from 'react';
import { clientPageUrl, whatsappShareUrl } from '@/lib/shareLinks';

// "WhatsApp" + "Copy link" for a client-portal page: the message carries the link, the client opens it and lands on the page
export default function ShareLinkButtons({ path, message, phone, block }: { path: string; message: (link: string) => string; phone?: string | null; block?: boolean }) {
  const cls = `btn btn-ghost btn-sm${block ? ' btn-block' : ''}`;
  const [copied, setCopied] = useState(false);
  const link = clientPageUrl(path);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy this link', link);
    }
  }

  return (
    <>
      <a className={cls} href={whatsappShareUrl(message(link), phone)} target="_blank" rel="noopener noreferrer" title={phone ? 'Send on WhatsApp' : 'Share on WhatsApp'}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-11.8 7L3 20l1.6-5A8 8 0 1 1 20 11.5Z" /><path d="M9 9.2c.3 2 2 3.8 4 4.6l1.2-1.1 1.8.8c-.3 1-1.2 1.6-2.3 1.5-2.9-.4-5.3-2.8-5.7-5.7-.1-1.1.5-2 1.5-2.3l.8 1.8Z" /></svg> WhatsApp
      </a>
      <button type="button" className={cls} onClick={copy} title="Copy the link to share">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{copied ? <path d="m5 12 5 5 9-10" /> : (<><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>)}</svg> {copied ? 'Link copied' : 'Copy link'}
      </button>
    </>
  );
}
