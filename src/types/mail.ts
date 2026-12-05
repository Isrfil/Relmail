export type Language = 'bn' | 'en';

export type MailProviderId =
  | 'mailtm'
  | 'guerrillamail'
  | 'maildrop'
  | 'tempmail_lol'
  | 'cloudflare';

export interface ProviderMeta {
  id: MailProviderId;
  name: string;
  accessLabelEn: string;
  accessLabelBn: string;
  purposeEn: string;
  purposeBn: string;
  supportsCustomAlias: boolean;
  available: boolean;
}

export interface InboxSession {
  id: string;
  provider: MailProviderId;
  address: string;
  token: string;
  createdAt: string;
  domains: string[];
}

export interface EmailSummary {
  id: string;
  fromAddress: string;
  fromName: string;
  subject: string;
  intro: string;
  seen: boolean;
  hasAttachments?: boolean;
  size?: number;
  createdAt: string;
}

export interface EmailDetail {
  id: string;
  messageIdHeader?: string;
  fromAddress: string;
  fromName: string;
  toAddresses: string[];
  subject: string;
  textBody: string;
  htmlBody: string;
  createdAt: string;
  seen: boolean;
  size: number;
}
