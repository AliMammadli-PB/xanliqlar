-- Xanlıqlar — müstəqil sistem, PostgreSQL sxemi (v3, təkrar işlədilə bilər)
-- Offline üçün mobil tərəfdən yaranan sətirlərdə client_uuid var (idempotent sync).

CREATE TABLE IF NOT EXISTS zones (
  id     serial PRIMARY KEY,
  name   text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true
);

-- Hamı bir cədvəldə: super / seller (müştəri təmsilçisi) / driver.
-- permissions: super admin-in rol defoltlarını dəyişdiyi icazələr, məs. {"reports":true,"gps":false}
CREATE TABLE IF NOT EXISTS staff (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  login          text NOT NULL UNIQUE,
  pass_hash      text NOT NULL,
  pass_salt      text NOT NULL,
  role           text NOT NULL CHECK (role IN ('super','seller','driver')),
  permissions    jsonb NOT NULL DEFAULT '{}',
  phone          text,
  zone_id        integer REFERENCES zones(id),
  wialon_unit_id text,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,               -- sha256(token); token özü saxlanmır
  staff_id   uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);
INSERT INTO settings (key, value) VALUES
  ('canister_price', '15'), ('daily_call_limit', '30'), ('inactive_days', '90')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS products (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  price       numeric(10,2) NOT NULL DEFAULT 0,
  is_canister boolean NOT NULL DEFAULT true,   -- bidon sayına təsir edir
  active      boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS customers (
  id             bigserial PRIMARY KEY,
  source_id      bigint UNIQUE,                -- E-sistem id (migrasiya)
  name           text NOT NULL,
  phone          text,
  address        text,
  address_url    text,
  note           text,
  zone_id        integer REFERENCES zones(id),
  canister_count integer NOT NULL DEFAULT 0,
  opening_debt   numeric(12,2) NOT NULL DEFAULT 0,  -- köçürmə anındakı borc
  last_order_at  timestamptz,                       -- passiv müştəri hesabı üçün
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customers_zone ON customers (zone_id);

CREATE TABLE IF NOT EXISTS orders (
  id           bigserial PRIMARY KEY,
  client_uuid  uuid UNIQUE,
  customer_id  bigint NOT NULL REFERENCES customers(id),
  driver_id    uuid REFERENCES staff(id),
  zone_id      integer REFERENCES zones(id),
  plan_date    date NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled')),
  total_amount numeric(12,2) NOT NULL DEFAULT 0,
  note         text,
  created_by   uuid REFERENCES staff(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS orders_driver_date ON orders (driver_id, plan_date, status);
CREATE INDEX IF NOT EXISTS orders_date ON orders (plan_date);
CREATE INDEX IF NOT EXISTS orders_customer ON orders (customer_id);

CREATE TABLE IF NOT EXISTS order_items (
  id         bigserial PRIMARY KEY,
  order_id   bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id integer NOT NULL REFERENCES products(id),
  qty        integer NOT NULL CHECK (qty > 0),
  unit_price numeric(10,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order ON order_items (order_id);

CREATE TABLE IF NOT EXISTS payments (
  id           bigserial PRIMARY KEY,
  client_uuid  uuid UNIQUE,
  customer_id  bigint NOT NULL REFERENCES customers(id),
  order_id     bigint REFERENCES orders(id),
  collected_by uuid REFERENCES staff(id),
  amount       numeric(12,2) NOT NULL CHECK (amount > 0),
  method       text NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','transfer')),
  note         text,
  paid_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_customer ON payments (customer_id);
CREATE INDEX IF NOT EXISTS payments_order ON payments (order_id); -- geniş tarix aralığında hər sifarişin ödənişi
CREATE INDEX IF NOT EXISTS payments_staff ON payments (collected_by, paid_at);

-- Xərclər. category='təhvil' = sürücünün şirkət kassasına pul təhvili (xərc hesabatına düşmür).
CREATE TABLE IF NOT EXISTS expenses (
  id          bigserial PRIMARY KEY,
  client_uuid uuid UNIQUE,
  staff_id    uuid REFERENCES staff(id),
  category    text NOT NULL,
  amount      numeric(12,2) NOT NULL CHECK (amount > 0),
  note        text,
  spent_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expenses_staff ON expenses (staff_id, spent_at);

-- Zəng mərkəzi
CREATE TABLE IF NOT EXISTS calls (
  id          bigserial PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id),
  staff_id    uuid REFERENCES staff(id),
  talked      boolean NOT NULL,
  result      text,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS calls_customer ON calls (customer_id, created_at);

-- Daxili zənglər (işçilər arası səsli/görüntülü, WebRTC) — yalnız tarixçə; səs/görüntü serverdən keçmir və saxlanmır
CREATE TABLE IF NOT EXISTS staff_calls (
  id          uuid PRIMARY KEY,
  from_id     uuid NOT NULL REFERENCES staff(id),
  to_id       uuid NOT NULL REFERENCES staff(id),
  video       boolean NOT NULL DEFAULT false,
  status      text NOT NULL DEFAULT 'missed' CHECK (status IN ('missed', 'answered', 'declined', 'busy')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at    timestamptz
);
CREATE INDEX IF NOT EXISTS staff_calls_from ON staff_calls (from_id, created_at);
CREATE INDEX IF NOT EXISTS staff_calls_to ON staff_calls (to_id, created_at);

-- Borc = açılış borcu + tamamlanmış sifarişlər − ödənişlər
CREATE OR REPLACE VIEW customer_balance AS
SELECT c.id AS customer_id,
       (c.opening_debt + COALESCE(o.t, 0) - COALESCE(p.t, 0))::numeric(12,2) AS debt
FROM customers c
LEFT JOIN (SELECT customer_id, sum(total_amount) t FROM orders WHERE status = 'completed' GROUP BY 1) o ON o.customer_id = c.id
LEFT JOIN (SELECT customer_id, sum(amount) t FROM payments GROUP BY 1) p ON p.customer_id = c.id;

-- GPS yeri saxlanmır — canlı Wialon API-dən oxunur (staff.wialon_unit_id).

-- Cihazdan gələn əməliyyatların təkrarının qarşısı (X-Op-Id): eyni əməliyyat ikinci dəfə icra olunmur, saxlanmış cavab qaytarılır.
CREATE TABLE IF NOT EXISTS ops (
  id       uuid PRIMARY KEY,
  staff_id uuid NOT NULL,
  response jsonb,
  at       timestamptz NOT NULL DEFAULT now()
);

-- v1.2: sürücünün bir neçə zonası, çatdırmada qaytarılan bidon sayı (geri qaytarma üçün), satışsız "boş bidon götürmə" tapşırığı
ALTER TABLE staff ADD COLUMN IF NOT EXISTS zone_ids integer[] NOT NULL DEFAULT '{}';
UPDATE staff SET zone_ids = ARRAY[zone_id] WHERE zone_id IS NOT NULL AND zone_ids = '{}';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS returned integer;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup boolean NOT NULL DEFAULT false;

-- v1.2.1: "boss" rolu (tək hesab; super adminləri yalnız o yaradır və silir) və işçinin silinməsi (sətir tarixçə üçün qalır)
ALTER TABLE staff ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false;
ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_role_check;
ALTER TABLE staff ADD CONSTRAINT staff_role_check CHECK (role IN ('boss','super','seller','driver','warehouse'));

-- v1.3.0: müştəriyə xüsusi qiymət (sifarişdə admin qiyməti dəyişəndə yazılır); xərc kateqoriyaları settings.expense_cats-dadır
CREATE TABLE IF NOT EXISTS customer_prices (
  customer_id bigint NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  product_id  integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price       numeric(10,2) NOT NULL CHECK (price >= 0),
  PRIMARY KEY (customer_id, product_id)
);

-- v1.3.0: anbar hərəkətləri və "warehouse" (anbardar) rolu. kind: in — mal qəbulu, adjust — sayım düzəlişi, empties — sürücünün təhvil verdiyi boş bidon
CREATE TABLE IF NOT EXISTS stock_moves (
  id          bigserial PRIMARY KEY,
  client_uuid uuid UNIQUE,
  kind        text NOT NULL CHECK (kind IN ('in','adjust','empties')),
  product_id  integer REFERENCES products(id),
  driver_id   uuid REFERENCES staff(id),
  qty         integer NOT NULL CHECK (qty <> 0),
  note        text,
  staff_id    uuid REFERENCES staff(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_moves_product ON stock_moves (product_id);
ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_role_check;
ALTER TABLE staff ADD CONSTRAINT staff_role_check CHECK (role IN ('boss','super','seller','driver','warehouse'));

-- v1.4.0: müştərinin əlavə ünvanları (əsas ünvan öz sütunlarında qalır) və sifarişin seçilmiş ünvanı (boşdursa — əsas ünvan)
ALTER TABLE customers ADD COLUMN IF NOT EXISTS addresses jsonb NOT NULL DEFAULT '[]';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS address_url text;

-- v1.5.0: köhnə admin paneldən köçürülən zəng qeydləri (source_key təkrar idxalın qarşısını alır; by_name — köhnə paneldəki əməkdaş)
ALTER TABLE calls ADD COLUMN IF NOT EXISTS source_key text UNIQUE;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS by_name text;

-- v1.6.0: xərc şablonları (hamı üçün ortaq); bidon_delta — çatdırmanın müştərinin bidon sayına faktiki təsiri (geri alanda eynisi çıxılır)
CREATE TABLE IF NOT EXISTS expense_templates (
  id         serial PRIMARY KEY,
  category   text NOT NULL,
  amount     numeric(12,2) CHECK (amount > 0),
  note       text,
  staff_id   uuid REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS bidon_delta integer;

-- v1.7.0: koordinat (xəritə keçidindən: Waze geohash, Google @lat,lng), daimi sifariş, birləşdirilmiş müştəri, dəyişikliklər jurnalı,
-- sifarişin şəkli, saytdan gələn sifariş sorğuları
ALTER TABLE customers ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS lng double precision;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS repeat_days integer CHECK (repeat_days BETWEEN 1 AND 90);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS repeat_qty integer CHECK (repeat_qty BETWEEN 1 AND 50);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS merged_into bigint;
CREATE TABLE IF NOT EXISTS audit (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  staff_id   uuid,
  staff_name text,
  action     text NOT NULL,
  detail     jsonb
);
CREATE INDEX IF NOT EXISTS audit_at ON audit (at);
CREATE TABLE IF NOT EXISTS order_photos (
  order_id bigint PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  data     bytea NOT NULL,
  staff_id uuid,
  at       timestamptz NOT NULL DEFAULT now()
);
-- Xərcin qəbzi: yerində kamera ilə çəkilən şəkil və çəkildiyi yer (telefonun GPS-i; tapılmayıbsa boş)
CREATE TABLE IF NOT EXISTS expense_photos (
  expense_id bigint PRIMARY KEY REFERENCES expenses(id) ON DELETE CASCADE,
  data     bytea NOT NULL,
  lat      double precision,
  lng      double precision,
  acc      integer,
  taken_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS order_requests (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL,
  phone       text NOT NULL,
  address     text,
  qty         integer NOT NULL DEFAULT 1,
  note        text,
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new','done','rejected')),
  order_id    bigint,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- v1.7.1: bidon girovu — sifarişdə alınan (deposit ədəd, deposit_amount məbləğ), müştəridə girovlu bidon sayı
ALTER TABLE orders ADD COLUMN IF NOT EXISTS deposit integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS deposit_amount numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS deposit_count integer NOT NULL DEFAULT 0;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS work_hours text;
-- v1.7.14: əlavə nömrənin kimə aid olduğu — {"994501112233": "Aygün"}; nömrələrin özü phone sütunundadır
ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone_names jsonb NOT NULL DEFAULT '{}';

-- v1.7.12: load — sürücünün anbardan satış üçün götürdüyü dolu bidon (qty mənfi), satılmayıb qaytardığı (qty müsbət)
ALTER TABLE stock_moves DROP CONSTRAINT IF EXISTS stock_moves_kind_check;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_kind_check CHECK (kind IN ('in','adjust','empties','load'));
