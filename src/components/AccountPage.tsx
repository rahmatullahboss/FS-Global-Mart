import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Headphones,
  LogOut,
  Mail,
  MapPin,
  Package,
  Phone,
  Trash2,
  Truck,
  User,
  Wallet,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/clientStore';
import { t, type Locale } from '../lib/i18n';
import { BD_DIVISIONS_DISTRICTS, formatBdt, validateAndNormalizeBdPhone } from '../shared/bd';
import type {
  ApiEnvelope,
  OrderRecord,
  SavedAddress,
  SupportTicket,
  UserAccount,
} from '../shared/types';
import { TurnstileWidget } from './TurnstileWidget';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: Record<string, unknown>
          ) => void;
        };
      };
    };
  }
}

interface AccountPageProps {
  tab: 'profile' | 'orders' | 'addresses' | 'support';
  user: UserAccount | null;
  locale?: Locale;
  turnstileSiteKey?: string | null;
  onUserChange: (user: UserAccount | null) => void;
  onNavigate: (path: string) => void;
}

export function AccountPage({
  tab,
  user,
  locale = 'en',
  turnstileSiteKey: turnstileProp = null,
  onUserChange,
  onNavigate,
}: AccountPageProps) {
  // Password & Google GIS Auth state
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authMethod, setAuthMethod] = useState<'phone' | 'email'>('phone');
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [configTurnstileKey, setConfigTurnstileKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const activeTurnstileKey = turnstileProp || configTurnstileKey;

  // Account Data
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);

  // Profile form
  const [profileName, setProfileName] = useState(user?.name ?? '');
  const [profileEmail, setProfileEmail] = useState(user?.email ?? '');
  const [profilePhone, setProfilePhone] = useState(user?.phone ?? '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Address form
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrName, setAddrName] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrDistrict, setAddrDistrict] = useState('Dhaka');
  const [addrUpazila, setAddrUpazila] = useState('Dhanmondi');
  const [addrText, setAddrText] = useState('');
  const [addrBusy, setAddrBusy] = useState(false);
  const [addrMsg, setAddrMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Support ticket form
  const [guestName, setGuestName] = useState('');
  const [tktSubject, setTktSubject] = useState('');
  const [tktOrderNo, setTktOrderNo] = useState('');
  const [tktCategory, setTktCategory] = useState<SupportTicket['category']>('order');
  const [tktMessage, setTktMessage] = useState('');
  const [tktHoneypot, setTktHoneypot] = useState('');
  const [tktBusy, setTktBusy] = useState(false);
  const [tktMsg, setTktMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const sortedDistricts = useMemo(
    () => [...BD_DIVISIONS_DISTRICTS].sort((a, b) => a.district.localeCompare(b.district)),
    []
  );

  const fetchAccount = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch('/api/v1/account');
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
        setProfilePhone(json.data.user.phone);
        setAddrName(json.data.user.name);
        setAddrPhone(json.data.user.phone);
      }
    } catch {
      // ignore transient errors
    }
  }, [user?.id]);

  useEffect(() => {
    if (user) {
      void fetchAccount();
      return;
    }
    apiFetch('/api/v1/auth/config')
      .then((r) => r.json())
      .then((json: ApiEnvelope<{ googleClientId: string | null; turnstileSiteKey?: string | null }>) => {
        if (json.success && json.data) {
          if (json.data.googleClientId) setGoogleClientId(json.data.googleClientId);
          if (json.data.turnstileSiteKey) setConfigTurnstileKey(json.data.turnstileSiteKey);
        }
      })
      .catch(() => undefined);
  }, [user?.id]);

  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      setAuthBusy(true);
      setAuthError(null);
      try {
        const res = await apiFetch('/api/v1/auth/google', {
          method: 'POST',
          body: JSON.stringify({ credential }),
        });
        const json = (await res.json()) as ApiEnvelope<{ token: string; user: UserAccount }>;
        if (!json.success || !json.data) {
          setAuthError(json.error?.message ?? 'Google sign-in failed.');
          return;
        }
        setAuthToken(json.data.token);
        onUserChange(json.data.user);
      } catch {
        setAuthError('Network error during Google sign-in.');
      } finally {
        setAuthBusy(false);
      }
    },
    [onUserChange]
  );

  useEffect(() => {
    if (user || !googleClientId || !googleBtnRef.current) return;

    const initGis = () => {
      const gis = window.google?.accounts?.id;
      if (!gis || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = '';
      gis.initialize({
        client_id: googleClientId,
        callback: (resp) => {
          if (resp.credential) void handleGoogleCredential(resp.credential);
        },
      });
      gis.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: Math.min(360, googleBtnRef.current.offsetWidth || 340),
        text: authMode === 'register' ? 'signup_with' : 'signin_with',
        shape: 'rectangular',
      });
    };

    if (window.google?.accounts?.id) {
      initGis();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', initGis, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGis;
    document.head.appendChild(script);
  }, [user, googleClientId, authMode, handleGoogleCredential]);

  const handlePasswordAuth = async (e: FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const endpoint = authMode === 'register' ? '/api/v1/auth/register' : '/api/v1/auth/login';
      const payload =
        authMode === 'register'
          ? {
              name: nameInput.trim(),
              ...(authMethod === 'phone'
                ? { phone: phoneInput.trim() }
                : { email: emailInput.trim() }),
              password: passwordInput,
              ...(activeTurnstileKey && turnstileToken ? { turnstileToken } : {}),
            }
          : {
              identifier: authMethod === 'phone' ? phoneInput.trim() : emailInput.trim(),
              password: passwordInput,
            };

      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as ApiEnvelope<{ token: string; user: UserAccount }>;
      if (!json.success || !json.data) {
        setAuthError(json.error?.message ?? 'Authentication failed.');
        if (authMode === 'register' && activeTurnstileKey) {
          setTurnstileResetKey((k) => k + 1);
          setTurnstileToken('');
        }
        return;
      }
      setAuthToken(json.data.token);
      onUserChange(json.data.user);
      setPasswordInput('');
    } catch {
      setAuthError('Network error. Please try again.');
      if (authMode === 'register' && activeTurnstileKey) {
        setTurnstileResetKey((k) => k + 1);
        setTurnstileToken('');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // clear local state regardless
    }
    setAuthToken(null);
    onUserChange(null);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileBusy(true);
    setProfileMsg(null);
    try {
      const res = await apiFetch('/api/v1/account/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileName,
          email: profileEmail,
          phone: profilePhone,
        }),
      });
      const json = (await res.json()) as ApiEnvelope<UserAccount>;
      if (json.success && json.data) {
        onUserChange(json.data);
        setProfileMsg({ ok: true, text: t(locale, 'Profile saved.', 'প্রোফাইল সংরক্ষিত হয়েছে।') });
      } else {
        setProfileMsg({
          ok: false,
          text: json.error?.message ?? t(locale, 'Could not update profile.', 'প্রোফাইল আপডেট করা যায়নি।'),
        });
      }
    } catch {
      setProfileMsg({ ok: false, text: t(locale, 'Network error saving profile.', 'নেটওয়ার্ক ত্রুটি হয়েছে।') });
    } finally {
      setProfileBusy(false);
    }
  };

  const handleAddAddress = async (e: FormEvent) => {
    e.preventDefault();
    setAddrBusy(true);
    setAddrMsg(null);
    try {
      const res = await apiFetch('/api/v1/account/addresses', {
        method: 'POST',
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
        setAddrMsg({ ok: true, text: t(locale, 'Address saved.', 'ঠিকানা সংরক্ষিত হয়েছে।') });
      } else {
        setAddrMsg({
          ok: false,
          text: json.error?.message ?? t(locale, 'Could not save address.', 'ঠিকানা সংরক্ষণ করা যায়নি।'),
        });
      }
    } catch {
      setAddrMsg({ ok: false, text: t(locale, 'Network error saving address.', 'নেটওয়ার্ক ত্রুটি হয়েছে।') });
    } finally {
      setAddrBusy(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    try {
      const res = await apiFetch(`/api/v1/account/addresses/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = (await res.json()) as ApiEnvelope<SavedAddress[]>;
      if (json.success && json.data && user) {
        onUserChange({ ...user, addresses: json.data });
      }
    } catch {
      // ignore
    }
  };

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    setTktMsg(null);
    const submitPhone = user?.phone || phoneInput.trim();
    if (!user) {
      const phoneCheck = validateAndNormalizeBdPhone(submitPhone);
      if (!phoneCheck.valid) {
        setTktMsg({
          ok: false,
          text: t(
            locale,
            'Please enter a valid 11-digit Bangladesh mobile number (013–019).',
            'অনুগ্রহ করে সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (013–019)।'
          ),
        });
        return;
      }
    }

    setTktBusy(true);
    try {
      const res = await apiFetch('/api/v1/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          phone: submitPhone,
          customerName: user?.name || guestName.trim() || 'Guest Buyer',
          subject: tktSubject,
          orderNo: tktOrderNo,
          category: tktCategory,
          message: tktMessage,
          website: tktHoneypot,
        }),
      });
      const json = (await res.json()) as ApiEnvelope<SupportTicket>;
      if (!json.success || !json.data) {
        setTktMsg({
          ok: false,
          text: json.error?.message ?? t(locale, 'Could not submit ticket.', 'টিকেট জমা দেওয়া যায়নি।'),
        });
        return;
      }
      setTickets((prev) => [json.data!, ...prev]);
      setTktSubject('');
      setTktOrderNo('');
      setTktMessage('');
      setTktMsg({
        ok: true,
        text: t(
          locale,
          `Ticket ${json.data.ticketNo} submitted. Our support team will respond shortly.`,
          `টিকেট ${json.data.ticketNo} জমা হয়েছে। আমাদের সাপোর্ট টিম দ্রুত যোগাযোগ করবে।`
        ),
      });
    } catch {
      setTktMsg({
        ok: false,
        text: t(locale, 'Network error submitting ticket.', 'নেটওয়ার্ক ত্রুটি হয়েছে। আবার চেষ্টা করুন।'),
      });
    } finally {
      setTktBusy(false);
    }
  };

  // Sign-In / Create Account View (allows direct support submission too if tab === 'support')
  if (!user && tab !== 'support') {
    const isRegister = authMode === 'register';
    return (
      <div className="max-w-md mx-auto px-4 py-10">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 sm:p-8 space-y-5 shadow-sm">
          <div className="space-y-1 text-center">
            <h1 className="text-xl font-bold text-[#11222B]">
              {isRegister
                ? t(locale, 'Create Your Account', 'নতুন অ্যাকাউন্ট তৈরি করুন')
                : t(locale, 'Sign In to FS Global Mart', 'FS Global Mart-এ সাইন ইন করুন')}
            </h1>
            <p className="text-xs text-[#5A6D78]">
              {isRegister
                ? t(
                    locale,
                    'Register with mobile number or email to track orders and manage addresses.',
                    'অর্ডার ট্র্যাক ও ঠিকানা সংরক্ষণের জন্য মোবাইল বা ইমেইল দিয়ে রেজিস্ট্রেশন করুন।'
                  )
                : t(
                    locale,
                    'Sign in with your mobile number or email address.',
                    'আপনার মোবাইল নম্বর অথবা ইমেইল দিয়ে সাইন ইন করুন।'
                  )}
            </p>
          </div>

          <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F4F7F9] text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
              }}
              className={`py-2 rounded-lg transition-colors ${
                !isRegister
                  ? 'bg-white text-[#11222B] shadow-xs'
                  : 'text-[#5A6D78] hover:text-[#11222B]'
              }`}
            >
              {t(locale, 'Sign In', 'সাইন ইন')}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError(null);
              }}
              className={`py-2 rounded-lg transition-colors ${
                isRegister
                  ? 'bg-white text-[#11222B] shadow-xs'
                  : 'text-[#5A6D78] hover:text-[#11222B]'
              }`}
            >
              {t(locale, 'Create Account', 'অ্যাকাউন্ট খুলুন')}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setAuthMethod('phone');
                setAuthError(null);
              }}
              className={`flex items-center justify-center gap-1.5 h-10 rounded-lg border transition-colors ${
                authMethod === 'phone'
                  ? 'border-[#06718B] bg-[#E6F4F7] text-[#06718B]'
                  : 'border-[#DCE5EB] text-[#425560] hover:bg-[#F7FAFC]'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              {t(locale, 'Mobile Number', 'মোবাইল নম্বর')}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMethod('email');
                setAuthError(null);
              }}
              className={`flex items-center justify-center gap-1.5 h-10 rounded-lg border transition-colors ${
                authMethod === 'email'
                  ? 'border-[#06718B] bg-[#E6F4F7] text-[#06718B]'
                  : 'border-[#DCE5EB] text-[#425560] hover:bg-[#F7FAFC]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              {t(locale, 'Email Address', 'ইমেইল')}
            </button>
          </div>

          <form onSubmit={handlePasswordAuth} className="space-y-3.5">
            {isRegister && (
              <div className="space-y-1 text-xs">
                <label htmlFor="auth-name" className="font-semibold text-[#2B3E48]">
                  {t(locale, 'Full Name', 'পূর্ণ নাম')}
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder={t(locale, 'Your full name', 'আপনার পূর্ণ নাম')}
                  className="w-full h-11 px-3 rounded-lg border border-[#D5DFE6] text-sm"
                />
              </div>
            )}

            {authMethod === 'phone' ? (
              <div className="space-y-1 text-xs">
                <label htmlFor="auth-phone" className="font-semibold text-[#2B3E48]">
                  {t(locale, 'Bangladesh Mobile Number', 'বাংলাদেশি মোবাইল নম্বর')}
                </label>
                <input
                  id="auth-phone"
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="017xxxxxxxx"
                  className="w-full h-11 px-3 rounded-lg border border-[#D5DFE6] font-mono text-sm"
                />
              </div>
            ) : (
              <div className="space-y-1 text-xs">
                <label htmlFor="auth-email" className="font-semibold text-[#2B3E48]">
                  {t(locale, 'Email Address', 'ইমেইল ঠিকানা')}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-11 px-3 rounded-lg border border-[#D5DFE6] text-sm"
                />
              </div>
            )}

            <div className="space-y-1 text-xs">
              <label htmlFor="auth-pass" className="font-semibold text-[#2B3E48]">
                {t(locale, 'Password', 'পাসওয়ার্ড')}
              </label>
              <div className="relative">
                <input
                  id="auth-pass"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder={
                    isRegister
                      ? t(locale, 'Minimum 6 characters', 'কমপক্ষে ৬ অক্ষর')
                      : t(locale, 'Enter your password', 'আপনার পাসওয়ার্ড দিন')
                  }
                  className="w-full h-11 pl-3 pr-10 rounded-lg border border-[#D5DFE6] text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide' : 'Show'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7E89] hover:text-[#11222B]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isRegister && activeTurnstileKey && (
              <TurnstileWidget
                siteKey={activeTurnstileKey}
                resetKey={turnstileResetKey}
                onToken={(tok) => setTurnstileToken(tok)}
              />
            )}

            <button
              type="submit"
              disabled={authBusy || (isRegister && Boolean(activeTurnstileKey) && !turnstileToken)}
              className="w-full h-11 rounded-lg bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055A70] disabled:opacity-50"
            >
              {authBusy
                ? t(locale, 'Please wait...', 'অপেক্ষা করুন...')
                : isRegister
                  ? t(locale, 'Create Account', 'অ্যাকাউন্ট খুলুন')
                  : t(locale, 'Sign In', 'সাইন ইন')}
            </button>
          </form>

          {googleClientId && (
            <>
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#E4EBF0]" />
                <span className="shrink-0 px-3 text-[11px] font-medium text-[#6B7E89]">
                  {t(locale, 'or continue with', 'অথবা')}
                </span>
                <div className="flex-grow border-t border-[#E4EBF0]" />
              </div>
              <div className="flex flex-col items-center">
                <div ref={googleBtnRef} className="w-full flex justify-center min-h-[44px]" />
              </div>
            </>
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
    sortedDistricts.find((d) => d.district === addrDistrict) ?? sortedDistricts[0]!;

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6">
      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-6 items-start min-w-0">
        <aside className="bg-white rounded-2xl border border-[#E4EBF0] p-4 space-y-4 min-w-0">
          {user ? (
            <div className="border-b border-[#EEF3F6] pb-3 space-y-1">
              <div className="text-sm font-bold text-[#11222B]">{user.name}</div>
              <div className="text-xs font-mono text-[#5A6D78] truncate">
                {user.phone || user.email}
              </div>
              <div className="pt-1 flex items-center gap-1.5 text-xs text-emerald-700 font-semibold tabular-nums">
                <Wallet className="w-3.5 h-3.5" />
                {t(locale, 'Wallet', 'ওয়ালেট')}: {formatBdt(user.walletBalanceBdt)}
              </div>
            </div>
          ) : (
            <div className="border-b border-[#EEF3F6] pb-3">
              <div className="text-sm font-bold text-[#11222B]">
                {t(locale, 'Guest Support', 'গেস্ট সাপোর্ট')}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/account')}
                className="text-xs font-semibold text-[#06718B] hover:underline mt-1"
              >
                {t(locale, 'Sign in to your account', 'আপনার অ্যাকাউন্টে সাইন ইন করুন')}
              </button>
            </div>
          )}

          <nav className="space-y-1 text-xs">
            {[
              { id: 'profile', path: '/account', label: t(locale, 'Profile Overview', 'প্রোফাইল'), icon: User },
              { id: 'orders', path: '/account/orders', label: t(locale, 'My Orders', 'আমার অর্ডার'), icon: Package },
              { id: 'addresses', path: '/account/addresses', label: t(locale, 'Saved Addresses', 'সংরক্ষিত ঠিকানা'), icon: MapPin },
              { id: 'support', path: '/account/support', label: t(locale, 'Support Tickets', 'সাপোর্ট টিকেট'), icon: Headphones },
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
                {t(locale, 'Sign Out', 'সাইন আউট')}
              </button>
            )}
          </nav>
        </aside>

        <section className="space-y-5 min-w-0">
          {tab === 'profile' && user && (
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF3F6] pb-3">
                <h1 className="text-xl font-bold text-[#11222B]">
                  {t(locale, 'Profile Overview', 'প্রোফাইল')}
                </h1>
                <div className="flex gap-4 text-xs tabular-nums">
                  <span>{t(locale, 'Orders', 'অর্ডার')}: <strong>{orders.length}</strong></span>
                  <span>{t(locale, 'Tickets', 'টিকেট')}: <strong>{tickets.length}</strong></span>
                </div>
              </div>
              <form onSubmit={handleSaveProfile} className="max-w-lg space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-[#2B3E48]">
                    {t(locale, 'Full Name', 'পূর্ণ নাম')}
                  </label>
                  <input
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#2B3E48]">
                    {t(locale, 'Email Address', 'ইমেইল')}
                  </label>
                  <input
                    type="email"
                    value={profileEmail}
                    onChange={(e) => setProfileEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#2B3E48]">
                    {t(locale, 'Bangladesh Mobile Number', 'মোবাইল নম্বর')}
                  </label>
                  <input
                    type="tel"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    placeholder="017xxxxxxxx"
                    className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={profileBusy}
                  className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70] disabled:opacity-50"
                >
                  {profileBusy
                    ? t(locale, 'Saving...', 'সংরক্ষণ হচ্ছে...')
                    : t(locale, 'Save Profile', 'প্রোফাইল সেভ করুন')}
                </button>
                {profileMsg && (
                  <p
                    className={`font-medium ${
                      profileMsg.ok ? 'text-emerald-700' : 'text-[#CF2345]'
                    }`}
                  >
                    {profileMsg.text}
                  </p>
                )}
              </form>
            </div>
          )}

          {tab === 'orders' && user && (
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-4">
              <h1 className="text-xl font-bold text-[#11222B]">
                {t(locale, 'My Orders', 'আমার অর্ডার')} ({orders.length})
              </h1>
              {orders.length === 0 ? (
                <p className="text-xs text-[#5A6D78]">
                  {t(
                    locale,
                    'You have not placed any orders yet.',
                    'আপনি এখনো কোনো অর্ডার করেননি।'
                  )}
                </p>
              ) : (
                <div className="space-y-3">
                  {orders.map((ord) => (
                    <div key={ord.id} className="p-4 rounded-xl border border-[#E4EBF0] space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#06718B]">{ord.orderNo}</span>
                        <div className="flex items-center gap-2">
                          <span className="uppercase font-semibold px-2 py-0.5 rounded bg-[#F4F8FA] text-[#11222B]">
                            {ord.status.replace(/_/g, ' ')}
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigate(`/track?orderNo=${encodeURIComponent(ord.orderNo)}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded border border-[#06718B] text-[#06718B] font-semibold hover:bg-[#E6F4F7]"
                          >
                            <Truck className="w-3 h-3" />
                            {t(locale, 'Track', 'ট্র্যাক')}
                          </button>
                        </div>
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
                <h1 className="text-xl font-bold text-[#11222B]">
                  {t(locale, 'Saved Addresses', 'সংরক্ষিত ঠিকানা')}
                </h1>
                {user.addresses.length === 0 ? (
                  <p className="text-xs text-[#5A6D78]">
                    {t(
                      locale,
                      'No saved addresses yet. Add one below for faster checkout.',
                      'কোনো ঠিকানা সংরক্ষিত নেই। দ্রুত চেকআউটের জন্য নিচে একটি ঠিকানা যোগ করুন।'
                    )}
                  </p>
                ) : (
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
                )}
              </div>

              <form onSubmit={handleAddAddress} className="bg-white rounded-2xl border border-[#E4EBF0] p-5 sm:p-6 mb-4 space-y-3.5 text-xs">
                <h2 className="text-base font-bold text-[#11222B]">
                  {t(locale, 'Add New Address', 'নতুন ঠিকানা যোগ করুন')}
                </h2>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-[#425560]">
                      {t(locale, 'Label', 'লেবেল')}
                    </label>
                    <input value={addrLabel} onChange={(e) => setAddrLabel(e.target.value)} placeholder="Home / Office" className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]" />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-[#425560]">
                      {t(locale, 'Recipient Name', 'প্রাপকের নাম')}
                    </label>
                    <input required value={addrName} onChange={(e) => setAddrName(e.target.value)} placeholder="Recipient name" className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]" />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-[#425560]">
                      {t(locale, 'Mobile Number', 'মোবাইল নম্বর')}
                    </label>
                    <input required type="tel" value={addrPhone} onChange={(e) => setAddrPhone(e.target.value)} placeholder="01XXXXXXXXX" className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono" />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-[#425560]">
                      {t(locale, 'District', 'জেলা')}
                    </label>
                    <select
                      value={addrDistrict}
                      onChange={(e) => {
                        setAddrDistrict(e.target.value);
                        const d = sortedDistricts.find((x) => x.district === e.target.value);
                        if (d?.upazilas[0]) setAddrUpazila(d.upazilas[0]);
                      }}
                      className="w-full min-w-0 max-w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white"
                    >
                      {sortedDistricts.map((d) => (
                        <option key={d.district} value={d.district}>{d.district}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-[#425560]">
                      {t(locale, 'Area / Upazila', 'এলাকা / উপজেলা')}
                    </label>
                    <select value={addrUpazila} onChange={(e) => setAddrUpazila(e.target.value)} className="w-full min-w-0 max-w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white">
                      {distObj.upazilas.map((u) => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#425560]">
                    {t(locale, 'Full Street Address', 'বিস্তারিত ঠিকানা')}
                  </label>
                  <input required value={addrText} onChange={(e) => setAddrText(e.target.value)} placeholder="House, Road, Flat, Landmark" className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]" />
                </div>
                <button type="submit" disabled={addrBusy} className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70] disabled:opacity-50">
                  {addrBusy ? t(locale, 'Saving...', 'সংরক্ষণ হচ্ছে...') : t(locale, 'Save Address', 'ঠিকানা সেভ করুন')}
                </button>
                {addrMsg && (
                  <p className={`font-medium ${addrMsg.ok ? 'text-emerald-700' : 'text-[#CF2345]'}`}>
                    {addrMsg.text}
                  </p>
                )}
              </form>
            </div>
          )}

          {tab === 'support' && (
            <div className="space-y-5">
              <form onSubmit={handleCreateTicket} className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-3 text-xs">
                <h1 className="text-xl font-bold text-[#11222B]">
                  {t(locale, 'Submit Support Ticket', 'সাপোর্ট টিকেট জমা দিন')}
                </h1>
                <p className="text-[#5A6D78]">
                  {t(
                    locale,
                    'Need help with 7-day size exchange, open-box check, refund, or courier tracking? Our Dhaka support team responds directly here.',
                    '৭ দিনের সাইজ এক্সচেঞ্জ, ওপেন-বক্স চেক, রিফান্ড বা কুরিয়ার ট্র্যাকিংয়ে সাহায্য লাগলে এখানে মেসেজ দিন।'
                  )}
                </p>
                {/* Honeypot field */}
                <input
                  type="text"
                  name="website"
                  value={tktHoneypot}
                  onChange={(e) => setTktHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="hidden"
                />
                {!user && (
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      required
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder={t(locale, 'Your full name', 'আপনার নাম')}
                      className="h-10 px-3 rounded-lg border border-[#D5DFE6]"
                    />
                    <input
                      required
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder={t(locale, 'Your BD mobile (01XXXXXXXXX)', 'মোবাইল নম্বর (01XXXXXXXXX)')}
                      className="h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono"
                    />
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input required value={tktSubject} onChange={(e) => setTktSubject(e.target.value)} placeholder={t(locale, 'Subject', 'বিষয়')} className="sm:col-span-2 h-10 px-3 rounded-lg border border-[#D5DFE6] min-w-0" />
                  <select value={tktCategory} onChange={(e) => setTktCategory(e.target.value as SupportTicket['category'])} className="w-full min-w-0 max-w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white">
                    <option value="order">Order Issue</option>
                    <option value="delivery">Delivery &amp; Courier</option>
                    <option value="exchange">Size / Item Exchange</option>
                    <option value="refund">Return / Refund Claim</option>
                    <option value="general">General</option>
                  </select>
                </div>
                <input value={tktOrderNo} onChange={(e) => setTktOrderNo(e.target.value)} placeholder="Order No (optional, e.g. FSM-2026-1041)" className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono" />
                <textarea required rows={3} value={tktMessage} onChange={(e) => setTktMessage(e.target.value)} placeholder={t(locale, 'Describe your request clearly...', 'আপনার সমস্যার বিস্তারিত লিখুন...')} className="w-full p-3 rounded-lg border border-[#D5DFE6]" />
                <button type="submit" disabled={tktBusy} className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70] disabled:opacity-50">
                  {tktBusy ? t(locale, 'Submitting...', 'জমা হচ্ছে...') : t(locale, 'Submit Ticket', 'টিকেট জমা দিন')}
                </button>
                {tktMsg && (
                  <div
                    className={`p-3 rounded-lg flex items-center gap-2 font-medium ${
                      tktMsg.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                    }`}
                  >
                    {tktMsg.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                    <span>{tktMsg.text}</span>
                  </div>
                )}
              </form>

              {tickets.length > 0 && (
                <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-3">
                  <h2 className="text-base font-bold text-[#11222B]">
                    {t(locale, 'Your Ticket History', 'আপনার টিকেট হিস্ট্রি')}
                  </h2>
                  {tickets.map((tk) => (
                    <div key={tk.id} className="p-4 rounded-xl border border-[#EEF3F6] space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#06718B]">{tk.ticketNo}</span>
                        <span className="uppercase font-semibold px-2 py-0.5 rounded bg-[#F4F8FA] text-[#11222B]">
                          {tk.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="font-semibold text-[#11222B]">{tk.subject}</div>
                      <p className="text-[#425560]">{tk.message}</p>
                      {tk.adminReply && (
                        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                          <strong>Support Reply:</strong> {tk.adminReply}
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
