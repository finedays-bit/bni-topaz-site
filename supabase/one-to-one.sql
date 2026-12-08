-- 121 후기 (멤버끼리 원투원 미팅 후기). admin-perms.sql 을 먼저 실행한 뒤 SQL Editor 에 붙여 넣고 Run. 여러 번 실행해도 안전.
-- 쓰기는 로그인 없이 누구나 — 단, 두 사람 모두 지금 활동 중인 챕터 멤버여야 저장된다.
-- 보기는 누구나, 지우기·숨기기는 '활동 게시판(activity)' 권한이 있는 관리자만.

create table if not exists public.one_to_ones (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  met_on        date not null,                                         -- 일시
  place         text not null default '' check (char_length(place) <= 80),   -- 장소 또는 Zoom
  writer        text not null,                                         -- 나 (멤버 이름)
  writer_field  text not null default '' check (char_length(writer_field) <= 80),  -- 쓴 시점의 업종
  partner       text not null,                                         -- 상대 멤버 이름
  partner_field text not null default '' check (char_length(partner_field) <= 80),
  stage         text not null check (stage in ('V', 'C', 'P')),        -- V 아는단계 · C 신뢰단계 · P 수익단계
  business      text not null check (char_length(business) between 1 and 300),   -- 3. 핵심 비즈니스 이해
  referral      text not null check (char_length(referral) between 1 and 1000),  -- 4. 찾는 이상적인 리퍼럴
  promise       text not null check (char_length(promise) between 1 and 1000),   -- 5. 향후 협업 / 실행 약속
  photos        jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 6),  -- [{url, path}]
  published     boolean not null default true
);

create index if not exists one_to_ones_met_on on public.one_to_ones (met_on desc, created_at desc);

alter table public.one_to_ones enable row level security;

-- 지금 활동 중인 멤버 이름인지 (리더십팀 전용 인원 제외)
create or replace function public.is_active_member(n text) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where name = n and active and not leader_only);
$$;

drop policy if exists "공개 후기는 누구나 보기" on public.one_to_ones;
create policy "공개 후기는 누구나 보기" on public.one_to_ones for select using (published or public.has_perm('activity'));

drop policy if exists "멤버 이름으로 누구나 쓰기" on public.one_to_ones;
create policy "멤버 이름으로 누구나 쓰기" on public.one_to_ones for insert with check (
  published
  and writer <> partner
  and public.is_active_member(writer)
  and public.is_active_member(partner)
  and met_on between date '2020-01-01' and (now() at time zone 'Asia/Seoul')::date + 1
);

drop policy if exists "관리자만 후기 고치기" on public.one_to_ones;
create policy "관리자만 후기 고치기" on public.one_to_ones for update using (public.has_perm('activity')) with check (public.has_perm('activity'));
drop policy if exists "관리자만 후기 지우기" on public.one_to_ones;
create policy "관리자만 후기 지우기" on public.one_to_ones for delete using (public.has_perm('activity'));

-- 사진 보관함: 누구나 보기·올리기(그림 파일만, 한 장 10MB까지), 지우기는 관리자만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('onetoone', 'onetoone', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "누구나 121 사진 올리기" on storage.objects;
create policy "누구나 121 사진 올리기" on storage.objects for insert with check (bucket_id = 'onetoone' and name like 'photos/%');
drop policy if exists "관리자만 121 사진 지우기" on storage.objects;
create policy "관리자만 121 사진 지우기" on storage.objects for delete using (bucket_id = 'onetoone' and public.has_perm('activity'));
