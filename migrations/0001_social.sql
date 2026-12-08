create table if not exists social_profiles (
  address text primary key,
  handle text unique,
  bio text not null default '',
  x_handle text,
  created_at timestamptz not null default now()
);

create table if not exists social_follows (
  follower text not null,
  followee text not null,
  created_at timestamptz not null default now(),
  primary key (follower, followee)
);

create table if not exists social_calls (
  id text primary key,
  market_id text not null,
  author text not null,
  outcome integer not null,
  side text not null,
  entry_price numeric not null,
  thesis text not null,
  size_usd numeric,
  conviction integer not null default 1,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists social_comments (
  id text primary key,
  market_id text not null,
  author text not null,
  parent_id text,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists social_likes (
  subject text not null,
  author text not null,
  primary key (subject, author)
);

create table if not exists social_tails (
  call_id text not null,
  address text not null,
  usd numeric not null,
  created_at timestamptz not null default now(),
  primary key (call_id, address)
);

create table if not exists social_notifications (
  id text primary key,
  address text not null,
  kind text not null,
  body text not null,
  href text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists social_referrals (
  referee text primary key,
  referrer text not null,
  created_at timestamptz not null default now()
);

create table if not exists social_reports (
  id text primary key,
  subject text not null,
  reporter text not null,
  created_at timestamptz not null default now()
);

create table if not exists social_siwe_nonces (
  nonce text primary key,
  address text,
  expires_at timestamptz not null
);
