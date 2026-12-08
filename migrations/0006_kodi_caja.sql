alter table kodi_vaquita_pay add column if not exists merchant text not null default '';

create index if not exists kodi_vaquita_pay_merchant on kodi_vaquita_pay (merchant, vaquita_id);
