import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Inbox,
  KeyRound,
  MailOpen,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { AdSlot } from './AdSlot';
import type {
  EmailDetail,
  EmailSummary,
  InboxSession,
  Language,
  MailProviderId,
  ProviderMeta,
} from '../types/mail';

interface InboxViewProps {
  lang: Language;
  providers: ProviderMeta[];
  activeProvider: MailProviderId;
  session: InboxSession | null;
  creatingInbox: boolean;
  inboxError: string | null;
  domains: string[];
  workerUrl: string;
  onSelectProvider: (provider: MailProviderId) => void;
  onChangeWorkerUrl: (url: string) => void;
  onCreateInbox: (prefix?: string, domain?: string) => Promise<void>;
  onSelectCloudflareAddress: (address: string) => void;
}

function formatRelativeTime(isoOrUnix: string | number, lang: Language): string {
  const ms = typeof isoOrUnix === 'number' ? isoOrUnix * 1000 : Date.parse(isoOrUnix);
  if (Number.isNaN(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return lang === 'bn' ? `${diffSec} সেকেন্ড আগে` : `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'bn' ? `${diffMin} মিনিট আগে` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'bn' ? `${diffHr} ঘণ্টা আগে` : `${diffHr}h ago`;
  return new Date(ms).toLocaleDateString();
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function extractOtpCode(subject: string, textBody: string): string | null {
  const combined = `${subject}\n${textBody}`;
  const keywordMatch = combined.match(
    /(?:code|otp|pin|verify|verification|token|confirm(?:ation)?)\s*(?:is|:|-)?\s*\b([A-Z0-9]{4,8})\b/i
  );
  if (keywordMatch?.[1] && /\d/.test(keywordMatch[1])) {
    return keywordMatch[1];
  }
  const standaloneDigits = textBody.match(/\b(\d{4,8})\b/);
  if (standaloneDigits?.[1]) {
    return standaloneDigits[1];
  }
  return null;
}

function buildSandboxedSrcDoc(html: string): string {
  const cleaned = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none';" />
    <base target="_blank" />
    <style>
      body {
        margin: 0;
        padding: 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 14px;
        line-height: 1.6;
        color: #0f172a;
        background: #ffffff;
        word-break: break-word;
      }
      img { max-width: 100%; height: auto; }
      a { color: #2563eb; }
      pre, code { white-space: pre-wrap; font-family: ui-monospace, monospace; }
    </style>
  </head>
  <body>${cleaned}</body>
</html>`;
}

export function InboxView({
  lang,
  providers,
  activeProvider,
  session,
  creatingInbox,
  inboxError,
  domains,
  workerUrl,
  onSelectProvider,
  onChangeWorkerUrl,
  onCreateInbox,
  onSelectCloudflareAddress,
}: InboxViewProps) {
  const [messages, setMessages] = useState<EmailSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<EmailDetail | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);

  const [copiedAddress, setCopiedAddress] = useState(false);
  const [copiedOtp, setCopiedOtp] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [bodyTab, setBodyTab] = useState<'html' | 'text'>('html');
  const [showAliasEditor, setShowAliasEditor] = useState(false);
  const [customPrefix, setCustomPrefix] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [countdown, setCountdown] = useState(5);
  const [workerUrlDraft, setWorkerUrlDraft] = useState(workerUrl);
  const [workerUrlError, setWorkerUrlError] = useState<string | null>(null);

  const fetchingRef = useRef(false);

  useEffect(() => {
    setWorkerUrlDraft(workerUrl);
  }, [workerUrl]);

  useEffect(() => {
    if (domains.length > 0 && !domains.includes(customDomain)) {
      setCustomDomain(domains[0]);
    }
  }, [domains, customDomain]);

  const normalizedWorkerBase = useMemo(() => {
    try {
      const parsed = new URL(workerUrl.trim());
      if (parsed.protocol !== 'https:') return null;
      return parsed.origin;
    } catch {
      return null;
    }
  }, [workerUrl]);

  const currentProviderMeta = useMemo(
    () => providers.find((p) => p.id === activeProvider) ?? providers[0],
    [providers, activeProvider]
  );

  const loadMessages = async (quiet = false) => {
    if (!session) return;
    if (activeProvider !== 'cloudflare' && !session.token) return;
    if (activeProvider === 'cloudflare' && !normalizedWorkerBase) return;
    if (fetchingRef.current) return;

    fetchingRef.current = true;
    if (!quiet) setLoadingMessages(true);
    setMessagesError(null);

    try {
      if (activeProvider !== 'cloudflare') {
        const res = await fetch(
          `/api/tempmail/messages?provider=${encodeURIComponent(activeProvider)}`,
          {
            headers: { Authorization: `Bearer ${session.token}` },
          }
        );
        const data = (await res.json()) as { messages?: EmailSummary[]; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to fetch messages');
        }
        setMessages(data.messages ?? []);
      } else {
        const res = await fetch(
          `${normalizedWorkerBase}/api/messages?address=${encodeURIComponent(session.address)}`
        );
        const data = (await res.json()) as {
          messages?: Array<{
            id: string;
            sender: string;
            sender_name?: string;
            subject?: string;
            intro?: string;
            received_at: number;
          }>;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Worker request failed');
        }
        const mapped: EmailSummary[] = (data.messages ?? []).map((m) => ({
          id: m.id,
          fromAddress: m.sender,
          fromName: m.sender_name || m.sender,
          subject: m.subject || '(No Subject)',
          intro: m.intro || '',
          seen: false,
          createdAt: new Date(m.received_at * 1000).toISOString(),
        }));
        setMessages(mapped);
      }
    } catch (err) {
      setMessagesError(err instanceof Error ? err.message : 'Unable to refresh inbox');
    } finally {
      fetchingRef.current = false;
      if (!quiet) setLoadingMessages(false);
    }
  };

  useEffect(() => {
    setMessages([]);
    setSelectedId(null);
    setSelectedDetail(null);
    setCountdown(5);
    setMessagesError(null);
    if (session) {
      void loadMessages(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.address, session?.token, activeProvider, normalizedWorkerBase]);

  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void loadMessages(true);
          return 5;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.address, session?.token, activeProvider, normalizedWorkerBase]);

  const handleSelectMessage = async (id: string) => {
    if (!session) return;
    setSelectedId(id);
    setLoadingDetail(true);

    try {
      if (activeProvider !== 'cloudflare') {
        const res = await fetch(
          `/api/tempmail/messages/${encodeURIComponent(id)}?provider=${encodeURIComponent(activeProvider)}`,
          {
            headers: { Authorization: `Bearer ${session.token}` },
          }
        );
        const data = (await res.json()) as EmailDetail & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Could not load message');
        setSelectedDetail(data);
        setBodyTab(data.htmlBody ? 'html' : 'text');
        setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, seen: true } : m)));
      } else if (normalizedWorkerBase) {
        const res = await fetch(`${normalizedWorkerBase}/api/messages/${encodeURIComponent(id)}`);
        const row = (await res.json()) as {
          id: string;
          recipient: string;
          sender: string;
          sender_name?: string;
          subject?: string;
          text_body?: string;
          html_body?: string;
          received_at: number;
          error?: string;
        };
        if (!res.ok) throw new Error(row.error || 'Could not load message');
        const detail: EmailDetail = {
          id: row.id,
          fromAddress: row.sender,
          fromName: row.sender_name || row.sender,
          toAddresses: [row.recipient],
          subject: row.subject || '(No Subject)',
          textBody: row.text_body || '',
          htmlBody: row.html_body || '',
          createdAt: new Date(row.received_at * 1000).toISOString(),
          seen: true,
          size: (row.text_body?.length ?? 0) + (row.html_body?.length ?? 0),
        };
        setSelectedDetail(detail);
        setBodyTab(detail.htmlBody ? 'html' : 'text');
      }
    } catch (err) {
      setMessagesError(err instanceof Error ? err.message : 'Failed to open message');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleDeleteMessage = async (id: string) => {
    if (!session) return;
    try {
      if (activeProvider !== 'cloudflare') {
        await fetch(
          `/api/tempmail/messages/${encodeURIComponent(id)}?provider=${encodeURIComponent(activeProvider)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${session.token}` },
          }
        );
      } else if (normalizedWorkerBase) {
        await fetch(`${normalizedWorkerBase}/api/messages/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
      }
      setMessages((prev) => prev.filter((m) => m.id !== id));
      if (selectedId === id) {
        setSelectedId(null);
        setSelectedDetail(null);
      }
    } catch {
      setMessagesError(lang === 'bn' ? 'ইমেইল ডিলিট করা যায়নি' : 'Failed to delete message');
    }
  };

  const handleCopyAddress = async () => {
    if (!session?.address) return;
    try {
      await navigator.clipboard.writeText(session.address);
      setCopiedAddress(true);
      setTimeout(() => setCopiedAddress(false), 1800);
    } catch {
      // ignore
    }
  };

  const detectedOtp = useMemo(() => {
    if (!selectedDetail) return null;
    return extractOtpCode(selectedDetail.subject, selectedDetail.textBody);
  }, [selectedDetail]);

  const handleCopyOtp = async () => {
    if (!detectedOtp) return;
    try {
      await navigator.clipboard.writeText(detectedOtp);
      setCopiedOtp(true);
      setTimeout(() => setCopiedOtp(false), 1800);
    } catch {
      // ignore
    }
  };

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.subject.toLowerCase().includes(q) ||
        m.fromName.toLowerCase().includes(q) ||
        m.fromAddress.toLowerCase().includes(q) ||
        m.intro.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  const handleApplyAlias = async (e: React.FormEvent) => {
    e.preventDefault();
    const prefix = customPrefix.trim().toLowerCase();
    if (!prefix) return;

    if (activeProvider !== 'cloudflare') {
      await onCreateInbox(prefix, customDomain || undefined);
      setShowAliasEditor(false);
      setCustomPrefix('');
    } else {
      const domainPart = customDomain || session?.address.split('@')[1] || 'yourdomain.com';
      onSelectCloudflareAddress(`${prefix}@${domainPart}`);
      setShowAliasEditor(false);
      setCustomPrefix('');
    }
  };

  const handleSaveWorkerUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = workerUrlDraft.trim();
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') {
        setWorkerUrlError(
          lang === 'bn'
            ? 'সিকিউরিটির জন্য HTTPS Worker URL দিন'
            : 'Please enter a valid https:// Workers URL'
        );
        return;
      }
      setWorkerUrlError(null);
      onChangeWorkerUrl(parsed.origin);
    } catch {
      setWorkerUrlError(
        lang === 'bn'
          ? 'সঠিক URL ফরম্যাট দিন'
          : 'Enter a valid URL (e.g. https://relaymail-worker.name.workers.dev)'
      );
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Free API Provider Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-xs font-semibold text-slate-700">
            {lang === 'bn' ? 'API প্রোভাইডার' : 'Mail API Provider'}
          </h2>
          <span className="text-xs text-slate-500">
            {lang === 'bn'
              ? `সক্রিয়: ${currentProviderMeta.name}`
              : `Active: ${currentProviderMeta.name}`}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {providers.map((item) => {
            const isSelected = activeProvider === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectProvider(item.id)}
                className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50/50'
                    : item.available
                      ? 'border-slate-200 bg-white hover:bg-slate-50'
                      : 'border-slate-200 bg-slate-50/70 opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 truncate">
                    {item.name}
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {lang === 'bn' ? item.purposeBn : item.purposeEn}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Temporary Address Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1.5">
              <span className="font-medium text-slate-700">
                {lang === 'bn' ? 'আপনার অস্থায়ী ইমেইল ঠিকানা' : 'Your Disposable Address'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{currentProviderMeta.name}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {lang === 'bn'
                  ? `অটো-রিফ্রেশ ${countdown} সেকেন্ডে`
                  : `Auto-refresh in ${countdown}s`}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="font-mono text-sm sm:text-base font-medium text-slate-900 truncate select-all">
                  {creatingInbox
                    ? lang === 'bn'
                      ? 'নতুন ঠিকানা তৈরি হচ্ছে...'
                      : 'Generating inbox...'
                    : session?.address ||
                      (lang === 'bn' ? 'কোনো ঠিকানা সক্রিয় নেই' : 'No active address')}
                </span>
                <button
                  type="button"
                  onClick={handleCopyAddress}
                  disabled={!session?.address || creatingInbox}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  {copiedAddress ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedAddress
                      ? lang === 'bn'
                        ? 'কপি হয়েছে'
                        : 'Copied'
                      : lang === 'bn'
                        ? 'কপি'
                        : 'Copy'}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadMessages(false)}
                  disabled={!session || loadingMessages}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingMessages ? 'animate-spin' : ''}`} />
                  <span>{lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAliasEditor((v) => !v)}
                  disabled={!currentProviderMeta.available}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'কাস্টম নাম' : 'Custom Alias'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Custom Alias Form */}
        {showAliasEditor && (
          <form
            onSubmit={handleApplyAlias}
            className="mt-4 pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
          >
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {lang === 'bn'
                  ? 'পছন্দের নাম (যেমন: devtest2026)'
                  : 'Custom prefix (e.g. devtest2026)'}
              </label>
              <input
                type="text"
                value={customPrefix}
                onChange={(e) => setCustomPrefix(e.target.value)}
                placeholder="yourname"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div className="sm:w-60">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {lang === 'bn' ? 'ডোমেইন' : 'Domain'}
              </label>
              <select
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {(domains.length > 0
                  ? domains
                  : [session?.address.split('@')[1] || 'yourdomain.com']
                ).map((d) => (
                  <option key={d} value={d}>
                    @{d}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={!customPrefix.trim() || creatingInbox}
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'ঠিকানা সেট করুন' : 'Create Alias'}
            </button>
          </form>
        )}

        {/* Cloudflare Worker URL Configuration */}
        {activeProvider === 'cloudflare' && (
          <form
            onSubmit={handleSaveWorkerUrl}
            className="mt-4 pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
          >
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {lang === 'bn'
                  ? 'আপনার ডিপ্লয় করা Cloudflare Worker URL দিন'
                  : 'Your Deployed Cloudflare Worker Endpoint'}
              </label>
              <div className="relative">
                <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={workerUrlDraft}
                  onChange={(e) => setWorkerUrlDraft(e.target.value)}
                  placeholder="https://relaymail-worker.yourname.workers.dev"
                  className="w-full pl-9 pr-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              {workerUrlError && <p className="text-xs text-red-600 mt-1">{workerUrlError}</p>}
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'কানেক্ট করুন' : 'Connect Worker'}
            </button>
          </form>
        )}

        {(inboxError || messagesError) && (
          <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between gap-3">
            <span>{inboxError || messagesError}</span>
            {currentProviderMeta.available && activeProvider !== 'cloudflare' && (
              <button
                type="button"
                onClick={() => void onCreateInbox()}
                className="font-medium underline hover:no-underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Top Leaderboard Ad Slot */}
      <AdSlot placement="topLeaderboard" lang={lang} />

      {/* Two-Pane Mailbox + Optional Sidebar Ad */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left Column: Message List + Optional 300x250 Ad Slot */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <section className="flex-1 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[540px]">
          <div className="p-3.5 border-b border-slate-200 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'bn' ? 'ইমেইল খুঁজুন...' : 'Search sender or subject...'}
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600"
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500 px-0.5">
              <span className="tabular-nums">
                {lang === 'bn'
                  ? `মোট ${filteredMessages.length}টি ইমেইল`
                  : `${filteredMessages.length} ${filteredMessages.length === 1 ? 'message' : 'messages'}`}
              </span>
              <span>{lang === 'bn' ? 'স্বয়ংক্রিয়ভাবে আপডেট হয়' : 'Live polling'}</span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loadingMessages && messages.length === 0 ? (
              <div className="p-4 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="animate-pulse space-y-2 py-2">
                    <div className="h-3.5 bg-slate-200 rounded w-1/2" />
                    <div className="h-3 bg-slate-100 rounded w-4/5" />
                  </div>
                ))}
              </div>
            ) : filteredMessages.length === 0 ? (
              <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center p-6">
                <Inbox className="w-9 h-9 text-slate-300 mb-3" />
                <p className="text-sm font-medium text-slate-800 mb-1">
                  {lang === 'bn' ? 'ইনবক্স এখনো খালি' : 'Waiting for incoming email'}
                </p>
                <p className="text-xs text-slate-500 max-w-[240px] leading-relaxed">
                  {lang === 'bn'
                    ? 'উপরের ঠিকানাটি কপি করে যেকোনো ওয়েবসাইটে সাইন-আপ করুন অথবা টেস্ট ইমেইল পাঠান—এখানে সাথে সাথে চলে আসবে।'
                    : 'Copy the address above and use it on any sign-up form or send a test email from Gmail. Messages appear automatically.'}
                </p>
              </div>
            ) : (
              filteredMessages.map((msg) => {
                const active = selectedId === msg.id;
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => void handleSelectMessage(msg.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                      active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                      <span className="font-medium text-slate-700 truncate">{msg.fromName}</span>
                      <span className="tabular-nums shrink-0">
                        {formatRelativeTime(msg.createdAt, lang)}
                      </span>
                    </div>
                    <p
                      className={`text-sm truncate ${
                        msg.seen ? 'font-normal text-slate-700' : 'font-semibold text-slate-900'
                      }`}
                    >
                      {msg.subject}
                    </p>
                    {msg.intro && (
                      <p className="text-xs text-slate-500 truncate mt-0.5">{msg.intro}</p>
                    )}
                  </button>
                );
              })
            )}
          </div>
          </section>

          <AdSlot placement="sidebarRectangle" lang={lang} />
        </div>

        {/* Right Column: Email Reader */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[540px]">
          {!selectedId ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
              <MailOpen className="w-10 h-10 text-slate-300 mb-3" />
              <h3 className="text-base font-semibold text-slate-800 mb-1">
                {lang === 'bn' ? 'পড়ার জন্য একটি ইমেইল সিলেক্ট করুন' : 'Select an email to inspect'}
              </h3>
              <p className="text-sm text-slate-500 max-w-md">
                {lang === 'bn'
                  ? 'বাম পাশের তালিকা থেকে যেকোনো মেসেজে ক্লিক করলে তার সম্পূর্ণ HTML/Text কনটেন্ট ও OTP কোড এখানে দেখাবে।'
                  : 'Incoming HTML emails are rendered in a strict script-free sandbox, and verification codes are detected automatically.'}
              </p>
            </div>
          ) : loadingDetail ? (
            <div className="p-6 space-y-4 animate-pulse">
              <div className="h-6 bg-slate-200 rounded w-2/3" />
              <div className="h-4 bg-slate-100 rounded w-1/3" />
              <div className="h-64 bg-slate-100 rounded-lg mt-6" />
            </div>
          ) : selectedDetail ? (
            <div className="flex-1 flex flex-col">
              {/* Message Header */}
              <div className="p-5 border-b border-slate-200 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <h2 className="text-lg font-semibold text-slate-900 leading-snug">
                    {selectedDetail.subject}
                  </h2>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setBodyTab('html')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                          bodyTab === 'html'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        HTML
                      </button>
                      <button
                        type="button"
                        onClick={() => setBodyTab('text')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                          bodyTab === 'text'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {lang === 'bn' ? 'টেক্সট' : 'Plain Text'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMessage(selectedDetail.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'ডিলিট' : 'Delete'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span className="font-medium text-slate-800">{selectedDetail.fromName}</span>
                  <span className="font-mono text-slate-500">&lt;{selectedDetail.fromAddress}&gt;</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {new Date(selectedDetail.createdAt).toLocaleString()}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatBytes(selectedDetail.size)}</span>
                </div>

                {/* Detected Verification Code Action */}
                {detectedOtp && (
                  <div className="pt-2 flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs text-slate-700">
                      <KeyRound className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>
                        {lang === 'bn' ? 'শনাক্তকৃত কোড / OTP:' : 'Detected verification code:'}
                      </span>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {detectedOtp}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyOtp}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedOtp ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedOtp
                          ? lang === 'bn'
                            ? 'কপি হয়েছে'
                            : 'Copied'
                          : lang === 'bn'
                            ? 'কোড কপি'
                            : 'Copy Code'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Message Body */}
              <div className="flex-1 p-5 overflow-auto">
                {bodyTab === 'html' && selectedDetail.htmlBody ? (
                  <iframe
                    title="Email message content"
                    sandbox=""
                    referrerPolicy="no-referrer"
                    srcDoc={buildSandboxedSrcDoc(selectedDetail.htmlBody)}
                    className="w-full min-h-[380px] border border-slate-200 rounded-lg bg-white"
                  />
                ) : (
                  <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 leading-relaxed">
                    {selectedDetail.textBody ||
                      (lang === 'bn' ? '(কোনো টেক্সট বডি নেই)' : '(No plain text content)')}
                  </pre>
                )}
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
