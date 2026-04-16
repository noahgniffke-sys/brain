-- Brain: Universal AI Knowledge Base
-- Run this in Supabase SQL Editor (https://app.supabase.com → SQL Editor)

-- Enable pgvector for semantic search
create extension if not exists vector with schema extensions;

-- Main entries table
create table entries (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  content text not null,
  type text not null default 'note' check (type in ('note', 'decision', 'snippet', 'context', 'preference', 'reference')),
  tags text[] default '{}',
  project text,
  source text, -- which AI or device created it
  embedding vector(1536), -- OpenAI text-embedding-3-small dimensions
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Index for fast tag lookups
create index idx_entries_tags on entries using gin (tags);

-- Index for project filtering
create index idx_entries_project on entries (project);

-- Index for type filtering
create index idx_entries_type on entries (type);

-- Index for full-text search
create index idx_entries_fts on entries using gin (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, ''))
);

-- Vector similarity search index (IVFFlat — good up to ~100k rows)
create index idx_entries_embedding on entries using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- Auto-update updated_at
create or replace function update_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger entries_updated_at
  before update on entries
  for each row
  execute function update_updated_at();

-- Semantic search function
create or replace function search_entries(
  query_embedding vector(1536),
  match_threshold float default 0.7,
  match_count int default 10,
  filter_project text default null,
  filter_type text default null,
  filter_tags text[] default null
)
returns table (
  id uuid,
  title text,
  content text,
  type text,
  tags text[],
  project text,
  source text,
  similarity float,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
as $$
begin
  return query
  select
    e.id,
    e.title,
    e.content,
    e.type,
    e.tags,
    e.project,
    e.source,
    1 - (e.embedding <=> query_embedding) as similarity,
    e.created_at,
    e.updated_at
  from entries e
  where 1 - (e.embedding <=> query_embedding) > match_threshold
    and (filter_project is null or e.project = filter_project)
    and (filter_type is null or e.type = filter_type)
    and (filter_tags is null or e.tags @> filter_tags)
  order by e.embedding <=> query_embedding
  limit match_count;
end;
$$;

-- Full-text keyword search function
create or replace function keyword_search(
  query text,
  match_count int default 10,
  filter_project text default null,
  filter_type text default null
)
returns table (
  id uuid,
  title text,
  content text,
  type text,
  tags text[],
  project text,
  source text,
  rank real,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
as $$
begin
  return query
  select
    e.id,
    e.title,
    e.content,
    e.type,
    e.tags,
    e.project,
    e.source,
    ts_rank(
      to_tsvector('english', coalesce(e.title, '') || ' ' || coalesce(e.content, '')),
      plainto_tsquery('english', query)
    ) as rank,
    e.created_at,
    e.updated_at
  from entries e
  where to_tsvector('english', coalesce(e.title, '') || ' ' || coalesce(e.content, ''))
    @@ plainto_tsquery('english', query)
    and (filter_project is null or e.project = filter_project)
    and (filter_type is null or e.type = filter_type)
  order by rank desc
  limit match_count;
end;
$$;

-- Row Level Security (open for now — secure with API key auth at the API layer)
alter table entries enable row level security;

create policy "Allow all operations via service role"
  on entries for all
  using (true)
  with check (true);
