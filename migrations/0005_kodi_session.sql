create table if not exists kodi_session (
  sid text primary key,
  sealed text not null,
  ua_hash text not null,
  until_ms bigint not null
);
