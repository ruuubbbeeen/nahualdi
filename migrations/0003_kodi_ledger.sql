create table if not exists kodi_charge (
  id text primary key,
  merchant_hash text not null,
  kind text not null,
  num_ref text not null,
  amount_cents integer not null,
  concept text not null,
  created_ms bigint not null,
  until_ms bigint not null
);

create index if not exists kodi_charge_merchant_ref on kodi_charge (merchant_hash, num_ref);
create index if not exists kodi_charge_until on kodi_charge (until_ms);

alter table kodi_payment add column if not exists merchant_hash text not null default '';

create index if not exists kodi_payment_merchant on kodi_payment (merchant_hash, qr_id);

create table if not exists kodi_rate (
  bucket text primary key,
  n integer not null,
  reset_ms bigint not null
);
