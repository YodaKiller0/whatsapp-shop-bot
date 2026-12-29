-- Every table that belongs to a shop has a shop_id column.
-- That is what lets ONE server run MANY shops ("multi-tenant"):
-- a new customer for you is a new row here, not new code.

create table if not exists shops (
  id              serial primary key,
  slug            text unique not null,          -- short name used to log in, e.g. "nimal-electronics"
  name            text not null,
  password_hash   text not null,
  -- WhatsApp connection (keys are stored encrypted)
  phone_number_id text unique,
  display_phone   text,
  wa_token_enc    text,
  app_secret_enc  text,
  owner_phone     text,
  -- What the bot knows
  about           text not null default '',
  hours           text not null default '',
  location        text not null default '',
  delivery        text not null default '',
  payment         text not null default '',
  faq             text not null default '',
  tone            text not null default 'Friendly and short, like a helpful person at the counter.',
  -- Switches
  bot_on          boolean not null default true, -- the shop owner's switch
  active          boolean not null default true, -- YOUR switch (e.g. shop stopped paying)
  -- The deal you made with this shop
  message_limit   integer not null default 1500, -- messages included in the monthly price
  over_limit      text    not null default 'charge' check (over_limit in ('charge','stop')),
  monthly_price   integer not null default 0,    -- LKR
  extra_price     double precision not null default 0, -- LKR per message over the limit
  support_hours   double precision not null default 1, -- your hours per month
  meta_paid_by    text    not null default 'me' check (meta_paid_by in ('me','shop')),
  demo_key        text not null,
  created_at      timestamptz not null default now()
);

alter table shops add column if not exists waba_id text; -- the shop's WhatsApp Business Account ID

create table if not exists products (
  id          serial primary key,
  shop_id     integer not null references shops(id) on delete cascade,
  name        text not null,
  price       integer,                           -- LKR; empty = "ask the shop"
  category    text not null default '',
  description text not null default '',
  in_stock    boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists products_shop on products(shop_id);

create table if not exists product_photos (
  product_id integer primary key references products(id) on delete cascade,
  key        text unique not null,               -- random part of the public web address
  mime       text not null,
  data       bytea not null
);

create table if not exists chats (
  id               serial primary key,
  shop_id          integer not null references shops(id) on delete cascade,
  channel          text not null check (channel in ('whatsapp','demo')),
  customer_id      text not null,                -- WhatsApp's own id for this person
  phone            text,                         -- can be empty: WhatsApp users may hide it
  customer_name    text,
  mode             text not null default 'bot' check (mode in ('bot','human')),
  human_until      timestamptz,                  -- when the bot may take over again
  needs_attention  boolean not null default false,
  attention_reason text,
  last_alert_at    timestamptz,
  hidden           boolean not null default false,
  last_message_at  timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  unique (shop_id, channel, customer_id)
);
create index if not exists chats_recent on chats(shop_id, last_message_at desc);

create table if not exists messages (
  id         serial primary key,
  shop_id    integer not null references shops(id) on delete cascade,
  chat_id    integer not null references chats(id) on delete cascade,
  sender     text not null check (sender in ('customer','bot','owner','owner_phone','alert')),
  kind       text not null default 'text',
  body       text not null default '',
  media_id   text,                               -- WhatsApp's id for a photo or voice message
  photo_key  text,                               -- a product photo we sent
  wa_id      text unique,                        -- WhatsApp's id; stops double replies
  status     text,                               -- sent / delivered / read / failed
  billing    text,                               -- 'free' or 'paid', as reported by Meta
  created_at timestamptz not null default now()
);
create index if not exists messages_chat on messages(chat_id, id);
create index if not exists messages_month on messages(shop_id, created_at);

create table if not exists orders (
  id            serial primary key,
  shop_id       integer not null references shops(id) on delete cascade,
  chat_id       integer references chats(id) on delete set null,
  channel       text not null,
  customer_name text not null default '',
  phone         text not null default '',
  address       text not null default '',
  note          text not null default '',
  items         jsonb not null,                  -- [{product_id, name, price, quantity}]
  total         integer,                         -- worked out by our code, never by the AI
  status        text not null default 'new' check (status in ('new','confirmed','done','cancelled')),
  created_at    timestamptz not null default now()
);
create index if not exists orders_shop on orders(shop_id, id desc);

-- One row per call to the AI. This is your "electricity meter" for tokens.
create table if not exists ai_usage (
  id           serial primary key,
  shop_id      integer not null references shops(id) on delete cascade,
  chat_id      integer references chats(id) on delete set null,
  channel      text not null,
  model        text not null,
  input_tokens  integer not null,
  output_tokens integer not null,
  cache_read    integer not null,
  cache_write   integer not null,
  cost_usd      double precision not null,
  created_at    timestamptz not null default now()
);
create index if not exists ai_usage_month on ai_usage(shop_id, created_at);

-- The bot's diary: one row per answer, with every step the AI took. See src/trace.js.
create table if not exists traces (
  id          serial primary key,
  shop_id     integer not null references shops(id) on delete cascade,
  chat_id     integer not null references chats(id) on delete cascade,
  question_id integer,                           -- the customer's last message
  reply_id    integer,                           -- the bot's answer
  outcome     text not null,                     -- answered / handed / blocked / error / quiet
  model       text not null,
  steps       jsonb not null,                    -- [{kind, name, input, result, ...}]
  tokens_in   integer not null,
  tokens_out  integer not null,
  cost_usd    double precision not null,
  ms          integer not null,                  -- how long the customer waited for it
  created_at  timestamptz not null default now()
);
create index if not exists traces_chat on traces(chat_id, id);

create table if not exists settings (
  key   text primary key,
  value jsonb not null
);

-- After the owner replies, the bot waits this many minutes. If the customer writes and the owner
-- doesn't answer in that time, the bot takes over again.
alter table shops add column if not exists pause_minutes integer not null default 10;
-- true = the owner pressed "Take over", so the bot stays quiet until they give the chat back
alter table chats add column if not exists held boolean not null default false;

-- Supabase puts every table on a public web API. "Row level security" with no rules
-- closes that door completely; our server still gets in because it owns the tables.
alter table shops          enable row level security;
alter table products       enable row level security;
alter table product_photos enable row level security;
alter table chats          enable row level security;
alter table messages       enable row level security;
alter table orders         enable row level security;
alter table ai_usage       enable row level security;
alter table settings       enable row level security;
alter table traces         enable row level security;
