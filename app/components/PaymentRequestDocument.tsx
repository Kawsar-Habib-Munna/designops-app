// The payment request as the client received it: same printed look as the receipt (ReceiptDocument), but it asks for the money
// instead of confirming it. No client hooks; plain tables only, so it prints and exports the same way as the receipt.
import { formatMoney } from '@/lib/currency';
import { AGENCY_INFO } from '@/lib/agencyInfo';
import RichText from './RichText';
import './receipt-document.css';

export type PaymentRequestData = {
  requestNumber: string | null;
  sentText: string; // already formatted: when the request was sent
  dueText: string | null; // already formatted
  clientName: string;
  company?: string | null;
  projectName: string;
  typeLabel: string;
  description: string;
  currency: string;
  amount: number;
  percentage?: number | null;
  paymentMethod?: string | null;
  instructions?: string | null; // as written in the editor (bold, bullets, line breaks)
  statusLabel: string;
  projectTotal?: number | null;
};

// "Account Holder Name : Name" lines (the **bold** marks of the editor removed) become label / value rows; null when the text is not made of such lines
function payRows(text: string): { label: string; value: string }[] | null {
  const lines = text.split(/\n+/).map((l) => l.replace(/\*\*|__/g, '').replace(/^\s*[-•*]\s+/, '').trim()).filter(Boolean);
  const rows = lines.map((l) => {
    const i = l.indexOf(':');
    return i > 0 ? { label: l.slice(0, i).trim().replace(/\.$/, ''), value: l.slice(i + 1).trim() } : null;
  });
  return rows.length > 0 && rows.every((r) => r && r.value) ? (rows as { label: string; value: string }[]) : null;
}

export default function PaymentRequestDocument({ data }: { data: PaymentRequestData }) {
  const money = formatMoney(data.amount, data.currency);
  const ref = data.requestNumber ?? '—';
  const rows = data.instructions ? payRows(data.instructions) : null;
  return (
    <div className="receipt-document theme-light rd-request">
      <div className="rd-card rd3">
        <div className="rd3-head">
          <div className="rd3-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/New%20Logo.png" alt="FLOW 53 - Innovate-Design-Elevate" className="rd-logo rd3-logo" />
          </div>
          <div className="rd3-ref">
            <div className="rd3-ref-label">Payment request</div>
            <div className="rd3-ref-date">{data.sentText}</div>
            <div className="rd3-ref-number">{ref}</div>
          </div>
        </div>
        <hr className="rd3-rule" />

        <table className="rd3-pair">
          <tbody>
            <tr>
              <td>
                <div className="rd3-cap">Billed to</div>
                <table className="rd3-kv">
                  <tbody>
                    <tr><th>Name</th><td>{data.clientName}</td></tr>
                    {data.company && data.company !== data.clientName && <tr><th>Company</th><td>{data.company}</td></tr>}
                    <tr><th>Project</th><td>{data.projectName}</td></tr>
                  </tbody>
                </table>
              </td>
              <td>
                <div className="rd3-cap">Billed by</div>
                <table className="rd3-kv">
                  <tbody>
                    <tr><th>Name</th><td>{AGENCY_INFO.name}</td></tr>
                    <tr><th>Address</th><td>{AGENCY_INFO.address}</td></tr>
                    <tr><th>Email</th><td>{AGENCY_INFO.email}</td></tr>
                  </tbody>
                </table>
              </td>
            </tr>
            <tr className="rd3-pair-row2">
              <td colSpan={2}>
                <div className="rd3-cap">Request details</div>
                <table className="rd3-kv">
                  <tbody>
                    <tr><th>Type</th><td>{data.typeLabel}</td></tr>
                    <tr><th>Due date</th><td>{data.dueText ?? 'On receipt'}</td></tr>
                    {data.paymentMethod && <tr><th>Pay by</th><td>{data.paymentMethod}</td></tr>}
                    <tr><th>Status</th><td>{data.statusLabel}</td></tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>

        <div className="rd3-cap rd3-cap-items">Payment summary</div>
        <table className="rd3-items">
          <thead>
            <tr>
              <th className="rd3-n">#</th>
              <th>Description</th>
              <th>Due date</th>
              <th className="rd3-r">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="rd3-n">1</td>
              <td className="rd3-desc">{data.description}{data.percentage ? ` (${data.percentage}%)` : ''}</td>
              <td>{data.dueText ?? 'On receipt'}</td>
              <td className="rd3-r rd3-strong">{money}</td>
            </tr>
          </tbody>
        </table>

        <table className="rd3-totals">
          <tbody>
            <tr>
              <td className="rd3-totals-spacer"></td>
              <td>
                <table className="rd3-totals-inner">
                  <tbody>
                    {data.projectTotal != null && data.projectTotal > 0 && (
                      <tr className="rd3-sub">
                        <th>Project total</th>
                        <td>{formatMoney(data.projectTotal, data.currency)}</td>
                      </tr>
                    )}
                    <tr className="rd3-grand">
                      <th>Amount due</th>
                      <td>{money}</td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>

        {data.instructions && (
          <>
            <div className="rd3-cap rd3-cap-items">How to pay</div>
            {rows ? (
              <table className="rd3-kv">
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.label}><th>{r.label}</th><td>{r.value}</td></tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <RichText text={data.instructions} className="rd3-instructions" />
            )}
          </>
        )}

        <div className="rd3-cap rd3-cap-items">Notes</div>
        <ul className="rd3-notes">
          <li>After you pay, submit the payment details (method, transaction ID and date) in your client portal so we can verify it.</li>
          <li>This is a computer-generated payment request, so no signature is needed.</li>
          <li>If any detail looks wrong, contact us and quote {ref}.</li>
        </ul>

        <div className="rd3-thanks">
          <div className="rd3-thanks-title">Thank you for your business!</div>
          <div className="rd3-thanks-sub">Questions about this request? Contact FLOW 53 Design and quote {ref}.</div>
        </div>
      </div>
    </div>
  );
}
