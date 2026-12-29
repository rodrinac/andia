CREATE TABLE shared_trips (
  id               TEXT PRIMARY KEY,
  owner_token_hash TEXT NOT NULL UNIQUE,
  rev              INTEGER NOT NULL DEFAULT 0,
  media_bytes      INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL,
  deleted_at       TEXT
);

CREATE TABLE share_links (
  id         TEXT PRIMARY KEY,
  trip_id    TEXT NOT NULL REFERENCES shared_trips (id),
  token_hash TEXT NOT NULL UNIQUE,
  role       TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX share_links_by_trip ON share_links (trip_id);

CREATE TABLE entities (
  trip_id    TEXT NOT NULL REFERENCES shared_trips (id),
  kind       TEXT NOT NULL CHECK (kind IN ('trip', 'place', 'media')),
  id         TEXT NOT NULL,
  rev        INTEGER NOT NULL,
  data       TEXT,
  deleted    INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (trip_id, kind, id)
);
CREATE INDEX entities_by_rev ON entities (trip_id, rev);

CREATE TABLE media_objects (
  trip_id        TEXT NOT NULL REFERENCES shared_trips (id),
  media_id       TEXT NOT NULL,
  place_id       TEXT,
  r2_key         TEXT NOT NULL,
  thumb_key      TEXT NOT NULL,
  original_bytes INTEGER NOT NULL DEFAULT 0,
  thumb_bytes    INTEGER NOT NULL DEFAULT 0,
  bytes          INTEGER NOT NULL DEFAULT 0,
  mime           TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  PRIMARY KEY (trip_id, media_id)
);
CREATE INDEX media_objects_by_place ON media_objects (trip_id, place_id);
