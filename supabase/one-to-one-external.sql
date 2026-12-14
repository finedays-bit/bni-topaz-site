-- 121 후기 — 다른 챕터(외부) 멤버와 한 121도 남기기. 2026-12-14
-- one-to-one-edit.sql 을 먼저 실행한 뒤 SQL Editor 에 붙여 넣고 Run. 여러 번 실행해도 안전.
-- '나(쓴 사람)'는 지금처럼 토파즈 멤버만. '상대'는 목록에서 고르거나 직접 입력(이름·챕터·업종).
-- 외부 멤버 표시(partner_ext)를 따로 두어, 이름이 우리 멤버와 같아도 얼굴 사진을 섞지 않는다.

alter table public.one_to_ones add column if not exists partner_ext boolean not null default false;
alter table public.one_to_ones add column if not exists partner_chapter text not null default '';
do $$ begin
  alter table public.one_to_ones add constraint one_to_ones_partner_chapter_len check (char_length(partner_chapter) <= 40);
exception when duplicate_object then null; end $$;

-- 옛 함수(외부 멤버 칸이 없는 것)는 지우고 새로 만든다. 새 칸은 기본값이 있어 옛 화면에서 불러도 그대로 작동.
drop function if exists public.oto_check_fields(text, text, date, text, text, text, text, jsonb);
drop function if exists public.oto_add(text, date, text, text, text, text, text, text, text, text, text, jsonb);
drop function if exists public.oto_edit(bigint, text, date, text, text, text, text, text, text, text, jsonb);

-- 공통 검사
create or replace function public.oto_check_fields(
  p_writer text, p_partner text, p_met_on date, p_stage text, p_business text, p_referral text, p_promise text, p_photos jsonb,
  p_partner_ext boolean default false
) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(trim(p_writer), '') = '' or coalesce(trim(p_partner), '') = '' or p_writer = p_partner then raise exception '진행 멤버 두 분을 골라 주세요'; end if;
  if not public.is_active_member(p_writer) then raise exception '''나''는 지금 토파즈 멤버만 고를 수 있습니다'; end if;
  if coalesce(p_partner_ext, false) then
    if char_length(p_partner) > 40 then raise exception '상대 멤버 이름이 너무 깁니다'; end if;
  elsif not public.is_active_member(p_partner) then
    raise exception '상대 멤버를 목록에서 고르거나, 다른 챕터 멤버면 직접 입력해 주세요';
  end if;
  if p_met_on is null or p_met_on < date '2020-01-01' or p_met_on > (now() at time zone 'Asia/Seoul')::date + 1 then raise exception '일시를 확인해 주세요'; end if;
  if p_stage not in ('V', 'C', 'P') then raise exception '단계(V·C·P)를 골라 주세요'; end if;
  if coalesce(p_business, '') = '' or coalesce(p_referral, '') = '' or coalesce(p_promise, '') = '' then raise exception '후기 3·4·5번을 모두 채워 주세요'; end if;
  if jsonb_typeof(coalesce(p_photos, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_photos, '[]'::jsonb)) > 6 then raise exception '사진은 6장까지입니다'; end if;
end $$;

-- 쓰기: 후기 + 비밀번호를 한 번에
create or replace function public.oto_add(
  p_pw text, p_met_on date, p_place text, p_writer text, p_writer_field text, p_partner text, p_partner_field text,
  p_stage text, p_business text, p_referral text, p_promise text, p_photos jsonb,
  p_partner_ext boolean default false, p_partner_chapter text default ''
) returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare v_id bigint;
begin
  if coalesce(p_pw, '') !~ '^[0-9]{4,12}$' then raise exception '비밀번호는 숫자 4자리 이상으로 정해 주세요'; end if;
  perform public.oto_check_fields(p_writer, trim(p_partner), p_met_on, p_stage, p_business, p_referral, p_promise, p_photos, p_partner_ext);
  insert into public.one_to_ones (met_on, place, writer, writer_field, partner, partner_field, partner_ext, partner_chapter, stage, business, referral, promise, photos)
  values (p_met_on, left(coalesce(p_place, ''), 80), p_writer, left(coalesce(p_writer_field, ''), 80), trim(p_partner), left(coalesce(p_partner_field, ''), 80),
          coalesce(p_partner_ext, false), case when coalesce(p_partner_ext, false) then left(coalesce(trim(p_partner_chapter), ''), 40) else '' end,
          p_stage, left(p_business, 300), left(p_referral, 1000), left(p_promise, 1000), coalesce(p_photos, '[]'::jsonb))
  returning id into v_id;
  insert into public.one_to_one_keys (review_id, pw_hash) values (v_id, crypt(p_pw, gen_salt('bf')));
  return v_id;
end $$;

-- 고치기: 비밀번호가 맞을 때만. '나(쓴 사람)'는 바꿀 수 없다
create or replace function public.oto_edit(
  p_id bigint, p_pw text, p_met_on date, p_place text, p_partner text, p_partner_field text,
  p_stage text, p_business text, p_referral text, p_promise text, p_photos jsonb,
  p_partner_ext boolean default false, p_partner_chapter text default ''
) returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare v_writer text;
begin
  select writer into v_writer from public.one_to_ones where id = p_id and published;
  if not found then raise exception '후기를 찾지 못했습니다'; end if;
  if not public.oto_pw_ok(p_id, p_pw) then return false; end if;
  perform public.oto_check_fields(v_writer, trim(p_partner), p_met_on, p_stage, p_business, p_referral, p_promise, p_photos, p_partner_ext);
  update public.one_to_ones set
    met_on = p_met_on, place = left(coalesce(p_place, ''), 80), partner = trim(p_partner), partner_field = left(coalesce(p_partner_field, ''), 80),
    partner_ext = coalesce(p_partner_ext, false),
    partner_chapter = case when coalesce(p_partner_ext, false) then left(coalesce(trim(p_partner_chapter), ''), 40) else '' end,
    stage = p_stage, business = left(p_business, 300), referral = left(p_referral, 1000), promise = left(p_promise, 1000),
    photos = coalesce(p_photos, '[]'::jsonb)
  where id = p_id;
  return true;
end $$;

revoke all on function public.oto_check_fields(text, text, date, text, text, text, text, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.oto_add(text, date, text, text, text, text, text, text, text, text, text, jsonb, boolean, text) from public;
revoke all on function public.oto_edit(bigint, text, date, text, text, text, text, text, text, text, jsonb, boolean, text) from public;
grant execute on function public.oto_add(text, date, text, text, text, text, text, text, text, text, text, jsonb, boolean, text) to anon, authenticated;
grant execute on function public.oto_edit(bigint, text, date, text, text, text, text, text, text, text, jsonb, boolean, text) to anon, authenticated;

-- 사이트가 새 함수를 바로 알아보게
notify pgrst, 'reload schema';
