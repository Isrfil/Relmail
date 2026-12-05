import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AdSlot } from './components/AdSlot';
import { InboxView } from './components/InboxView';
import { InfoSections } from './components/InfoSections';
import { BASE_PROVIDERS } from './data/providers';
import type {
  InboxSession,
  Language,
  MailProviderId,
  ProviderMeta,
} from './types/mail';

export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [provider, setProvider] = useState<MailProviderId>('mailtm');
  const [providers, setProviders] = useState<ProviderMeta[]>(BASE_PROVIDERS);
  const [workerUrl, setWorkerUrl] = useState<string>('');

  const [session, setSession] = useState<InboxSession | null>(null);
  const [domains, setDomains] = useState<string[]>([]);
  const [creatingInbox, setCreatingInbox] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/tempmail/providers')
      .then((r) => r.json())
      .then((data: { providers?: Record<string, { available?: boolean }> }) => {
        if (!data.providers) return;
        setProviders(
          BASE_PROVIDERS.map((p) => ({
            ...p,
            available: data.providers?.[p.id]?.available ?? p.available,
          }))
        );
      })
      .catch(() => {
        // fallback to default catalog
      });
  }, []);

  const createHostedInbox = useCallback(
    async (targetProvider: MailProviderId, prefix?: string, domain?: string) => {
      if (targetProvider === 'cloudflare') return;
      setCreatingInbox(true);
      setInboxError(null);
      try {
        const res = await fetch('/api/tempmail/inbox', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: targetProvider, prefix, domain }),
        });
        const data = (await res.json()) as {
          id?: string;
          provider?: MailProviderId;
          address?: string;
          token?: string;
          createdAt?: string;
          domains?: string[];
          error?: string;
        };
        if (!res.ok || !data.address || !data.token) {
          throw new Error(data.error || 'Could not generate temporary email address.');
        }
        setSession({
          id: data.id || data.address,
          provider: data.provider || targetProvider,
          address: data.address,
          token: data.token,
          createdAt: data.createdAt || new Date().toISOString(),
          domains: data.domains ?? [],
        });
        setDomains(data.domains ?? []);
      } catch (err) {
        setInboxError(
          err instanceof Error ? err.message : 'Unable to reach disposable mail server.'
        );
      } finally {
        setCreatingInbox(false);
      }
    },
    []
  );

  const createCloudflareAddress = useCallback(
    async (baseUrl: string, prefix?: string) => {
      if (!baseUrl) return;
      setCreatingInbox(true);
      setInboxError(null);
      try {
        const res = await fetch(`${baseUrl}/api/domains`);
        const data = (await res.json()) as { domains?: string[]; error?: string };
        if (!res.ok || !data.domains || data.domains.length === 0) {
          throw new Error(data.error || 'No domains returned by custom server.');
        }
        setDomains(data.domains);
        const randomId = Math.random().toString(36).slice(2, 8);
        const localPart = prefix || `temp.${randomId}`;
        setSession({
          id: localPart,
          provider: 'cloudflare',
          address: `${localPart}@${data.domains[0]}`,
          token: '',
          createdAt: new Date().toISOString(),
          domains: data.domains,
        });
      } catch (err) {
        setInboxError(
          err instanceof Error ? err.message : 'Failed to connect to custom domain endpoint.'
        );
      } finally {
        setCreatingInbox(false);
      }
    },
    []
  );

  useEffect(() => {
    void createHostedInbox('mailtm');
  }, [createHostedInbox]);

  const handleSelectProvider = (nextProvider: MailProviderId) => {
    const meta = providers.find((p) => p.id === nextProvider);
    if (meta && !meta.available) {
      setProvider(nextProvider);
      setSession(null);
      setDomains([]);
      setInboxError(
        lang === 'bn'
          ? 'TempMail.lol ব্যবহার করতে সার্ভারে TEMPMAIL_LOL_API_KEY সেট করুন।'
          : 'TEMPMAIL_LOL_API_KEY is not configured on the server.'
      );
      return;
    }

    setProvider(nextProvider);
    setInboxError(null);
    if (nextProvider === 'cloudflare') {
      if (workerUrl) {
        void createCloudflareAddress(workerUrl);
      } else {
        setDomains(['yourdomain.com']);
        setSession({
          id: 'preview',
          provider: 'cloudflare',
          address: 'demo@yourdomain.com',
          token: '',
          createdAt: new Date().toISOString(),
          domains: ['yourdomain.com'],
        });
      }
    } else {
      void createHostedInbox(nextProvider);
    }
  };

  const handleWorkerUrlChange = (url: string) => {
    setWorkerUrl(url);
    void createCloudflareAddress(url);
  };

  const handleNewAddress = () => {
    if (provider === 'cloudflare') {
      if (workerUrl) {
        void createCloudflareAddress(workerUrl);
      }
    } else {
      void createHostedInbox(provider);
    }
  };

  return (
    <div id="top" className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            RelayMail
          </a>

          <nav className="hidden md:flex items-center gap-7">
            <a
              href="#inbox"
              className="text-sm font-medium text-slate-900 hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'ইনবক্স' : 'Inbox'}
            </a>
            <a
              href="#features"
              className="text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'সুবিধা' : 'Features'}
            </a>
            <a
              href="#faq"
              className="text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'প্রশ্নোত্তর' : 'FAQ'}
            </a>
            <a
              href="#privacy"
              className="text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'প্রাইভেসি' : 'Privacy'}
            </a>
          </nav>

          <button
            type="button"
            onClick={handleNewAddress}
            disabled={creatingInbox}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${creatingInbox ? 'animate-spin' : ''}`} />
            <span>{lang === 'bn' ? 'নতুন ঠিকানা' : 'New Address'}</span>
          </button>
        </div>
      </header>

      {/* Workspace Sub-toolbar */}
      <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 pt-5 flex items-center justify-between gap-4">
        <span className="text-xs font-medium text-slate-500">
          {lang === 'bn' ? 'ডিসপোজেবল ইনবক্স' : 'Disposable Inbox'}
        </span>

        {/* Language Toggle */}
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => setLang('bn')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              lang === 'bn' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            বাংলা
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <main id="inbox" className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-5 space-y-6">
        <InboxView
          lang={lang}
          providers={providers}
          activeProvider={provider}
          session={session}
          creatingInbox={creatingInbox}
          inboxError={inboxError}
          domains={domains}
          workerUrl={workerUrl}
          onSelectProvider={handleSelectProvider}
          onChangeWorkerUrl={handleWorkerUrlChange}
          onCreateInbox={(prefix, domain) => createHostedInbox(provider, prefix, domain)}
          onSelectCloudflareAddress={(addr) =>
            setSession((prev) =>
              prev
                ? { ...prev, address: addr }
                : {
                    id: addr,
                    provider: 'cloudflare',
                    address: addr,
                    token: '',
                    createdAt: new Date().toISOString(),
                    domains,
                  }
            )
          }
        />

        {/* Bottom Leaderboard Ad Slot */}
        <AdSlot placement="bottomLeaderboard" lang={lang} />

        {/* Consumer Features, FAQ & Privacy */}
        <InfoSections lang={lang} />
      </main>

      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>RelayMail · Free Disposable Temporary Email</span>
          <div className="flex items-center gap-5">
            <a href="#features" className="hover:text-slate-900">
              {lang === 'bn' ? 'সুবিধা' : 'Features'}
            </a>
            <a href="#faq" className="hover:text-slate-900">
              {lang === 'bn' ? 'প্রশ্নোত্তর' : 'FAQ'}
            </a>
            <a href="#privacy" className="hover:text-slate-900">
              {lang === 'bn' ? 'প্রাইভেসি' : 'Privacy'}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
