-- 121 후기 — 다른 챕터 멤버의 얼굴 사진(인증샷에서 잘라 낸 것). 2026-12-14
-- one-to-one-external.sql 을 먼저 실행한 뒤 SQL Editor 에 붙여 넣고 Run. 여러 번 실행해도 안전.
-- 얼굴 사진은 121 사진 보관함(onetoone) 안 photos/faces/ 에 두고, 주소만 partner_face 칸에 적는다.

alter table public.one_to_ones add column if not exists partner_face text not null default '';
do $$ begin
  alter table public.one_to_ones add constraint one_to_ones_partner_face_len check (char_length(partner_face) <= 400);
exception when duplicate_object then null; end $$;

drop function if exists public.oto_add(text, date, text, text, text, text, text, text, text, text, text, jsonb, boolean, text);
drop function if exists public.oto_edit(bigint, text, date, text, text, text, text, text, text, text, jsonb, boolean, text);

-- 우리 사진 보관함 주소로 시작하는 얼굴 사진만 받는다 (외부 주소는 버림)
create or replace function public.oto_face_ok(p_face text) returns text
  language sql immutable as $$
  select case when coalesce(p_face, '') ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/onetoone/photos/faces/[A-Za-z0-9/_.-]+$'
              then p_face else '' end;
$$;

create or replace function public.oto_add(
  p_pw text, p_met_on date, p_place text, p_writer text, p_writer_field text, p_partner text, p_partner_field text,
  p_stage text, p_business text, p_referral text, p_promise text, p_photos jsonb,
  p_partner_ext boolean default false, p_partner_chapter text default '', p_partner_face text default ''
) returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare v_id bigint; v_ext boolean := coalesce(p_partner_ext, false);
begin
  if coalesce(p_pw, '') !~ '^[0-9]{4,12}$' then raise exception '비밀번호는 숫자 4자리 이상으로 정해 주세요'; end if;
  perform public.oto_check_fields(p_writer, trim(p_partner), p_met_on, p_stage, p_business, p_referral, p_promise, p_photos, v_ext);
  insert into public.one_to_ones (met_on, place, writer, writer_field, partner, partner_field, partner_ext, partner_chapter, partner_face, stage, business, referral, promise, photos)
  values (p_met_on, left(coalesce(p_place, ''), 80), p_writer, left(coalesce(p_writer_field, ''), 80), trim(p_partner), left(coalesce(p_partner_field, ''), 80),
          v_ext, case when v_ext then left(coalesce(trim(p_partner_chapter), ''), 40) else '' end,
          case when v_ext then public.oto_face_ok(p_partner_face) else '' end,
          p_stage, left(p_business, 300), left(p_referral, 1000), left(p_promise, 1000), coalesce(p_photos, '[]'::jsonb))
  returning id into v_id;
  insert into public.one_to_one_keys (review_id, pw_hash) values (v_id, crypt(p_pw, gen_salt('bf')));
  return v_id;
end $$;

create or replace function public.oto_edit(
  p_id bigint, p_pw text, p_met_on date, p_place text, p_partner text, p_partner_field text,
  p_stage text, p_business text, p_referral text, p_promise text, p_photos jsonb,
  p_partner_ext boolean default false, p_partner_chapter text default '', p_partner_face text default ''
) returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare v_writer text; v_ext boolean := coalesce(p_partner_ext, false);
begin
  select writer into v_writer from public.one_to_ones where id = p_id and published;
  if not found then raise exception '후기를 찾지 못했습니다'; end if;
  if not public.oto_pw_ok(p_id, p_pw) then return false; end if;
  perform public.oto_check_fields(v_writer, trim(p_partner), p_met_on, p_stage, p_business, p_referral, p_promise, p_photos, v_ext);
  update public.one_to_ones set
    met_on = p_met_on, place = left(coalesce(p_place, ''), 80), partner = trim(p_partner), partner_field = left(coalesce(p_partner_field, ''), 80),
    partner_ext = v_ext,
    partner_chapter = case when v_ext then left(coalesce(trim(p_partner_chapter), ''), 40) else '' end,
    partner_face = case when v_ext then public.oto_face_ok(p_partner_face) else '' end,
    stage = p_stage, business = left(p_business, 300), referral = left(p_referral, 1000), promise = left(p_promise, 1000),
    photos = coalesce(p_photos, '[]'::jsonb)
  where id = p_id;
  return true;
end $$;

revoke all on function public.oto_add(text, date, text, text, text, text, text, text, text, text, text, jsonb, boolean, text, text) from public;
revoke all on function public.oto_edit(bigint, text, date, text, text, text, text, text, text, text, jsonb, boolean, text, text) from public;
grant execute on function public.oto_add(text, date, text, text, text, text, text, text, text, text, text, jsonb, boolean, text, text) to anon, authenticated;
grant execute on function public.oto_edit(bigint, text, date, text, text, text, text, text, text, text, jsonb, boolean, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
