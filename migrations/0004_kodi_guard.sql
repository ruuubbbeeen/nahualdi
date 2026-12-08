create table if not exists kodi_link_use (
  sig_hash text primary key,
  until_ms bigint not null
);

create table if not exists kodi_vaquita_pay (
  id text primary key,
  vaquita_id text not null,
  name text not null,
  amount_cents integer not null,
  num_ref text not null,
  concept text not null,
  until_ms bigint not null
);

create index if not exists kodi_vaquita_pay_lookup on kodi_vaquita_pay (vaquita_id);

create table if not exists kodi_audit (
  id bigserial primary key,
  at_ms bigint not null,
  merchant_hash text not null,
  action text not null,
  detail text not null
);
