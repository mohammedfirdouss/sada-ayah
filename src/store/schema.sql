create table if not exists lectures (
  id text primary key,
  version integer not null,
  doc jsonb not null,
  created_at timestamptz not null default now()
);
