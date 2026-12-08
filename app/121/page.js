import { getMembers } from "@/lib/store";
import { getOneToOnes } from "@/lib/oneToOnes";
import { peopleOf } from "@/lib/oneToOnePeople";
import OneToOneBoard from "./OneToOneBoard";

export const revalidate = 60;
export const metadata = {
  title: "121 후기 · BNI 토파즈 챕터",
  description: "BNI 토파즈 챕터 멤버들이 나눈 원투원(121) 미팅 후기 — 서로의 비즈니스와 찾는 고객을 알아 가는 시간",
};

export default async function OneToOnePage() {
  const [members, reviews] = await Promise.all([getMembers(), getOneToOnes()]);
  return (
    <main className="wrap">
      <div className="page-head">
        <p className="eyebrow">One to One</p>
        <h1>121 후기</h1>
        <p className="muted">한 시간의 원투원이 리퍼럴이 됩니다. 만나고 나눈 이야기를 바로 남겨 주세요.</p>
      </div>
      <OneToOneBoard people={peopleOf(members)} initial={reviews} />
    </main>
  );
}
