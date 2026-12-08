-- Pedigree program: core tables.
-- Netlify applies this automatically on deploy (migrations run in file-name order).

CREATE TABLE titles (
  id            SERIAL PRIMARY KEY,
  abbreviation  TEXT    NOT NULL CHECK (btrim(abbreviation) <> ''),
  name          TEXT    NOT NULL CHECK (btrim(name) <> ''),
  category      TEXT    NOT NULL DEFAULT 'Other',
  placement     TEXT    NOT NULL DEFAULT 'after' CHECK (placement IN ('before', 'after')),
  display_order INTEGER NOT NULL DEFAULT 100,
  name_color    TEXT    CHECK (name_color IN ('red', 'purple')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Title abbreviations are unique regardless of capitals (CH = ch).
CREATE UNIQUE INDEX titles_abbreviation_key ON titles (lower(abbreviation));

CREATE TABLE dogs (
  id              SERIAL PRIMARY KEY,
  registered_name TEXT    NOT NULL CHECK (btrim(registered_name) <> ''),
  call_name       TEXT,
  sex             CHAR(1) NOT NULL CHECK (sex IN ('M', 'F')),
  sire_id         INTEGER REFERENCES dogs(id) ON DELETE SET NULL,
  dam_id          INTEGER REFERENCES dogs(id) ON DELETE SET NULL,
  date_of_birth   DATE,
  registration_no TEXT,
  color           TEXT,
  breeder         TEXT,
  owner           TEXT,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by      TEXT,
  CHECK (sire_id IS NULL OR sire_id <> id),
  CHECK (dam_id IS NULL OR dam_id <> id)
);

-- Registered names are unique regardless of capitals.
CREATE UNIQUE INDEX dogs_registered_name_key ON dogs (lower(registered_name));
CREATE INDEX dogs_sire_id_idx ON dogs (sire_id);
CREATE INDEX dogs_dam_id_idx ON dogs (dam_id);

CREATE TABLE dog_titles (
  dog_id   INTEGER NOT NULL REFERENCES dogs(id) ON DELETE CASCADE,
  title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE RESTRICT,
  PRIMARY KEY (dog_id, title_id)
);

CREATE INDEX dog_titles_title_id_idx ON dog_titles (title_id);
