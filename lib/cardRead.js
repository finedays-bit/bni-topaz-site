// 완성된 이미지 명함에서 글자 읽기 (브라우저에서 실행, 무료 글자 인식 tesseract.js — 쓸 때 CDN에서 받음)
// 토파즈 명함 틀(1240×1754) 기준 — 왼쪽 칸에 업종 띠 → 회사명 → 이름 → … → 연락처(M. T. F. K. E. W. S. A.)
// - 연락처·주소: 왼쪽 칸 전체를 읽어 앞 글자(M. E. A. …)로 나눈다 (작은 글자라 잘 읽힘)
// - 이름·회사명: 글자가 커서 통째로는 잘 못 읽는다 → 줄을 찾아 한 줄씩 작게 줄여 읽는다
// 읽은 값은 틀릴 수 있으니 화면에서 사람이 확인한다. 못 읽은 칸은 빈 값.
const W = 1240, H = 1754;

// 글자 인식 도구는 쓸 때만 브라우저가 받아 온다 (사이트 조립에는 들어가지 않음)
const LIB = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js";
let libP = null, workerP = null;
function getLib() {
  if (!libP) libP = new Promise((ok, fail) => {
    if (window.Tesseract) return ok(window.Tesseract);
    const el = document.createElement("script");
    el.src = LIB;
    el.onload = () => ok(window.Tesseract);
    el.onerror = () => { libP = null; fail(new Error("글자 인식 도구를 받지 못했습니다.")); };
    document.head.append(el);
  });
  return libP;
}
async function getWorker() {
  if (!workerP) workerP = getLib().then((t) => t.createWorker(["kor", "eng"])).catch((err) => { workerP = null; throw err; });
  return workerP;
}

function canvasOf(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  return [c, ctx];
}

// 왼쪽 칸 글에서 연락처 뽑기 — 'M. 010-…' 처럼 앞 글자로 시작하는 줄
export function parseContacts(text) {
  const out = {};
  let last = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([MTFKEWSA])\s?[.,:·]\s*(\S.*)$/);
    if (m) {
      last = m[1];
      if (!out[last]) out[last] = m[2].trim();
      continue;
    }
    // 앞 글자 없는 줄: 휴대폰 아래면 두 번째 휴대폰, 주소 아래면 주소 둘째 줄
    if (last === "M" && /^01\d[-\s.]?\d{3,4}[-\s.]?\d{4}$/.test(line)) out.M2 = line;
    else if (last === "A" && /[가-힣]/.test(line)) { out.A += ` ${line}`; last = ""; }
    else last = "";
  }
  const tidy = (v) => v?.replace(/\s+/g, "") || "";
  const res = {
    phone: tidy(out.M), phone2: tidy(out.M2), email: tidy(out.E),
    T: tidy(out.T), F: tidy(out.F), K: tidy(out.K), W: tidy(out.W), S: tidy(out.S), A: out.A?.trim() || "",
  };
  // 앞 글자를 못 읽었어도 모양으로 찾는다
  if (!res.phone) res.phone = text.match(/01\d-\d{3,4}-\d{4}/)?.[0] ?? "";
  if (!res.email) res.email = text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] ?? "";
  if (res.email && !/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(res.email)) res.email = "";
  return res;
}

// 이름·회사명: 회사명~이름 칸에서 검은 글자 줄을 찾아 한 줄씩 읽는다
async function readBigText(base, worker, PSM) {
  const X0 = 70, Y0 = 295, w = 475, h = 345;   // 줄 찾는 칸 (사진이 들어오지 않는 폭)
  const wide = 570;                             // 긴 회사명은 오른쪽으로 더 나갈 수 있다
  const d = base.getImageData(X0, Y0, wide, h).data;
  const dark = (x, y) => { const i = (y * wide + x) * 4; return Math.max(d[i], d[i + 1], d[i + 2]) < 110; };

  const bands = [];
  let start = -1, gap = 0;
  for (let y = 0; y <= h; y++) {
    let n = 0;
    if (y < h) for (let x = 0; x < w; x++) if (dark(x, y)) n++;
    if (n >= 2) { if (start < 0) start = y; gap = 0; }
    else if (start >= 0 && (++gap > 5 || y === h)) { bands.push([start, y - gap]); start = -1; }
  }
  const big = bands.filter(([a, b]) => b - a >= 55);
  if (!big.length) return {};

  // 줄 안에서 왼쪽부터 글자가 이어지는 데까지 (빈칸이 maxGap 넘으면 끝)
  const span = ([a, b], maxGap, limit) => {
    let l = -1, r = -1, g = 0;
    for (let x = 0; x < limit; x++) {
      let on = false;
      for (let y = a; y <= b && !on; y++) on = dark(x, y);
      if (on) { if (l < 0) l = x; r = x; g = 0; } else if (l >= 0 && ++g > maxGap) break;
    }
    let t = b, bt = a;
    for (let y = a; y <= b; y++) for (let x = l; x <= r; x++) if (dark(x, y)) { if (y < t) t = y; if (y > bt) bt = y; }
    return { l, r, t, b: bt };
  };
  const read = async ({ l, r, t, b }) => {
    if (l < 0 || b - t < 20 || r - l < 20) return "";
    const k = 44 / (b - t + 1);
    const [c, ctx] = canvasOf(Math.round((r - l + 1) * k) + 32, 44 + 32);
    ctx.drawImage(base.canvas, X0 + l, Y0 + t, r - l + 1, b - t + 1, 16, 16, c.width - 32, 44);
    return (await worker.recognize(c)).data.text.trim();
  };

  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  // 큰 줄이 하나뿐이면 회사명인지 이름인지 알 수 없다 → 이름은 비워 둔다 (틀린 이름보다 빈칸이 낫다)
  const company = (await read(span(big[0], 40, wide))).replace(/[?_|~-]+$/, "").trim();
  if (big.length < 2) return { company };
  // 이름: 마지막 큰 줄의 왼쪽 덩어리 (오른쪽 직함은 뺀다)
  const name = (await read(span(big.at(-1), 24, w))).replace(/[^가-힣]/g, "");
  return { name: /^[가-힣]{2,4}$/.test(name) ? name : "", company };
}

// file: 명함 이미지(File·Blob). 돌려주는 값: { name, company, phone, phone2, email, T, F, K, W, S, A }
export async function readCard(file, onProgress) {
  onProgress?.("명함 글자 읽을 준비 중… (처음 한 번은 10~20초)");
  const [{ PSM }, worker, bmp] = await Promise.all([getLib(), getWorker(), createImageBitmap(file)]);
  const [, base] = canvasOf(W, H);
  base.drawImage(bmp, 0, 0, W, H);

  onProgress?.("명함 글자 읽는 중…");
  // 왼쪽 칸 전체 (위 띠 아래) — 2배로 키워 읽는다
  const [left, lctx] = canvasOf(1200, (H - 135) * 2);
  lctx.drawImage(base.canvas, 0, 135, 600, H - 135, 0, 0, 1200, (H - 135) * 2);
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  const { data } = await worker.recognize(left);
  const big = await readBigText(base, worker, PSM).catch(() => ({}));
  return { name: "", company: "", ...parseContacts(data.text), ...big };
}
