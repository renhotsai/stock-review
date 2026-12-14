'use client';

import { useTranslation } from '@/contexts/LanguageContext';
import { useState } from 'react';
import LanguageToggle from './LanguageToggle';
import { navBillingAction } from '@/lib/subscription-status';

interface NavActionsProps {
  userDisplay: string | null;
  isLoggedIn: boolean;
  subscriptionStatus?: string;
  logoutAction: () => Promise<void>;
}

export default function NavActions({ userDisplay, isLoggedIn, subscriptionStatus, logoutAction }: NavActionsProps) {
  const { t } = useTranslation();
  const action = navBillingAction(subscriptionStatus);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function openPortal() {
    setBusy(true);
    setFailed(false);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch('/api/stripe/create-portal', { method: 'POST', signal: ctrl.signal });
      const data = await res.json() as { url?: string };
      if (res.ok && data.url) { window.location.href = data.url; return; }
      setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      clearTimeout(timer);
      setBusy(false); // also re-enables the button if the user returns via Back (bfcache)
    }
  }

  return (
    <div className="flex items-center gap-3">
      <LanguageToggle />
      {isLoggedIn ? (
        <>
          {action === 'upgrade' ? (
            <a
              href="/pricing"
              className="bg-amber-500 text-white px-3 md:px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-600 transition-colors"
            >
              {t('nav.upgrade')}
            </a>
          ) : (
            <button
              onClick={openPortal}
              disabled={busy}
              className={`${action === 'updatePayment' ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-500 hover:bg-amber-600'} text-white px-3 md:px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-60`}
            >
              {t(action === 'updatePayment' ? 'nav.updatePayment' : 'nav.manageSubscription')}
            </button>
          )}
          {failed && (
            <span className="text-xs text-red-600">{t('nav.portalError')}</span>
          )}
          <a
            href="/pricing#donate"
            className="text-sm text-pink-600 border border-pink-300 px-3 py-2 rounded-lg hover:bg-pink-50 transition-colors"
          >
            {t('nav.donate')}
          </a>
          <a
            href="/stocks/new"
            className="bg-blue-600 text-white px-3 md:px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
          >
            {t('nav.addStock')}
          </a>
          {userDisplay && (
            <span className="text-sm text-gray-600 hidden md:inline">{userDisplay}</span>
          )}
          <form action={logoutAction}>
            <button
              type="submit"
              className="text-sm text-gray-500 hover:text-gray-700 border border-gray-300 px-3 py-2 rounded-lg hover:bg-gray-50 transition-colors"
            >
              {t('nav.logout')}
            </button>
          </form>
        </>
      ) : (
        <a
          href="/auth/signin"
          className="bg-blue-600 text-white px-3 md:px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          {t('nav.login')}
        </a>
      )}
    </div>
  );
}
