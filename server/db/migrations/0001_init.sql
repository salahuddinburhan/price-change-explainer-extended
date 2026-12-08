-- 0001: all tables. Money = TEXT decimal (CHECK), currency = 3-letter code,
-- effective dates = 'YYYY-MM-DD' (MYT calendar date), timestamps = ISO 8601 UTC.

-- ============ imported from SAP and the company files (read-only copies) ============
CREATE TABLE items (
  material_id    TEXT PRIMARY KEY,
  description    TEXT NOT NULL,
  material_type  TEXT NOT NULL DEFAULT '',
  material_group TEXT NOT NULL DEFAULT '',
  base_uom       TEXT NOT NULL DEFAULT '',
  updated_at     TEXT NOT NULL
);

CREATE TABLE vendors (
  vendor_id      TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  country        TEXT NOT NULL DEFAULT '',
  city           TEXT NOT NULL DEFAULT '',
  order_currency TEXT NOT NULL DEFAULT '' CHECK (order_currency = '' OR length(order_currency) = 3),
  updated_at     TEXT NOT NULL
);

-- who supplies what (from the SAP price conditions). Decides what a supplier may submit.
CREATE TABLE vendor_items (
  vendor_id   TEXT NOT NULL REFERENCES vendors(vendor_id),
  material_id TEXT NOT NULL REFERENCES items(material_id),
  PRIMARY KEY (vendor_id, material_id)
);

CREATE TABLE products (
  product_id          TEXT PRIMARY KEY,
  description         TEXT NOT NULL,
  sap_costing_date    TEXT,
  sap_material_cost   TEXT CHECK (sap_material_cost IS NULL OR (sap_material_cost GLOB '[0-9]*' AND sap_material_cost NOT GLOB '*[^0-9.]*')),
  old_costing_date    TEXT,
  old_material_cost   TEXT CHECK (old_material_cost IS NULL OR (old_material_cost GLOB '[0-9]*' AND old_material_cost NOT GLOB '*[^0-9.]*')),
  old_source          TEXT,
  updated_at          TEXT NOT NULL
);

CREATE TABLE bom_lines (
  product_id   TEXT NOT NULL REFERENCES products(product_id),
  item_no      TEXT NOT NULL,
  component_id TEXT NOT NULL,
  qty          TEXT NOT NULL CHECK (qty GLOB '[0-9]*' AND qty NOT GLOB '*[^0-9.]*'),
  uom          TEXT NOT NULL,
  valid_from   TEXT,
  PRIMARY KEY (product_id, item_no)
);

-- SAP info-record price conditions. net_price_sap = as exported (2 dp); net_price = full precision
-- (from the item manager's price list when it rounds to the SAP price on the same date, else SAP's).
CREATE TABLE sap_prices (
  id            INTEGER PRIMARY KEY,
  vendor_id     TEXT NOT NULL,
  material_id   TEXT NOT NULL,
  net_price_sap TEXT NOT NULL CHECK (net_price_sap GLOB '[0-9]*' AND net_price_sap NOT GLOB '*[^0-9.]*'),
  net_price     TEXT NOT NULL CHECK (net_price GLOB '[0-9]*' AND net_price NOT GLOB '*[^0-9.]*'),
  price_source  TEXT NOT NULL CHECK (price_source IN ('price_list', 'sap')),
  currency      TEXT NOT NULL CHECK (length(currency) = 3),
  per           INTEGER NOT NULL CHECK (per > 0),
  valid_from    TEXT NOT NULL,
  valid_to      TEXT NOT NULL,
  source_ref    TEXT NOT NULL,
  UNIQUE (vendor_id, material_id, valid_from)
);

CREATE TABLE fx_rates (
  from_currency TEXT NOT NULL CHECK (length(from_currency) = 3),
  to_currency   TEXT NOT NULL CHECK (length(to_currency) = 3),
  valid_from    TEXT NOT NULL,
  rate          TEXT NOT NULL CHECK (rate GLOB '[0-9]*' AND rate NOT GLOB '*[^0-9.]*'),
  PRIMARY KEY (from_currency, to_currency, valid_from)
);

