// 121 후기 읽기 — Supabase one_to_ones 표 (공개된 후기만). 표가 없으면 빈 목록
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const STAGES = [
  { id: "V", label: "아는단계", en: "Visibility" },
  { id: "C", label: "신뢰단계", en: "Credibility" },
  { id: "P", label: "수익단계", en: "Profitability" },
];

export async function getOneToOnes(limit = 200) {
  if (!URL_ || !KEY) return [];
  try {
    const res = await fetch(
      `${URL_}/rest/v1/one_to_ones?select=*&published=eq.true&order=met_on.desc,created_at.desc&limit=${limit}`,
      { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` }, next: { revalidate: 60, tags: ["site", "one2one"] } }
    );
    return res.ok ? res.json() : [];
  } catch {
    return [];
  }
}

// 후기 한 건 (링크로 공유하는 /121/번호 화면)
export async function getOneToOne(id) {
  if (!URL_ || !KEY || !/^\d+$/.test(String(id))) return null;
  try {
    const res = await fetch(
      `${URL_}/rest/v1/one_to_ones?select=*&published=eq.true&id=eq.${id}`,
      { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` }, next: { revalidate: 60, tags: ["site", "one2one"] } }
    );
    return res.ok ? (await res.json())[0] ?? null : null;
  } catch {
    return null;
  }
}

// 2026-12-08 → 2026.12.08 (화)
export function dateText(d) {
  if (!d) return "";
  const [y, m, dd] = d.split("-").map(Number);
  return `${y}.${String(m).padStart(2, "0")}.${String(dd).padStart(2, "0")} (${"일월화수목금토"[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]})`;
}
