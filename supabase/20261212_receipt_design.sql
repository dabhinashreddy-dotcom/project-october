-- Receipt designer settings (font scale, spacing, alignment, section toggles
-- and custom labels). Null means "use the printed reference design".
alter table public.business_profiles
  add column if not exists receipt_design jsonb;