CREATE TABLE sap_costed_bom (
  product_id   TEXT NOT NULL,
  item_no      TEXT NOT NULL,
  component_id TEXT NOT NULL,
  description  TEXT NOT NULL,
  qty          TEXT NOT NULL,
  uom          TEXT NOT NULL,
  unit_cost    TEXT NOT NULL CHECK (unit_cost GLOB '[0-9]*' AND unit_cost NOT GLOB '*[^0-9.]*'),
  value        TEXT NOT NULL CHECK (value GLOB '[0-9]*' AND value NOT GLOB '*[^0-9.]*'),
  currency     TEXT NOT NULL CHECK (length(currency) = 3),
  source_ref   TEXT NOT NULL,
  PRIMARY KEY (product_id, item_no)
);

CREATE TABLE old_bom_lines (
  product_id   TEXT NOT NULL,
  item_no      TEXT NOT NULL,
  material_id  TEXT NOT NULL,
  description  TEXT NOT NULL,
  qty          TEXT,
  unit_cost    TEXT,
  ext_cost     TEXT NOT NULL CHECK (ext_cost GLOB '[0-9]*' AND ext_cost NOT GLOB '*[^0-9.]*'),
  source_ref   TEXT NOT NULL,
  PRIMARY KEY (product_id, item_no)
);

-- the item manager's legacy price lists (history before this system; remarks are legacy reasons)
CREATE TABLE pricelist_entries (
  id             INTEGER PRIMARY KEY,
  material_id    TEXT NOT NULL,
  vendor_id      TEXT,
  supplier_raw   TEXT NOT NULL,
  effective_date TEXT,
  currency       TEXT NOT NULL DEFAULT '',
  price          TEXT CHECK (price IS NULL OR (price GLOB '[0-9]*' AND price NOT GLOB '*[^0-9.]*')),
  per            INTEGER,
  remark         TEXT NOT NULL DEFAULT '',
  reason_status  TEXT NOT NULL CHECK (reason_status IN ('explained', 'vague', 'none', 'no_reply')),
  no_reply       INTEGER NOT NULL DEFAULT 0,
  flags          TEXT NOT NULL DEFAULT '',
  source_ref     TEXT NOT NULL UNIQUE
);
CREATE INDEX pricelist_entries_key ON pricelist_entries (vendor_id, material_id, effective_date);

CREATE TABLE import_runs (
  id           INTEGER PRIMARY KEY,
  started_at   TEXT NOT NULL,
  finished_at  TEXT,
  status       TEXT NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
  started_by   INTEGER,
  files        TEXT NOT NULL DEFAULT '[]',
  counts       TEXT NOT NULL DEFAULT '{}',
  flags_count  INTEGER NOT NULL DEFAULT 0,
  reconciled   INTEGER NOT NULL DEFAULT 0,
  error        TEXT
);

CREATE TABLE import_flags (
  id         INTEGER PRIMARY KEY,
  run_id     INTEGER NOT NULL REFERENCES import_runs(id),
  kind       TEXT NOT NULL,
  severity   TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'error')),
  message    TEXT NOT NULL,
  source_ref TEXT NOT NULL DEFAULT '',
  value      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX import_flags_run ON import_flags (run_id);

-- ================================== own data ==================================
CREATE TABLE users (
  id                   INTEGER PRIMARY KEY,
  email                TEXT NOT NULL UNIQUE,
  name                 TEXT NOT NULL,
  role                 TEXT NOT NULL CHECK (role IN ('supplier', 'item_manager', 'procurement', 'admin')),
  vendor_id            TEXT REFERENCES vendors(vendor_id),
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  password_hash        TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  failed_logins        INTEGER NOT NULL DEFAULT 0,
  locked_until         TEXT,
  created_at           TEXT NOT NULL,
  disabled_at          TEXT,
  last_login_at        TEXT,
  CHECK (role <> 'supplier' OR vendor_id IS NOT NULL)
);

