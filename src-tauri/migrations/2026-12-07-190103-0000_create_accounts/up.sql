-- Your SQL goes here

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  account_type TEXT NOT NULL,
  default_account INTEGER NOT NULL CHECK (default_account IN (0, 1)),
  reauthorize INTEGER NOT NULL DEFAULT 0 CHECK (reauthorize IN (0, 1)),
  
  service TEXT NOT NULL,
  service_id TEXT NOT NULL,
  scopes TEXT NOT NULL,

  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  image TEXT,
);