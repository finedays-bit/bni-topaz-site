// 121 후기 화면에 쓰는 멤버 목록 (이름·업종·얼굴 사진) — 서버에서만
import { existsSync } from "node:fs";
import { join } from "node:path";

const hasFace = (name) => existsSync(join(process.cwd(), "public", "faces", `${name}.jpg`));

export const peopleOf = (members) =>
  members
    .map((m) => ({
      name: m.name,
      field: m.specialty || m.company || "",
      face: m.face || (hasFace(m.name) ? `/faces/${encodeURIComponent(m.name)}.jpg` : null),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
