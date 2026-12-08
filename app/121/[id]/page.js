import Link from "next/link";
import { notFound } from "next/navigation";
import { getMembers } from "@/lib/store";
import { getOneToOne, dateText, STAGES } from "@/lib/oneToOnes";
import { peopleOf } from "@/lib/oneToOnePeople";
import { SingleReview } from "../OneToOneBoard";

// 후기 한 건 — 카톡에 링크를 붙이면 제목·첫 사진이 미리보기로 뜬다
export const revalidate = 60;

export async function generateMetadata({ params }) {
  const { id } = await params;
  const r = await getOneToOne(id);
  if (!r) return { title: "121 후기 · BNI 토파즈 챕터" };
  const stage = STAGES.find((s) => s.id === r.stage);
  const title = `🤝 ${r.writer} ↔ ${r.partner} 121 후기`;
  const description = `${dateText(r.met_on)} · ${r.stage} ${stage?.label ?? ""} · ${r.business}`.slice(0, 120);
  return {
    title: `${title} · BNI 토파즈 챕터`,
    description,
    openGraph: { title, description, images: r.photos?.[0]?.url ? [r.photos[0].url] : ["/brand/topaz-main.png"] },
  };
}

export default async function OneToOneOne({ params }) {
  const { id } = await params;
  const [r, members] = await Promise.all([getOneToOne(id), getMembers()]);
  if (!r) notFound();
  return (
    <main className="wrap post-wrap">
      <Link href="/121" className="post-back">← 121 후기 전체</Link>
      <div className="oto-list oto-single">
        <SingleReview r={r} people={peopleOf(members)} />
      </div>
      <p style={{ textAlign: "center", paddingBottom: 48 }}>
        <Link href="/121" className="btn btn-main">🤝 나도 121 후기 남기기</Link>
      </p>
    </main>
  );
}
