alter table social_profiles add column if not exists display_name text;
alter table social_profiles add column if not exists avatar_url text;
alter table social_comments add column if not exists holder_side text;
alter table social_comments add column if not exists holder_shares text;
