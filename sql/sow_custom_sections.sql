-- SOW: custom sections and the agency's chosen signature font. Safe to run again. Both columns are optional (null = none / classic).
alter table sows add column if not exists custom_sections jsonb;
alter table sows add column if not exists agency_signature_font text;
