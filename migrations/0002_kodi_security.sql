create table if not exists kodi_nonce (
  id_hash text primary key,
  until_ms bigint not null
);

create table if not exists kodi_payment (
  transaction_id text primary key,
  qr_id text not null,
  amount_cents integer not null,
  num_ref text not null,
  until_ms bigint not null
);

create index if not exists kodi_payment_qr on kodi_payment (qr_id);

create table if not exists kodi_link_secret (
  id integer primary key,
  secret text not null
);
