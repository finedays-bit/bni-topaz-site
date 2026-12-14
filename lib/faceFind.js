// 인증샷에서 얼굴 찾아 동그란 얼굴 사진 만들기 (브라우저에서 실행, 무료 얼굴 찾기 MediaPipe — 쓸 때 CDN에서 받음)
// 다른 챕터 멤버는 얼굴 사진이 없으니, 121 인증샷에서 상대 얼굴을 골라 쓰게 한다.
// 사진은 어디에도 보내지 않고 휴대폰 안에서 찾는다. 결과는 작은 정사각형 JPEG(머리·어깨가 살짝 보이게).
const VER = "0.10.21";
const LIB = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}/vision_bundle.mjs`;
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}/wasm`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
const OUT = 240;        // 얼굴 사진 한 변(px) — 카드에선 42px로 보이니 화질은 충분
const ZOOM = 2.1;       // 얼굴 상자 대비 잘라낼 크기 (클수록 여유 있게)
const LIFT = 0.12;      // 가운데를 얼굴보다 살짝 아래로 → 머리 위 여백은 적게, 어깨는 조금 보이게

let detP = null;
function getDetector() {
  if (!detP) detP = (async () => {
    // 사이트 조립(번들)에 끼지 않도록 주소로 바로 불러온다
    const { FilesetResolver, FaceDetector } = await new Function("u", "return import(u)")(LIB);
    const files = await FilesetResolver.forVisionTasks(WASM);
    return FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.5,
    });
  })().catch((err) => { detP = null; console.error(err); throw new Error("얼굴 찾기 도구를 받지 못했습니다. 잠시 후 다시 해 주세요."); });
  return detP;
}

async function bitmapOf(url) {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error("사진을 불러오지 못했습니다.");
  return createImageBitmap(await res.blob());
}

// 한 사진에서 얼굴 상자 찾기 (원본 좌표).
// 이 도구는 가까이서 크게 찍힌 얼굴에 맞춰져 있어, 셀카 옆 사람처럼 작은 얼굴은 놓친다
// → 사진 전체로 한 번 + 겹치게 9조각(3×3)으로 나눠 한 번 더 찾고, 같은 얼굴은 하나로 합친다.
function boxesOf(det, bmp) {
  const found = [];
  const run = (sx, sy, sw, sh, minScore) => {
    const s = 640 / Math.max(sw, sh);
    const c = document.createElement("canvas");
    c.width = Math.round(sw * s); c.height = Math.round(sh * s);
    c.getContext("2d").drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
    for (const d of det.detect(c).detections ?? []) {
      const score = d.categories?.[0]?.score ?? 0;
      if (score < minScore) continue;
      const b = d.boundingBox;
      found.push({ x: sx + b.originX / s, y: sy + b.originY / s, w: b.width / s, h: b.height / s, score });
    }
  };
  run(0, 0, bmp.width, bmp.height, 0.5);
  const side = Math.round(Math.min(bmp.width, bmp.height) * 0.6);
  for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 3; gx++)
    run(Math.round((bmp.width - side) * gx / 2), Math.round((bmp.height - side) * gy / 2), side, side, 0.75); // 조각은 더 확실한 것만 (옷 무늬 오인 막기)
  // 가운데가 가까운 상자는 같은 얼굴 → 점수 높은 것 하나만
  const keep = [];
  for (const f of found.sort((a, b) => b.score - a.score)) {
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    if (!keep.some((k) => Math.hypot(k.x + k.w / 2 - cx, k.y + k.h / 2 - cy) < Math.max(k.w, f.w) * 0.5)) keep.push(f);
  }
  return keep;
}

// 사진 여러 장에서 얼굴 후보 찾기 → [{ preview(dataURL), blob, score }] (큰 얼굴 먼저)
export async function findFaces(urls) {
  const det = await getDetector();
  const out = [];
  for (const url of urls) {
    const bmp = await bitmapOf(url);
    for (const f of boxesOf(det, bmp)) {
      const fw = f.w, fh = f.h;
      if (Math.max(fw, fh) < 40) continue; // 너무 작은 얼굴(뒤쪽 사람)은 흐려서 뺀다
      const side = Math.min(Math.max(fw, fh) * ZOOM, bmp.width, bmp.height);
      const cx = f.x + fw / 2, cy = f.y + fh / 2 + fh * LIFT;
      const x = Math.max(0, Math.min(bmp.width - side, cx - side / 2));
      const y = Math.max(0, Math.min(bmp.height - side, cy - side / 2));
      const fc = document.createElement("canvas");
      fc.width = fc.height = OUT;
      const ctx = fc.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bmp, x, y, side, side, 0, 0, OUT, OUT);
      const blob = await new Promise((r) => fc.toBlob(r, "image/jpeg", 0.88));
      if (blob) out.push({ preview: fc.toDataURL("image/jpeg", 0.8), blob, size: side, score: f.score });
    }
  }
  return out.sort((a, b) => b.size - a.size).slice(0, 8);
}
