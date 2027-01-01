import { useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { apiHeaders } from '../lib/clientStore';
import { formatBdt } from '../shared/bd';
import type { ApiEnvelope, StoreSettings } from '../shared/types';

export function AboutPage({
  settings,
  onNavigate,
}: {
  settings: StoreSettings;
  onNavigate: (path: string) => void;
}) {
  return (
    <div className="max-w-[1000px] mx-auto px-4 lg:px-6 py-8 space-y-6">
      <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 sm:p-8 space-y-4">
        <div className="text-xs font-semibold text-[#06718B]">About {settings.store.storeName}</div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#11222B]">
          {settings.store.taglineEn || 'Fast, Trusted Local E-Commerce Across Bangladesh'}
        </h1>
        <p className="text-sm text-[#425560] leading-relaxed">
          {settings.policies.aboutSummary}
        </p>
        <div className="grid sm:grid-cols-3 gap-4 pt-3">
          {[
            {
              title: settings.delivery.ownDeliveryEnabled
                ? `Local Rider (${settings.delivery.homeDistrict})`
                : `Hub: ${settings.delivery.homeDistrict}`,
              body: settings.delivery.ownDeliveryEnabled
                ? `Direct own-rider delivery inside ${settings.delivery.ownDeliveryDistricts.join(', ')} at ${formatBdt(settings.delivery.ownDeliveryFeeBdt)}.`
                : `Fast dispatch before ${settings.delivery.sameDayCutoffHour}:00 daily across Dhaka and nationwide.`,
            },
            {
              title: '64 District COD',
              body: `Inside Dhaka ${formatBdt(settings.delivery.dhakaMetroRule.baseFeeBdt)}, Outside Dhaka ${formatBdt(settings.delivery.outsideZoneRule.baseFeeBdt)}${settings.delivery.openBoxCheckEnabled ? ' with open-box check.' : '.'}`,
            },
            {
              title: `${settings.policies.returnWindowDays}-Day Size Exchange`,
              body: 'Hassle-free exchange for unworn apparel and footwear right from your doorstep.',
            },
          ].map((c) => (
            <div key={c.title} className="p-4 rounded-xl bg-[#F4F8FA] space-y-1">
              <div className="text-sm font-bold text-[#06718B]">{c.title}</div>
              <p className="text-xs text-[#425560] leading-relaxed">{c.body}</p>
            </div>
          ))}
        </div>
        <div className="pt-2 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/products')}
            className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
          >
            Browse Products
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/delivery-info')}
            className="px-5 py-2.5 rounded-lg border border-[#D5DFE6] text-xs font-semibold"
          >
            View Delivery Charges
          </button>
        </div>
      </div>
    </div>
  );
}

export function ContactPage({ settings }: { settings: StoreSettings }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('General Inquiry');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch('/api/v1/contact', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ name, phone, email, subject, message }),
      });
      const json = (await res.json()) as ApiEnvelope<unknown>;
      if (!json.success) {
        setStatus({ ok: false, text: json.error?.message ?? 'Could not send message.' });
        return;
      }
      setStatus({ ok: true, text: 'Message received! Our support desk will respond within 1 business day.' });
      setName('');
      setPhone('');
      setEmail('');
      setMessage('');
    } catch {
      setStatus({ ok: false, text: 'Network error submitting form.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[1100px] mx-auto px-4 lg:px-6 py-8">
      <div className="grid lg:grid-cols-[360px_minmax(0,1fr)] gap-6 items-start">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-5">
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-[#11222B]">Contact {settings.store.storeName}</h1>
            <p className="text-xs text-[#5A6D78]">
              {settings.store.businessHours || 'Customer support desk'}
            </p>
          </div>
          <div className="space-y-4 text-xs text-[#425560]">
            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-[#06718B] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-[#11222B]">Office &amp; Dispatch Hub</div>
                <p>{settings.store.addressEn}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Phone className="w-4 h-4 text-[#06718B] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-[#11222B]">Helpline</div>
                <p className="font-mono">{settings.store.helplinePhone}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mail className="w-4 h-4 text-[#06718B] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-[#11222B]">Email</div>
                <p>{settings.store.supportEmail}</p>
              </div>
            </div>
            {settings.store.tradeLicenseNo && (
              <div className="pt-2 border-t border-[#EEF3F6] text-[11px] text-[#6B7E89]">
                Trade License: {settings.store.tradeLicenseNo}
              </div>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-4 text-xs">
          <h2 className="text-base font-bold text-[#11222B]">Send Us a Message</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="h-10 px-3 rounded-lg border border-[#D5DFE6]" />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="BD phone (01XXXXXXXXX)" className="h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono" />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" className="h-10 px-3 rounded-lg border border-[#D5DFE6]" />
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="h-10 px-3 rounded-lg border border-[#D5DFE6]" />
          </div>
          <textarea required rows={4} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Write your order inquiry, exchange question, or corporate order request..." className="w-full p-3 rounded-lg border border-[#D5DFE6]" />
          <button type="submit" disabled={busy} className="px-6 py-2.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70] disabled:opacity-50">
            {busy ? 'Sending...' : 'Send Inquiry'}
          </button>
          {status && (
            <div className={`p-3 rounded-lg flex items-center gap-2 ${status.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
              {status.ok && <CheckCircle2 className="w-4 h-4" />}
              <span>{status.text}</span>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

export function PolicyPage({
  type,
  settings,
}: {
  type: 'privacy' | 'refund' | 'terms';
  settings: StoreSettings;
}) {
  const copy = {
    privacy: {
      title: 'Privacy Policy',
      updated: `Managed by ${settings.store.storeName}`,
      sections: [
        { heading: 'Privacy Summary', body: settings.policies.privacyPolicySummary },
        {
          heading: 'Courier Partner Sharing',
          body: 'Recipient name, phone, and address are shared strictly with selected delivery partners or own local riders to complete doorstep parcel delivery.',
        },
      ],
    },
    refund: {
      title: 'Return, Exchange & Refund Policy',
      updated: `${settings.policies.returnWindowDays}-Day Exchange Window`,
      sections: [
        {
          heading: 'Open-Box Parcel Check',
          body: settings.delivery.openBoxCheckEnabled
            ? 'Every Cash on Delivery customer is encouraged to check the product color, size, and physical condition in front of the delivery rider before paying.'
            : 'Please inspect your sealed parcel promptly upon delivery and contact support within the return window for any defect.',
        },
        { heading: 'Exchange & Return Rules', body: settings.policies.exchangePolicySummary },
      ],
    },
    terms: {
      title: 'Terms & Conditions',
      updated: `Managed by ${settings.store.storeName}`,
      sections: [
        { heading: 'Store Terms', body: settings.policies.termsSummary },
        {
          heading: 'Delivery Charges',
          body: `Inside Dhaka ${formatBdt(settings.delivery.dhakaMetroRule.baseFeeBdt)}, Sub-Dhaka ${formatBdt(settings.delivery.subDhakaRule.baseFeeBdt)}, Outside Dhaka ${formatBdt(settings.delivery.outsideZoneRule.baseFeeBdt)}${settings.delivery.ownDeliveryEnabled ? `, Own Local Rider (${settings.delivery.ownDeliveryDistricts.join(', ')}) ${formatBdt(settings.delivery.ownDeliveryFeeBdt)}` : ''}${settings.delivery.freeDeliveryEnabled && settings.delivery.freeDeliveryThresholdBdt > 0 ? `. Free delivery above ${formatBdt(settings.delivery.freeDeliveryThresholdBdt)}.` : '.'}`,
        },
        {
          heading: 'COD & Advance Rules',
          body: `Maximum COD order limit: ${formatBdt(settings.payments.maxCodOrderBdt)}. Prepaid orders receive ${formatBdt(settings.payments.prepaidDiscountBdt)} discount.`,
        },
      ],
    },
  }[type];

  return (
    <div className="max-w-[860px] mx-auto px-4 lg:px-6 py-8">
      <article className="bg-white rounded-2xl border border-[#E4EBF0] p-6 sm:p-8 space-y-5">
        <div className="border-b border-[#EEF3F6] pb-4 flex items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold text-[#11222B]">{copy.title}</h1>
            <p className="text-xs text-[#6B7E89] mt-1">{copy.updated}</p>
          </div>
          <ShieldCheck className="w-6 h-6 text-[#06718B] shrink-0" />
        </div>
        <div className="space-y-5">
          {copy.sections.map((s) => (
            <section key={s.heading} className="space-y-1.5">
              <h2 className="text-sm font-bold text-[#11222B]">{s.heading}</h2>
              <p className="text-sm text-[#425560] leading-relaxed">{s.body}</p>
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}
