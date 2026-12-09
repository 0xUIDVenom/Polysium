-- One call per wallet per market, including calls an admin has hidden.
create unique index if not exists social_calls_one_per_author
  on social_calls (author, (coalesce(market_key, market_id)));
