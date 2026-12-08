alter table kodi_payment add column if not exists merchant text not null default '';

create table if not exists kodi_charge (
  id text primary key,
  merchant text not null,
  num_ref text not null,
  amount_cents integer not null,
  concept text not null,
  created_ms bigint not null,
  until_ms bigint not null
);

create index if not exists kodi_charge_merchant on kodi_charge (merchant, created_ms);
create index if not exists kodi_charge_ref on kodi_charge (num_ref);

create table if not exists kodi_bucket (
  bucket_key text primary key,
  n integer not null,
  reset_ms bigint not null
);

create table if not exists kodi_session (
  sid_hash text primary key,
  key_enc text not null default '',
  ua_hash text not null default '',
  until_ms bigint not null
);

create table if not exists kodi_link_use (
  sig_hash text primary key,
  until_ms bigint not null
);

create table if not exists kodi_vaquita_pay (
  id text primary key,
  vaquita_id text not null,
  merchant text not null,
  name text not null,
  amount_cents integer not null,
  num_ref text not null,
  concept text not null,
  until_ms bigint not null
);

create index if not exists kodi_vaquita_lookup on kodi_vaquita_pay (merchant, vaquita_id);

create table if not exists kodi_audit (
  id bigserial primary key,
  at_ms bigint not null,
  merchant text not null,
  action text not null,
  detail text not null
);
