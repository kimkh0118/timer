CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('apps', 'web')),
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  url TEXT NOT NULL,
  UNIQUE (kind, url)
);
