import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { getMembers } from "@/lib/store";

// 121 후기 — 쓰기(POST) · 비밀번호 확인(POST {check}) · 고치기(PATCH)
// 로그인은 없고, 쓸 때 정한 비밀번호(숫자 4자리 이상)로 쓴 멤버만 고친다.
// 실제 검사(멤버 여부·비밀번호·잠금)는 DB 함수(one-to-one-edit.sql)에서 한 번 더 한다.
const clean = (s, max) => String(s ?? "").trim().slice(0, max);
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const fail = (error, status = 400) => NextResponse.json({ error }, { status });

async function rpc(fn, args) {
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const data = await res.json().catch(() => null);
  if (res.ok) return { data };
  // DB 함수가 낸 우리말 안내는 그대로 보여 주고, 그 밖의 오류는 감춘다
  const msg = data?.message ?? "";
  console.error(`121 ${fn} 실패:`, res.status, msg);
  return { error: data?.code === "P0001" && /[가-힣]/.test(msg) ? msg : "저장하지 못했습니다. 잠시 후 다시 시도해 주세요." };
}

// 화면에서 받은 값 → DB 함수에 넘길 값 (업종은 멤버 목록에서 채움)
async function fields(body) {
  const byName = new Map((await getMembers()).map((m) => [m.name, m]));
  const field = (m) => clean(m?.specialty || m?.company, 80);
  const writer = byName.get(clean(body.writer, 40));
  // 상대: 멤버 목록에서 고르거나, 다른 챕터 멤버면 직접 입력(이름·챕터·업종)
  const ext = body.partnerExt === true;
  const partner = ext
    ? (clean(body.partner, 40) ? { name: clean(body.partner, 40), specialty: clean(body.partnerField, 80) } : null)
    : byName.get(clean(body.partner, 40));
  const photoBase = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/onetoone/photos/`;
  const photos = (Array.isArray(body.photos) ? body.photos : [])
    .filter((p) => typeof p?.url === "string" && p.url.startsWith(photoBase) && typeof p?.path === "string")
    .slice(0, 6)
    .map((p) => ({ url: p.url, path: p.path }));
  const v = {
    p_met_on: /^\d{4}-\d{2}-\d{2}$/.test(body.metOn) && body.metOn <= today() ? body.metOn : null,
    p_place: clean(body.place, 80),
    p_partner: partner?.name ?? null,
    p_partner_field: field(partner),
    p_partner_ext: ext,
    p_partner_chapter: ext ? clean(body.partnerChapter, 40) : "",
    // 다른 챕터 멤버 얼굴(인증샷에서 잘라 낸 것) — 우리 보관함 주소만
    p_partner_face: ext && typeof body.partnerFace === "string" && body.partnerFace.startsWith(`${photoBase}faces/`) ? body.partnerFace.slice(0, 400) : "",
    p_stage: ["V", "C", "P"].includes(body.stage) ? body.stage : null,
    p_business: clean(body.business, 300),
    p_referral: clean(body.referral, 1000),
    p_promise: clean(body.promise, 1000),
    p_photos: photos,
  };
  if (!v.p_partner) return { error: ext ? "상대 멤버 이름을 적어 주세요." : "상대 멤버를 멤버 목록에서 골라 주세요." };
  if (!v.p_met_on) return { error: "일시를 달력에서 골라 주세요. (오늘 이후 날짜는 고를 수 없어요)" };
  if (!v.p_stage) return { error: "단계(V·C·P)를 골라 주세요." };
  if (!v.p_business || !v.p_referral || !v.p_promise) return { error: "후기 3·4·5번을 모두 채워 주세요." };
  return { v, writer };
}

const pwOf = (body) => clean(body.password, 12);
const refresh = () => { revalidateTag("one2one"); revalidatePath("/121"); };

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return fail("잘못된 요청입니다."); }
  if (body.website) return NextResponse.json({ ok: true }); // 자동 등록 프로그램이 채우는 숨은 칸

  // 고치기 전에 비밀번호만 먼저 확인
  if (body.check) {
    const id = Number(body.check);
    if (!Number.isInteger(id) || id < 1) return fail("잘못된 요청입니다.");
    const { data, error } = await rpc("oto_pw_ok", { p_id: id, p_pw: pwOf(body) });
    if (error) return fail(error);
    return data ? NextResponse.json({ ok: true }) : fail("비밀번호가 맞지 않습니다.", 403);
  }

  const pw = pwOf(body);
  if (!/^\d{4,12}$/.test(pw)) return fail("비밀번호는 숫자 4자리 이상으로 정해 주세요.");
  const { v, writer, error: bad } = await fields(body);
  if (bad) return fail(bad);
  if (!writer) return fail("'나'를 멤버 목록에서 골라 주세요.");
  if (writer.name === v.p_partner) return fail("나와 상대 멤버가 같습니다.");

  const { data: id, error } = await rpc("oto_add", {
    ...v, p_pw: pw, p_writer: writer.name, p_writer_field: clean(writer.specialty || writer.company, 80),
  });
  if (error) return fail(error, 500);
  refresh();
  return NextResponse.json({ ok: true, id });
}

export async function PATCH(request) {
  let body;
  try { body = await request.json(); } catch { return fail("잘못된 요청입니다."); }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) return fail("잘못된 요청입니다.");
  const { v, error: bad } = await fields(body);
  if (bad) return fail(bad);

  const { data: ok, error } = await rpc("oto_edit", { ...v, p_id: id, p_pw: pwOf(body) });
  if (error) return fail(error);
  if (!ok) return fail("비밀번호가 맞지 않습니다.", 403);
  refresh();
  return NextResponse.json({ ok: true });
}
