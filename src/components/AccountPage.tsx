import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Headphones,
  LogOut,
  MapPin,
  Package,
  Trash2,
  User,
  Wallet,
} from 'lucide-react';
import { apiHeaders, setAuthToken } from '../lib/clientStore';
import { BD_DIVISIONS_DISTRICTS, formatBdt } from '../shared/bd';
import type {
  ApiEnvelope,
  OrderRecord,
  SavedAddress,
  SupportTicket,
  UserAccount,
} from '../shared/types';

interface AccountPageProps {
  tab: 'profile' | 'orders' | 'addresses' | 'support';
  user: UserAccount | null;
  onUserChange: (user: UserAccount | null) => void;
  onNavigate: (path: string) => void;
}

export function AccountPage({ tab, user, onUserChange, onNavigate }: AccountPageProps) {
  // OTP Login state
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [authStep, setAuthStep] = useState<'phone' | 'otp'>('phone');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Account Data
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);

  // Profile form
  const [profileName, setProfileName] = useState(user?.name ?? '');
  const [profileEmail, setProfileEmail] = useState(user?.email ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  // Address form
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrName, setAddrName] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrDistrict, setAddrDistrict] = useState('Dhaka');
  const [addrUpazila, setAddrUpazila] = useState('Dhanmondi');
  const [addrText, setAddrText] = useState('');

  // Support ticket form
  const [tktSubject, setTktSubject] = useState('');
  const [tktOrderNo, setTktOrderNo] = useState('');
  const [tktCategory, setTktCategory] = useState<SupportTicket['category']>('order');
  const [tktMessage, setTktMessage] = useState('');
  const [tktMsg, setTktMsg] = useState<string | null>(null);

  const fetchAccount = useCallback(async () => {
    if (!user) return;
    const res = await fetch('/api/v1/account', { headers: apiHeaders() });
    const json = (await res.json()) as ApiEnvelope<{
      user: UserAccount;
      orders: OrderRecord[];
      tickets: SupportTicket[];
    }>;
    if (json.success && json.data) {
      onUserChange(json.data.user);
      setOrders(json.data.orders);
      setTickets(json.data.tickets);
      setProfileName(json.data.user.name);
      setProfileEmail(json.data.user.email);
      setAddrName(json.data.user.name);
      setAddrPhone(json.data.user.phone);
    }
  }, [user?.id]);

  useEffect(() => {
    if (user) void fetchAccount();
  }, [user?.id]);

  const handleRequestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const res = await fetch('/api/v1/auth/request-otp', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ phone: phoneInput }),
      });
      const json = (await res.json()) as ApiEnvelope<{ phone: string; message?: string; smsSent?: boolean }>;
      if (!json.success || !json.data) {
        if (json.error?.code === 'SMS_GATEWAY_NOT_CONFIGURED') {
          setAuthError(
            'Live SMS OTP is not yet configured. Add SMS_API_KEY and SMS_SENDER_ID in Settings → Secrets to enable customer sign-in.'
          );
        } else {
          setAuthError(json.error?.message ?? 'Could not send OTP.');
        }
        return;
      }
      setOtpInput('');
      setAuthNotice(json.data.message ?? `A 6-digit code was sent to ${json.data.phone}.`);
      setAuthStep('otp');
    } catch {
      setAuthError('Network error sending OTP.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/v1/auth/verify-otp', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ phone: phoneInput, code: otpInput }),
      });
      const json = (await res.json()) as ApiEnvelope<{ token: string; user: UserAccount }>;
      if (!json.success || !json.data) {
        setAuthError(json.error?.message ?? 'Invalid OTP code.');
        return;
      }
      setAuthToken(json.data.token);
      onUserChange(json.data.user);
      setAuthNotice(null);
    } catch {
      setAuthError('Network error verifying OTP.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/v1/auth/logout', { method: 'POST', headers: apiHeaders() });
    setAuthToken(null);
    onUserChange(null);
    setAuthStep('phone');
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    const res = await fetch('/api/v1/account/profile', {
      method: 'PATCH',
      headers: apiHeaders(),
      body: JSON.stringify({ name: profileName, email: profileEmail }),
    });
    const json = (await res.json()) as ApiEnvelope<UserAccount>;
    if (json.success && json.data) {
      onUserChange(json.data);
      setProfileMsg('Profile saved.');
    }
  };

  const handleAddAddress = async (e: FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/v1/account/addresses', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({
        label: addrLabel,
        recipientName: addrName,
        phone: addrPhone,
        district: addrDistrict,
        upazila: addrUpazila,
        address: addrText,
      }),
    });
    const json = (await res.json()) as ApiEnvelope<SavedAddress[]>;
    if (json.success && json.data && user) {
      onUserChange({ ...user, addresses: json.data });
      setAddrText('');
    }
  };

  const handleDeleteAddress = async (id: string) => {
    const res = await fetch(`/api/v1/account/addresses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: apiHeaders(),
    });
    const json = (await res.json()) as ApiEnvelope<SavedAddress[]>;
    if (json.success && json.data && user) {
      onUserChange({ ...user, addresses: json.data });
    }
  };

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    setTktMsg(null);
    const res = await fetch('/api/v1/support/tickets', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({
        phone: user?.phone ?? phoneInput,
        customerName: user?.name ?? 'Guest Buyer',
        subject: tktSubject,
        orderNo: tktOrderNo,
        category: tktCategory,
        message: tktMessage,
      }),
    });
    const json = (await res.json()) as ApiEnvelope<SupportTicket>;
    if (!json.success || !json.data) {
      setTktMsg(json.error?.message ?? 'Could not submit ticket.');
      return;
    }
    setTickets((prev) => [json.data!, ...prev]);
    setTktSubject('');
    setTktOrderNo('');
    setTktMessage('');
    setTktMsg(`Ticket ${json.data.ticketNo} submitted.`);
  };

  // Sign-In View (allows direct support submission too if tab === 'support')
  if (!user && tab !== 'support') {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 sm:p-8 space-y-5 shadow-sm">
          <div className="space-y-1 text-center">
            <h1 className="text-xl font-bold text-[#11222B]">Sign In to FS Global Mart</h1>
            <p className="text-xs text-[#5A6D78]">
              Use your 11-digit Bangladesh mobile number to view orders, addresses, and support tickets.
            </p>
          </div>

          {authStep === 'phone' ? (
            <form onSubmit={handleRequestOtp} className="space-y-3">
              <div className="space-y-1 text-xs">
                <label htmlFor="auth-phone" className="font-semibold text-[#2B3E48]">
                  Bangladesh Mobile Number
                </label>
                <input
                  id="auth-phone"
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="01712345601"
                  className="w-full h-11 px-3 rounded-lg border border-[#D5DFE6] font-mono text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full h-11 rounded-lg bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055A70] disabled:opacity-50"
              >
                {authBusy ? 'Sending OTP...' : 'Send Login OTP'}
              </button>
              <p className="text-[11px] text-[#6B7E89] text-center">
                A 6-digit verification code will be delivered by SMS.
              </p>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              {authNotice && (
                <div className="p-3 rounded-lg bg-[#E6F4F7] text-[#06718B] text-xs text-center">
                  {authNotice}
                </div>
              )}
              <div className="space-y-1 text-xs">
                <label htmlFor="auth-otp" className="font-semibold text-[#2B3E48]">Enter 6-Digit OTP</label>
                <input
                  id="auth-otp"
                  type="text"
                  required
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg border border-[#D5DFE6] font-mono text-center tracking-widest text-base"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full h-11 rounded-lg bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055A70] disabled:opacity-50"
              >
                {authBusy ? 'Verifying...' : 'Verify & Continue'}
              </button>
              <button
                type="button"
                onClick={() => setAuthStep('phone')}
                className="w-full text-xs text-[#5A6D78] hover:text-[#11222B]"
              >
                Change phone number
              </button>
            </form>
          )}

          {authError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs text-center">
              {authError}
            </div>
          )}
        </div>
      </div>
    );
  }

  const distObj =
    BD_DIVISIONS_DISTRICTS.find((d) => d.district === addrDistrict) ?? BD_DIVISIONS_DISTRICTS[0]!;

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6">
      <div className="grid lg:grid-cols-[240px_minmax(0,1fr)] gap-6 items-start">
        <aside className="bg-white rounded-2xl border border-[#E4EBF0] p-4 space-y-4">
          {user ? (
            <div className="border-b border-[#EEF3F6] pb-3 space-y-1">
              <div className="text-sm font-bold text-[#11222B]">{user.name}</div>
              <div className="text-xs font-mono text-[#5A6D78]">{user.phone}</div>
              <div className="pt-1 flex items-center gap-1.5 text-xs text-emerald-700 font-semibold tabular-nums">
                <Wallet className="w-3.5 h-3.5" />
                Wallet: {formatBdt(user.walletBalanceBdt)}
              </div>
            </div>
          ) : (
            <div className="border-b border-[#EEF3F6] pb-3">
              <div className="text-sm font-bold text-[#11222B]">Guest Support</div>
              <button
                type="button"
                onClick={() => onNavigate('/account')}
                className="text-xs font-semibold text-[#06718B] hover:underline mt-1"
              >
                Sign in with OTP
              </button>
            </div>
          )}

          <nav className="space-y-1 text-xs">
            {[
              { id: 'profile', path: '/account', label: 'Profile Overview', icon: User },
              { id: 'orders', path: '/account/orders', label: 'My Orders', icon: Package },
              { id: 'addresses', path: '/account/addresses', label: 'Saved Addresses', icon: MapPin },
              { id: 'support', path: '/account/support', label: 'Support Tickets', icon: Headphones },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg font-medium ${
                    tab === item.id
                      ? 'bg-[#E6F4F7] text-[#06718B] font-semibold'
                      : 'text-[#425560] hover:bg-[#F4F6F8]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
            {user && (
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg font-medium text-[#CF2345] hover:bg-rose-50"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            )}
          </nav>
        </aside>

        <section className="space-y-5 min-w-0">
          {tab === 'profile' && user && (
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF3F6] pb-3">
                <h1 className="text-xl font-bold text-[#11222B]">Profile Overview</h1>
                <div className="flex gap-4 text-xs tabular-nums">
                  <span>Orders: <strong>{orders.length}</strong></span>
                  <span>Tickets: <strong>{tickets.length}</strong></span>
                </div>
              </div>
              <form onSubmit={handleSaveProfile} className="max-w-lg space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-[#2B3E48]">Full Name</label>
                  <input
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#2B3E48]">Email Address</label>
                  <input
                    type="email"
                    value={profileEmail}
                    onChange={(e) => setProfileEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70]"
                >
                  Save Profile
                </button>
                {profileMsg && <p className="text-emerald-700 font-medium">{profileMsg}</p>}
              </form>
            </div>
          )}

          {tab === 'orders' && user && (
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-4">
              <h1 className="text-xl font-bold text-[#11222B]">My Orders ({orders.length})</h1>
              {orders.length === 0 ? (
                <p className="text-xs text-[#5A6D78]">You have not placed any orders with this number yet.</p>
              ) : (
                <div className="space-y-3">
                  {orders.map((ord) => (
                    <div key={ord.id} className="p-4 rounded-xl border border-[#E4EBF0] space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#06718B]">{ord.orderNo}</span>
                        <span className="uppercase font-semibold px-2 py-0.5 rounded bg-[#F4F8FA] text-[#11222B]">
                          {ord.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-[#425560]">
                        {ord.items.map((i) => `${i.titleEn} ×${i.qty}`).join(', ')}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#F0F4F7] tabular-nums">
                        <span className="text-[#6B7E89]">
                          {new Date(ord.createdAt).toLocaleDateString()} · {ord.district}
                        </span>
                        <span className="font-bold text-[#CF2345]">{formatBdt(ord.totalBdt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'addresses' && user && (
            <div className="space-y-5">
              <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-4">
                <h1 className="text-xl font-bold text-[#11222B]">Saved Addresses</h1>
                <div className="grid sm:grid-cols-2 gap-3">
                  {user.addresses.map((addr) => (
                    <div key={addr.id} className="p-4 rounded-xl border border-[#E4EBF0] text-xs space-y-1 relative">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#06718B]">{addr.label}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteAddress(addr.id)}
                          aria-label="Delete address"
                          className="text-[#8B9BA5] hover:text-[#CF2345]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="font-semibold text-[#11222B]">{addr.recipientName}</div>
                      <div className="text-[#425560]">{addr.address}</div>
                      <div className="text-[#6B7E89] font-mono">
                        {addr.upazila}, {addr.district} · {addr.phone}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <form onSubmit={handleAddAddress} className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-3 text-xs">
                <h2 className="text-base font-bold text-[#11222B]">Add New Address</h2>
                <div className="grid sm:grid-cols-3 gap-3">
                  <input value={addrLabel} onChange={(e) => setAddrLabel(e.target.value)} placeholder="Label (Home/Office)" className="h-10 px-3 rounded-lg border border-[#D5DFE6]" />
                  <input required value={addrName} onChange={(e) => setAddrName(e.target.value)} placeholder="Recipient name" className="h-10 px-3 rounded-lg border border-[#D5DFE6]" />
                  <input required value={addrPhone} onChange={(e) => setAddrPhone(e.target.value)} placeholder="01XXXXXXXXX" className="h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono" />
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <select
                    value={addrDistrict}
                    onChange={(e) => {
                      setAddrDistrict(e.target.value);
                      const d = BD_DIVISIONS_DISTRICTS.find((x) => x.district === e.target.value);
                      if (d?.upazilas[0]) setAddrUpazila(d.upazilas[0]);
                    }}
                    className="h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white"
                  >
                    {BD_DIVISIONS_DISTRICTS.map((d) => (
                      <option key={d.district} value={d.district}>{d.district}</option>
                    ))}
                  </select>
                  <select value={addrUpazila} onChange={(e) => setAddrUpazila(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white">
                    {distObj.upazilas.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <input required value={addrText} onChange={(e) => setAddrText(e.target.value)} placeholder="House, Road, Flat, Landmark" className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]" />
                <button type="submit" className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70]">
                  Save Address
                </button>
              </form>
            </div>
          )}

          {tab === 'support' && (
            <div className="space-y-5">
              <form onSubmit={handleCreateTicket} className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-3 text-xs">
                <h1 className="text-xl font-bold text-[#11222B]">Submit Support Ticket</h1>
                <p className="text-[#5A6D78]">
                  Need help with 7-day size exchange, open-box check, refund, or courier tracking? Our Dhaka support team responds directly here.
                </p>
                {!user && (
                  <input required value={phoneInput} onChange={(e) => setPhoneInput(e.target.value)} placeholder="Your BD mobile (01XXXXXXXXX)" className="w-full sm:w-64 h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono" />
                )}
                <div className="grid sm:grid-cols-3 gap-3">
                  <input required value={tktSubject} onChange={(e) => setTktSubject(e.target.value)} placeholder="Subject" className="sm:col-span-2 h-10 px-3 rounded-lg border border-[#D5DFE6]" />
                  <select value={tktCategory} onChange={(e) => setTktCategory(e.target.value as SupportTicket['category'])} className="h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white">
                    <option value="order">Order Issue</option>
                    <option value="delivery">Delivery &amp; Courier</option>
                    <option value="exchange">Size / Item Exchange</option>
                    <option value="refund">Return / Refund Claim</option>
                    <option value="general">General</option>
                  </select>
                </div>
                <input value={tktOrderNo} onChange={(e) => setTktOrderNo(e.target.value)} placeholder="Order No (optional, e.g. FSM-2026-1041)" className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono" />
                <textarea required rows={3} value={tktMessage} onChange={(e) => setTktMessage(e.target.value)} placeholder="Describe your request clearly..." className="w-full p-3 rounded-lg border border-[#D5DFE6]" />
                <button type="submit" className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70]">
                  Submit Ticket
                </button>
                {tktMsg && <p className="text-emerald-700 font-medium">{tktMsg}</p>}
              </form>

              {tickets.length > 0 && (
                <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-3">
                  <h2 className="text-base font-bold text-[#11222B]">Your Ticket History</h2>
                  {tickets.map((t) => (
                    <div key={t.id} className="p-4 rounded-xl border border-[#EEF3F6] space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#06718B]">{t.ticketNo}</span>
                        <span className="uppercase font-semibold px-2 py-0.5 rounded bg-[#F4F8FA] text-[#11222B]">
                          {t.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="font-semibold text-[#11222B]">{t.subject}</div>
                      <p className="text-[#425560]">{t.message}</p>
                      {t.adminReply && (
                        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                          <strong>Support Reply:</strong> {t.adminReply}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
