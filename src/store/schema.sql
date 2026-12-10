create table if not exists lectures (
  id text primary key,
  version integer not null,
  doc jsonb not null,
  created_at timestamptz not null default now()
);

-- Docs written before sections moved out of the transcription stage:
-- {stage:{kind,transcript,occurrences,sections}} -> {transcription:{...}, sections:[... origin matcher]}.
-- A no-op once no doc has a "stage" key. Bumps version so an open review form sees the change.
update lectures
set doc = (doc - 'stage') || jsonb_build_object(
      'transcription',
        case doc->'stage'->>'kind'
          when 'segmented' then jsonb_build_object(
            'kind', 'done',
            'transcript', doc->'stage'->'transcript',
            'occurrences', doc->'stage'->'occurrences')
          when 'transcription_failed' then jsonb_build_object(
            'kind', 'failed', 'message', doc->'stage'->'message')
          else '{"kind":"pending"}'::jsonb
        end,
      'sections', coalesce((
        select jsonb_agg(s.value || '{"origin":{"kind":"matcher"}}'::jsonb order by s.ord)
        from jsonb_array_elements(doc->'stage'->'sections') with ordinality as s(value, ord)
      ), '[]'::jsonb)),
    version = version + 1
where doc ? 'stage';
