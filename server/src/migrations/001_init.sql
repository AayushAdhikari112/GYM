-- Gym Management System — initial schema (plan section 8: main data records).
-- Every table carries gym_id so one database can serve several gyms or branches.
-- Money is stored as whole rupees (integer).

create table gyms (
  id          text primary key,
  name        text not null,
  timezone    text not null default 'Asia/Kathmandu',
  settings    jsonb not null,
  created_at  timestamptz not null default now()
);

create table staff (
  id             text primary key,
  gym_id         text not null references gyms(id),
  name           text not null,
  email          text not null unique,
  role           text not null check (role in ('owner', 'desk', 'trainer')),
  password_hash  text not null,
  active         boolean not null default true,
  failed_logins  integer not null default 0,
  locked_until   timestamptz,
  last_login_at  timestamptz,
  created_at     timestamptz not null default now()
);

create table plans (
  id             text primary key,
  gym_id         text not null references gyms(id),
  name           text not null,
  duration_days  integer not null check (duration_days > 0),
  price          integer not null check (price >= 0),
  access_start   integer not null default 5 check (access_start between 0 and 23),
  access_end     integer not null default 22 check (access_end between 1 and 24),
  grace_days     integer,
  description    text not null default '',
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create table members (
  id                 text primary key,
  gym_id             text not null references gyms(id),
  code               text not null,
  pay_token          text not null unique,
  name               text not null,
  phone              text not null,
  email              text not null default '',
  id_number          text not null default '',
  emergency_contact  text not null default '',
  dob                date,
  gender             text not null default '',
  health_notes       text not null default '',
  consent_whatsapp   boolean not null default false,
  consent_camera     boolean not null default false,
  waiver_signed_at   timestamptz,
  waiver_signature   text not null default '',
  opt_out            boolean not null default false,
  plan_id            text references plans(id),
  joined_at          date not null,
  start_date         date,
  end_date           date,
  balance_due        integer not null default 0,
  due_since          date,
  freeze_from        date,
  freeze_until       date,
  referral_code      text not null,
  referred_by        text not null default '',
  last_status        text,
  source             text not null default 'desk',
  created_at         timestamptz not null default now(),
  unique (gym_id, code),
  unique (gym_id, phone)
);
create index members_gym_end on members (gym_id, end_date);

create table freezes (
  id          text primary key,
  gym_id      text not null references gyms(id),
  member_id   text not null references members(id) on delete cascade,
  from_date   date not null,
  until_date  date not null,
  days        integer not null,
  reason      text not null default '',
  created_at  timestamptz not null default now()
);

create table payments (
  id            text primary key,
  gym_id        text not null references gyms(id),
  receipt_no    text,
  member_id     text references members(id) on delete set null,
  plan_id       text references plans(id),
  date          date not null,
  at            timestamptz not null default now(),
  amount        integer not null,
  total         integer not null default 0,
  price         integer not null default 0,
  discount      integer not null default 0,
  discount_pct  integer not null default 0,
  promo         text not null default '',
  method        text not null,
  kind          text not null check (kind in ('membership', 'dues', 'refund')),
  status        text not null check (status in ('paid', 'failed')),
  resolved      boolean not null default false,
  refunded      integer not null default 0,
  refund_of     text,
  period_start  date,
  period_end    date,
  taken_by      text not null,
  gateway_ref   text unique,
  note          text not null default ''
);
create index payments_gym_date on payments (gym_id, date);
create index payments_member on payments (member_id);

create table payment_intents (
  id           text primary key,
  gym_id       text not null references gyms(id),
  member_id    text not null references members(id) on delete cascade,
  purpose      text not null check (purpose in ('renew', 'dues')),
  plan_id      text references plans(id),
  amount       integer not null,
  method       text not null,
  provider     text not null,
  status       text not null default 'open' check (status in ('open', 'paid', 'failed', 'expired')),
  gateway_ref  text,
  created_at   timestamptz not null default now(),
  settled_at   timestamptz
);

create table checkins (
  id         text primary key,
  gym_id     text not null references gyms(id),
  member_id  text references members(id) on delete cascade,
  at         timestamptz not null default now(),
  device     text not null,
  result     text not null check (result in ('allowed', 'blocked')),
  reason     text not null,
  flag       text
);
create index checkins_gym_at on checkins (gym_id, at desc);
create index checkins_member_at on checkins (member_id, at desc);

create table messages (
  id            text primary key,
  gym_id        text not null references gyms(id),
  member_id     text references members(id) on delete cascade,
  template      text not null,
  kind          text not null check (kind in ('billing', 'marketing', 'owner')),
  channel       text,
  recipient     text,
  text          text not null,
  status        text not null check (status in ('queued', 'delivered', 'failed', 'skipped')),
  note          text not null default '',
  dedupe_key    text,
  attempts      integer not null default 0,
  provider_ref  text,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz,
  unique (gym_id, dedupe_key)
);
create index messages_gym_created on messages (gym_id, created_at desc);
create index messages_queue on messages (status) where status = 'queued';

create table approvals (
  id            text primary key,
  gym_id        text not null references gyms(id),
  type          text not null check (type in ('discount', 'refund', 'freeze', 'expense')),
  member_id     text references members(id) on delete set null,
  amount        integer not null default 0,
  pct           integer not null default 0,
  days          integer not null default 0,
  reason        text not null default '',
  payload       jsonb not null default '{}',
  requested_by  text not null,
  created_at    timestamptz not null default now(),
  status        text not null check (status in ('pending', 'approved', 'auto', 'rejected')),
  decided_by    text,
  decided_at    timestamptz
);

create table expenses (
  id          text primary key,
  gym_id      text not null references gyms(id),
  date        date not null,
  category    text not null,
  amount      integer not null check (amount > 0),
  note        text not null default '',
  recorded_by text not null,
  created_at  timestamptz not null default now()
);

create table promos (
  gym_id       text not null references gyms(id),
  code         text not null,
  pct          integer not null check (pct between 1 and 100),
  usage_limit  integer not null,
  used         integer not null default 0,
  active       boolean not null default true,
  primary key (gym_id, code)
);

create table day_closes (
  id        text primary key,
  gym_id    text not null references gyms(id),
  date      date not null,
  at        timestamptz not null default now(),
  expected  integer not null,
  counted   integer not null,
  diff      integer not null,
  closed_by text not null,
  note      text not null default ''
);

create table audit_log (
  id         bigserial primary key,
  gym_id     text not null references gyms(id),
  at         timestamptz not null default now(),
  user_id    text,
  user_name  text not null,
  role       text not null,
  action     text not null,
  detail     text not null default '',
  old_value  jsonb,
  new_value  jsonb
);
create index audit_gym_at on audit_log (gym_id, at desc);

create table job_runs (
  gym_id    text not null references gyms(id),
  job       text not null,
  run_date  date not null,
  at        timestamptz not null default now(),
  result    jsonb,
  primary key (gym_id, job, run_date)
);

create table counters (
  gym_id  text not null references gyms(id),
  name    text not null,
  value   integer not null default 0,
  primary key (gym_id, name)
);
