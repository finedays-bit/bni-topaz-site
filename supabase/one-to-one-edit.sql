-- 121 후기 비밀번호 — 쓸 때 정한 비밀번호(숫자 4자리 이상)로 쓴 멤버가 나중에 직접 고친다.
-- one-to-one.sql 을 먼저 실행한 뒤 SQL Editor 에 붙여 넣고 Run. 여러 번 실행해도 안전.
-- 비밀번호는 뒤섞은 값(bcrypt)으로만, 아무도 읽을 수 없는 별도 표에 보관한다.
-- 5번 틀리면 10분 동안 잠근다 (숫자 4자리를 하나씩 대입해 보는 것 막기).
-- 삭제는 지금처럼 '활동 게시판' 권한이 있는 관리자만.

create table if not exists public.one_to_one_keys (
  review_id  bigint primary key references public.one_to_ones(id) on delete cascade,
  pw_hash    text not null,
  fails      int not null default 0,
  locked_at  timestamptz
);
alter table public.one_to_one_keys enable row level security;   -- 규칙이 하나도 없으니 사이트에서는 아무도 못 읽고 못 씀

-- 이제 후기는 아래 함수로만 쓴다 (비밀번호 없이 바로 넣는 길 닫기)
drop policy if exists "멤버 이름으로 누구나 쓰기" on public.one_to_ones;

-- 공통 검사
create or replace function public.oto_check_fields(
  p_writer text, p_partner text, p_met_on date, p_stage text, p_business text, p_referral text, p_promise text, p_photos jsonb
) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_writer is null or p_partner is null or p_writer = p_partner then raise exception '진행 멤버 두 분을 골라 주세요'; end if;
  if not public.is_active_member(p_writer) or not public.is_active_member(p_partner) then raise exception '지금 챕터 멤버만 후기를 남길 수 있습니다'; end if;
  if p_met_on is null or p_met_on < date '2020-01-01' or p_met_on > (now() at time zone 'Asia/Seoul')::date + 1 then raise exception '일시를 확인해 주세요'; end if;
  if p_stage not in ('V', 'C', 'P') then raise exception '단계(V·C·P)를 골라 주세요'; end if;
  if coalesce(p_business, '') = '' or coalesce(p_referral, '') = '' or coalesce(p_promise, '') = '' then raise exception '후기 3·4·5번을 모두 채워 주세요'; end if;
  if jsonb_typeof(coalesce(p_photos, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_photos, '[]'::jsonb)) > 6 then raise exception '사진은 6장까지입니다'; end if;
end $$;

-- 쓰기: 후기 + 비밀번호를 한 번에
create or replace function public.oto_add(
  p_pw text, p_met_on date, p_place text, p_writer text, p_writer_field text, p_partner text, p_partner_field text,
  p_stage text, p_business text, p_referral text, p_promise text, p_photos jsonb
) returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare v_id bigint;
begin
  if coalesce(p_pw, '') !~ '^[0-9]{4,12}$' then raise exception '비밀번호는 숫자 4자리 이상으로 정해 주세요'; end if;
  perform public.oto_check_fields(p_writer, p_partner, p_met_on, p_stage, p_business, p_referral, p_promise, p_photos);
  insert into public.one_to_ones (met_on, place, writer, writer_field, partner, partner_field, stage, business, referral, promise, photos)
  values (p_met_on, left(coalesce(p_place, ''), 80), p_writer, left(coalesce(p_writer_field, ''), 80), p_partner, left(coalesce(p_partner_field, ''), 80),
          p_stage, left(p_business, 300), left(p_referral, 1000), left(p_promise, 1000), coalesce(p_photos, '[]'::jsonb))
  returning id into v_id;
  insert into public.one_to_one_keys (review_id, pw_hash) values (v_id, crypt(p_pw, gen_salt('bf')));
  return v_id;
end $$;

-- 비밀번호 확인 (틀리면 횟수 올리고, 5번 넘게 틀리면 10분 잠금). 맞으면 true
create or replace function public.oto_pw_ok(p_id bigint, p_pw text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare k public.one_to_one_keys;
begin
  select * into k from public.one_to_one_keys where review_id = p_id for update;
  if not found then raise exception '이 후기는 비밀번호가 없어 관리자만 고칠 수 있습니다'; end if;
  if k.fails >= 5 and k.locked_at > now() - interval '10 minutes' then raise exception '비밀번호를 여러 번 틀렸습니다. 10분 뒤에 다시 해 주세요'; end if;
  if k.pw_hash = crypt(coalesce(p_pw, ''), k.pw_hash) then
    update public.one_to_one_keys set fails = 0, locked_at = null where review_id = p_id;
    return true;
  end if;
  update public.one_to_one_keys
     set fails = case when k.locked_at is not null and k.locked_at <= now() - interval '10 minutes' then 1 else k.fails + 1 end,
         locked_at = now()
   where review_id = p_id;
  return false;
end $$;

-- 고치기: 비밀번호가 맞을 때만. '나(쓴 사람)'는 바꿀 수 없다
create or replace function public.oto_edit(
  p_id bigint, p_pw text, p_met_on date, p_place text, p_partner text, p_partner_field text,
  p_stage text, p_business text, p_referral text, p_promise text, p_photos jsonb
) returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare v_writer text;
begin
  select writer into v_writer from public.one_to_ones where id = p_id and published;
  if not found then raise exception '후기를 찾지 못했습니다'; end if;
  if not public.oto_pw_ok(p_id, p_pw) then return false; end if;
  perform public.oto_check_fields(v_writer, p_partner, p_met_on, p_stage, p_business, p_referral, p_promise, p_photos);
  update public.one_to_ones set
    met_on = p_met_on, place = left(coalesce(p_place, ''), 80), partner = p_partner, partner_field = left(coalesce(p_partner_field, ''), 80),
    stage = p_stage, business = left(p_business, 300), referral = left(p_referral, 1000), promise = left(p_promise, 1000),
    photos = coalesce(p_photos, '[]'::jsonb)
  where id = p_id;
  return true;
end $$;

-- 사이트(로그인 안 한 사람)에서 부를 수 있는 건 쓰기·확인·고치기 셋뿐
revoke all on function public.oto_check_fields(text, text, date, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.oto_add(text, date, text, text, text, text, text, text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.oto_pw_ok(bigint, text) to anon, authenticated;
grant execute on function public.oto_edit(bigint, text, date, text, text, text, text, text, text, text, jsonb) to anon, authenticated;
