-- Push relay (push-relay/src/index.js): one row per registered phone, and counters for the limits. No message content.
CREATE TABLE devices (
  handle TEXT PRIMARY KEY,        -- random id the Taskdesk server sends with
  token TEXT NOT NULL UNIQUE,     -- the APNs device token (needed to deliver)
  env TEXT NOT NULL,              -- production | development
  secret_hash TEXT NOT NULL,      -- SHA-256 of the secret only the server knows
  created INTEGER NOT NULL,
  last INTEGER NOT NULL           -- last send (rows unused for 90 days are deleted)
);
CREATE TABLE counts (
  k TEXT PRIMARY KEY,             -- "<handle or ip>:<h|d>:<bucket>"
  n INTEGER NOT NULL,
  until INTEGER NOT NULL          -- delete after this time
);
