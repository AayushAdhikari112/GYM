-- QR membership card: each member gets a private card code (shown as a QR code).
-- It is separate from the guessable member code (FG-1001) and can be reissued when a card is lost.
alter table members add column if not exists card_code text;
update members set card_code = upper(substr(md5(random()::text || id || clock_timestamp()::text), 1, 12)) where card_code is null;
alter table members alter column card_code set default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 12));
alter table members alter column card_code set not null;
create unique index if not exists members_card_code on members (card_code);