CREATE TABLE submissions (
  id                   INTEGER PRIMARY KEY,
  vendor_id            TEXT NOT NULL REFERENCES vendors(vendor_id),
  material_id          TEXT NOT NULL REFERENCES items(material_id),
  price                TEXT NOT NULL CHECK (price GLOB '[0-9]*' AND price NOT GLOB '*[^0-9.]*'),
  currency             TEXT NOT NULL CHECK (length(currency) = 3),
  per                  INTEGER NOT NULL CHECK (per IN (1, 100, 1000)),
  effective_date       TEXT NOT NULL CHECK (date(effective_date) = effective_date),
  reason               TEXT NOT NULL CHECK (length(trim(reason)) >= 10),
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  previous_price       TEXT,
  previous_currency    TEXT,
  previous_per         INTEGER,
  previous_source      TEXT,
  change_pct           TEXT,
  flagged_large_change INTEGER NOT NULL DEFAULT 0,
  idempotency_key      TEXT NOT NULL UNIQUE,
  submitted_by         INTEGER NOT NULL REFERENCES users(id),
  created_at           TEXT NOT NULL,
  first_opened_at      TEXT,
  in_sap_at            TEXT,
  in_sap_run_id        INTEGER
);
-- double submissions: only one pending submission per vendor x item x effective date
CREATE UNIQUE INDEX submissions_one_pending ON submissions (vendor_id, material_id, effective_date) WHERE status = 'pending';
CREATE INDEX submissions_vendor ON submissions (vendor_id, created_at);

CREATE TABLE decisions (
  id            INTEGER PRIMARY KEY,
  submission_id INTEGER NOT NULL UNIQUE REFERENCES submissions(id),
  decided_by    INTEGER NOT NULL REFERENCES users(id),
  decision      TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reason        TEXT NOT NULL DEFAULT '',
  checklist     TEXT NOT NULL DEFAULT '{}',
  seconds_spent INTEGER,
  decided_at    TEXT NOT NULL,
  CHECK (decision = 'approved' OR length(trim(reason)) >= 5)
);

-- the current approved price + reason per vendor x item (the "master price list" row)
CREATE TABLE item_latest_price (
  vendor_id      TEXT NOT NULL,
  material_id    TEXT NOT NULL,
  submission_id  INTEGER NOT NULL REFERENCES submissions(id),
  price          TEXT NOT NULL CHECK (price GLOB '[0-9]*' AND price NOT GLOB '*[^0-9.]*'),
  currency       TEXT NOT NULL CHECK (length(currency) = 3),
  per            INTEGER NOT NULL,
  effective_date TEXT NOT NULL,
  reason         TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (vendor_id, material_id)
);

CREATE TABLE sap_exports (
  id         INTEGER PRIMARY KEY,
  file_name  TEXT NOT NULL,
  rows       INTEGER NOT NULL,
  content    TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE sap_export_rows (
  export_id     INTEGER NOT NULL REFERENCES sap_exports(id),
  submission_id INTEGER NOT NULL REFERENCES submissions(id),
  PRIMARY KEY (export_id, submission_id)
);

CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY,
  at         TEXT NOT NULL,
  user_id    INTEGER,
  user_email TEXT,
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT,
  old_value  TEXT,
  new_value  TEXT,
  reason     TEXT,
  request_id TEXT,
  ip         TEXT
);
CREATE INDEX audit_log_at ON audit_log (at);

CREATE TABLE ai_calls (
  id             INTEGER PRIMARY KEY,
  at             TEXT NOT NULL,
  myt_date       TEXT NOT NULL,
  user_id        INTEGER NOT NULL,
  product_id     TEXT NOT NULL,
  costing_date   TEXT NOT NULL,
  model          TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  input_tokens   INTEGER,
  output_tokens  INTEGER,
  cost_usd       TEXT,
  cost_myr       TEXT,
  latency_ms     INTEGER,
  attempts       INTEGER NOT NULL DEFAULT 0,
  outcome        TEXT NOT NULL CHECK (outcome IN ('ai', 'fallback')),
  fallback_reason TEXT,
  validation     TEXT NOT NULL DEFAULT '{}',
  request_id     TEXT
);
CREATE INDEX ai_calls_user_at ON ai_calls (user_id, at);
CREATE INDEX ai_calls_day ON ai_calls (myt_date);

-- simulated email
CREATE TABLE outbox (
  id            INTEGER PRIMARY KEY,
  at            TEXT NOT NULL,
  to_user_id    INTEGER,
  to_email      TEXT NOT NULL,
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL,
  submission_id INTEGER,
  read_at       TEXT
);
CREATE INDEX outbox_user ON outbox (to_user_id, at);
