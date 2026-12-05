CREATE TABLE IF NOT EXISTS emails (
  id TEXT PRIMARY KEY,
  recipient TEXT NOT NULL,
  sender TEXT NOT NULL,
  sender_name TEXT DEFAULT '',
  subject TEXT DEFAULT '(No Subject)',
  text_body TEXT DEFAULT '',
  html_body TEXT DEFAULT '',
  received_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_emails_recipient ON emails(recipient, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_emails_expires ON emails(expires_at);
