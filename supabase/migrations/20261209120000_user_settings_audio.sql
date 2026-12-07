-- =====================================================================
-- Adiciona preferencias de volume e musica ambiente em public.user_settings
-- =====================================================================

alter table public.user_settings
  add column if not exists sound_volume integer not null default 50
    check (sound_volume >= 0 and sound_volume <= 100),
  add column if not exists music_enabled boolean not null default true,
  add column if not exists music_track text not null default 'nebula-focus'
    check (music_track in ('nebula-focus', 'orbital-lofi', 'deep-cosmos'));
