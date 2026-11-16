'use client';

// Accounts > Receivables (admin only): confirm a payment request yourself, without waiting for the client.
// If the client already sent a reference, it is filled in here and you can correct it before confirming. If not, you
// enter the details yourself. Confirming records a confirmed payment and marks the request paid, and that payment is
// what counts as money received in the accounts.

import { useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { formatMoney } from '@/lib/currency';
import { formatDateLong, todayISO } from '@/lib/format';
import { one, type InvoiceRow, type PaymentRow } from '@/lib/accountsCore';

const METHODS = ['Bank transfer', 'bKash', 'Nagad', 'Rocket', 'Cash', 'Cheque', 'Card', 'PayPal', 'Wise', 'Other'];

type Props = {
  invoice: InvoiceRow;
  submission: PaymentRow | null; // what the client already sent, if anything
  userId: string | null;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
  audit: (action: string, entity: string, entityId: string | null, detail: string) => Promise<void>;
};

export default function ConfirmPaymentModal({ invoice, submission, userId, onClose, onDone, audit }: Props) {
  const [amount, setAmount] = useState(String(submission?.amount ?? invoice.amount));
  const [date, setDate] = useState((submission?.payment_date ?? '').slice(0, 10) || todayISO());
  const [method, setMethod] = useState(submission?.payment_method || METHODS[0]);
  const [ref, setRef] = useState(submission?.transaction_id ?? '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const client = one(invoice.clients)?.company_name ?? 'the client';
  const methodChoices = METHODS.includes(method) ? METHODS : [method, ...METHODS];

  async function confirm() {
    const value = Number(amount);
    if (!amount || Number.isNaN(value) || value <= 0) return setError('Enter the amount that was received.');
    if (!date) return setError('Pick the date it was received.');
    setSaving(true);
    setError(null);
    const confirmedAt = new Date().toISOString();
    const fields = { amount: value, payment_method: method, transaction_id: ref.trim() || null, payment_date: date };
    let paymentId = submission?.id ?? null;
    if (submission) {
      const receipt = `F53-${submission.id.slice(0, 6).toUpperCase()}`;
      const { error: e } = await supabase.from('payments').update({ ...fields, confirmed_by: userId, confirmed_at: confirmedAt, receipt_number: receipt, status: 'confirmed' }).eq('id', submission.id);
      if (e) {
        setSaving(false);
        return setError(e.message);
      }
    } else {
      if (!invoice.client_id) {
        setSaving(false);
        return setError('This request has no client linked, so it cannot be confirmed here.');
      }
      const id = crypto.randomUUID();
      paymentId = id;
      const { error: e } = await supabase.from('payments').insert({
        id,
        invoice_id: invoice.id,
        project_id: invoice.project_id,
        client_id: invoice.client_id,
        ...fields,
        notes: note.trim() || 'Confirmed by an admin without a client submission',
        submitted_by: 'team',
        confirmed_by: userId,
        confirmed_at: confirmedAt,
        receipt_number: `F53-${id.slice(0, 6).toUpperCase()}`,
        status: 'confirmed',
      });
      if (e) {
        setSaving(false);
        return setError(e.message);
      }
    }
    const { error: inv } = await supabase.from('invoices').update({ status: 'paid' }).eq('id', invoice.id);
    if (inv) {
      setSaving(false);
      return setError(`The payment was saved but the request could not be marked paid: ${inv.message}`);
    }
    if (invoice.client_id) {
      await supabase.from('activity_log').insert({ actor_id: userId, action: 'payment_received', entity_type: 'client', entity_id: invoice.client_id, detail: `পেমেন্ট কনফার্ম করা হয়েছে — ${invoice.currency} ${value.toLocaleString('en-US')}` });
    }
    await audit('payment_confirmed', 'payment', paymentId, `${invoice.request_number ?? 'Request'} · ${client}: ${formatMoney(value, invoice.currency)} by ${method}${submission ? '' : ' (no client submission)'}`);
    setSaving(false);
    await onDone(`Payment confirmed: ${formatMoney(value, invoice.currency)} added to the accounts.`);
  }

  return (
    <div className="ac-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ac-modal" role="dialog" aria-modal="true" aria-label="Confirm payment">
        <div className="ac-modal-head"><h2>Confirm payment</h2><button type="button" className="ac-ico ac-ico-plain" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="ac-modal-body">
          <p className="ac-note" style={{ marginTop: 0 }}>
            <b>{invoice.request_number ?? 'Payment request'}</b> · {client} · {formatMoney(invoice.amount, invoice.currency)}{invoice.due_date ? ` · due ${formatDateLong(invoice.due_date)}` : ''}.{' '}
            {submission ? 'The client sent these details. Correct anything that is wrong, then confirm.' : 'The client has not sent a reference. Enter what you received to confirm it yourself.'}
          </p>
          <div className="ac-grid2">
            <label>Amount received ({invoice.currency})<input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></label>
            <label>Date received<input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} /></label>
            <label>Paid by<select value={method} onChange={(e) => setMethod(e.target.value)}>{methodChoices.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
            <label>Reference / transaction ID<input type="text" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Optional" /></label>
          </div>
          {!submission && <label>Note (optional)<input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Paid in cash at the office" /></label>}
          {error && <p className="ac-error-inline">{error}</p>}
        </div>
        <div className="ac-modal-foot">
          <button type="button" className="ac-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="ac-primary" onClick={() => void confirm()} disabled={saving}>{saving ? 'Confirming…' : 'Confirm and add money'}</button>
        </div>
      </div>
    </div>
  );
}
