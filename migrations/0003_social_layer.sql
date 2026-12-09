-- Social layer: sessions, moderation, call snapshots, rate-limit log.
-- Existing comment and call rows stay valid; new columns have defaults.

alter table social_siwe_nonces add column if not exists message text;

alter table social_comments add column if not exists hidden boolean not null default false;

alter table social_calls add column if not exists market_key text;
alter table social_calls add column if not exists onchain_id integer;
alter table social_calls add column if not exists block_number bigint;
alter table social_calls add column if not exists odds numeric;
alter table social_calls add column if not exists verified boolean not null default false;
alter table social_calls add column if not exists hidden boolean not null default false;

alter table social_reports add column if not exists reason text;
alter table social_reports add column if not exists kind text;

create table if not exists social_sessions (
  token_hash text primary key,
  address text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists social_sessions_address_idx on social_sessions (address);

create table if not exists social_actions (
  action text not null,
  address text not null,
  at_ms bigint not null
);

create index if not exists social_actions_lookup_idx on social_actions (action, address, at_ms);

create index if not exists social_comments_market_idx on social_comments (market_id, created_at);
create index if not exists social_calls_market_idx on social_calls (market_id, created_at);
create index if not exists social_likes_subject_idx on social_likes (subject);
