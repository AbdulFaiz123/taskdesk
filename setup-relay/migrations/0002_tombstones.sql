-- Setups that ended (DELETE after the first device joined, or 48 hours over): their id may never be used again, so
-- nobody who read the token later can open a new report under it. Kept 30 days, then the id is long out of use.
CREATE TABLE gone (
  id TEXT PRIMARY KEY,            -- the claim token's id
  until INTEGER NOT NULL          -- ms; deleted after this
);
