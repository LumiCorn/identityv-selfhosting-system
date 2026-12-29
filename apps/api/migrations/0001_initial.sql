CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  daily_limit INTEGER NOT NULL DEFAULT 5,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS delivery_records (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  delivery_date TEXT NOT NULL,
  delivery_time TEXT NOT NULL,
  nickname TEXT NOT NULL,
  player_uid TEXT NOT NULL,
  item TEXT NOT NULL,
  echoes REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent')),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_records_account_date
  ON delivery_records(account_id, delivery_date);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  player_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('black', 'white')),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contacts_uid ON contacts(player_uid);

INSERT OR IGNORE INTO accounts (id, name, daily_limit, created_at)
VALUES ('main', '主号', 5, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
