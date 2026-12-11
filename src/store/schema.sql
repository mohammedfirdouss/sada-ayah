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

-- Docs written before a lecture's recording became a media union: audioUrl "/api/audio/<audioId>"
-- -> media {kind: audio, audioId}; anything else ("" on samples) -> {kind: none}. A no-op once no
-- doc has an "audioUrl" key.
update lectures
set doc = (doc - 'audioUrl') || jsonb_build_object('media',
      case when doc->>'audioUrl' ~ '^/api/audio/[0-9a-f-]{36}$'
        then jsonb_build_object('kind', 'audio', 'audioId', substr(doc->>'audioUrl', 12))
        else '{"kind":"none"}'::jsonb
      end),
    version = version + 1
where doc ? 'audioUrl';

-- Uploaded audio, in the same database so dev (PGlite), tests and Replit autoscale share one
-- code path and nothing is written to the ephemeral disk. The lecture id is derived from id.
create table if not exists audio_objects (
  id text primary key,
  byte_length bigint not null check (byte_length > 0),
  part_size integer not null,
  part_count integer not null,
  mime text,
  uploaded_by text not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- Parts are both the upload unit and the read unit. The primary key makes a repeated PUT harmless.
create table if not exists audio_parts (
  audio_id text not null references audio_objects(id) on delete cascade,
  seq integer not null,
  data bytea not null,
  primary key (audio_id, seq)
);
