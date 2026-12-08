-- Setup relay (setup-relay/src/index.js): the newest sealed report of each server being set up, and counters for the
-- limits. Nothing readable: `sealed` opens only with the claim token's key, which the relay never sees.
CREATE TABLE setups (
  id TEXT PRIMARY KEY,            -- the claim token's id (16 random bytes, base64url)
  write_hash TEXT NOT NULL,       -- SHA-256 of the write secret (derived from the token's key), set by the first PUT
  seq INTEGER NOT NULL,           -- grows with every PUT
  sealed TEXT NOT NULL,           -- the newest report only
  created INTEGER NOT NULL,       -- ms; the row is deleted 48 hours after this
  at INTEGER NOT NULL             -- ms of the newest PUT
);
CREATE TABLE counts (
  k TEXT PRIMARY KEY,             -- "<kind>:<hashed ip>:<seconds>:<bucket>"
  n INTEGER NOT NULL,
  until INTEGER NOT NULL          -- delete after this time (s)
);
