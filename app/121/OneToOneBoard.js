"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { STAGES, dateText } from "@/lib/oneToOnes";
import PhotoSlider from "../activity/PhotoSlider";

const BUCKET = "onetoone";
const MAX_PHOTOS = 6;
const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const OTHER = "__other__";
const PROMISE_CHIPS =["소개 연결", "비지터 추천", "BNI Connect 등록", "다음 121 약속"];

// 사진은 올리기 전에 긴 변 1600px JPEG로 줄인다 (휴대폰 원본 10MB → 0.5MB 안팎)
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (blob) return blob;
  } catch {}
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  throw new Error(`'${file.name}' 사진 형식을 읽지 못했습니다. JPG·PNG 사진으로 올려 주세요.`);
}

async function upload(file) {
  const blob = await shrink(file);
  const type = blob.type || "image/jpeg";
  const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const sb = supabaseBrowser();
  const path = `photos/${todayKST().slice(0, 7)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
  if (error) throw new Error("사진을 올리지 못했습니다. 잠시 후 다시 시도해 주세요.");
  return { url: sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, path };
}

// 인증샷에서 잘라 낸 얼굴 사진 올리기 (photos/faces/…)
async function uploadFace(blob) {
  const sb = supabaseBrowser();
  const path = `photos/faces/${todayKST().slice(0, 7)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("얼굴 사진을 올리지 못했습니다. 잠시 후 다시 시도해 주세요.");
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// 다른 챕터(외부) 멤버: 인증샷에서 고른 얼굴이 있으면 얼굴 + 작은 BNI 배지, 없으면 BNI 로고
function Person({ p, name, field, ext = false, chapter = "", face = "" }) {
  return (
    <div className="oto-person">
      {ext ? (face
        ? <span className="oto-extpic"><img src={face} alt="" loading="lazy" /><img className="oto-extbadge" src="/brand/bni-logo.png" alt="BNI" /></span>
        : <span className="oto-extface"><img src="/brand/bni-logo.png" alt="BNI" /></span>)
        : p?.face ? <img src={p.face} alt="" loading="lazy" /> : <span className="oto-noface">{name?.[0]}</span>}
      <div><b>{name}</b><small>{ext ? [chapter || "타 챕터", field].filter(Boolean).join(" · ") : field}</small></div>
    </div>
  );
}

function ReviewCard({ r, people, onSaved }) {
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState(""); // "" | "pw" | "edit"
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const stage = STAGES.find((s) => s.id === r.stage);
  const find = (n) => people.find((p) => p.name === n);
  async function copy() {
    const url = `${location.origin}/121/${r.id}`;
    try { await navigator.clipboard.writeText(url); }
    catch { window.prompt("아래 주소를 길게 눌러 복사해 주세요", url); return; }
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  }
  async function checkPw(e) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/121", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ check: r.id, password: pw }) });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "확인하지 못했습니다.");
      setMode("edit");
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  function close() { setMode(""); setPw(""); setErr(""); }

  if (mode === "edit") {
    return (
      <article className="oto-card">
        <div className="oto-write-head">
          <h2>후기 고치기</h2>
          <button type="button" className="oto-close" onClick={close}>그만두기</button>
        </div>
        <WriteForm people={people} edit={r} editPw={pw} onDone={(x) => { close(); onSaved(x); }} />
      </article>
    );
  }
  return (
    <article className="oto-card" id={`r${r.id}`}>
      <header className="oto-head">
        <div className="oto-pair">
          <Person p={find(r.writer)} name={r.writer} field={r.writer_field} />
          <span className="oto-shake" aria-label="와">🤝</span>
          <Person p={r.partner_ext ? null : find(r.partner)} name={r.partner} field={r.partner_field} ext={!!r.partner_ext} chapter={r.partner_chapter} face={r.partner_face} />
        </div>
        <span className={`oto-stage oto-stage-${r.stage}`} title={stage?.en}>{r.stage} <small>{stage?.label}</small></span>
      </header>
      <p className="oto-meta">📅 {dateText(r.met_on)}{r.place ? <> · 📍 {r.place}</> : null}</p>
      {r.photos?.length ? <PhotoSlider photos={r.photos} alt={`${r.writer}·${r.partner} 121`} interval={4000} /> : null}
      <dl className="oto-body">
        <dt>핵심 비즈니스 이해</dt><dd>{r.business}</dd>
        <dt>찾는 이상적인 리퍼럴</dt><dd>{r.referral}</dd>
        <dt>향후 협업 · 실행 약속</dt><dd>{r.promise}</dd>
      </dl>
      {mode === "pw" ? (
        <form className="oto-pw" onSubmit={checkPw}>
          <label>{r.writer} 님이 쓸 때 정한 비밀번호
            <span className="oto-inline">
              <input type="password" inputMode="numeric" autoComplete="off" required autoFocus value={pw}
                onChange={(e) => setPw(e.target.value.replace(/\D/g, "").slice(0, 12))} placeholder="숫자 4자리 이상" />
              <button type="submit" className="btn btn-main" disabled={busy || pw.length < 4}>{busy ? "확인 중…" : "확인"}</button>
            </span>
          </label>
          {err && <p className="oto-err">{err}</p>}
          <p className="oto-hint">비밀번호를 잊으셨으면 리더십팀에 수정을 부탁해 주세요. <button type="button" className="oto-close" onClick={close}>닫기</button></p>
        </form>
      ) : (
        <div className="oto-actions">
          {typeof r.id === "number" && <button type="button" className="oto-copy" onClick={() => setMode("pw")}>수정</button>}
          {typeof r.id === "number" && <button type="button" className="oto-copy" onClick={copy}>{copied ? "링크 복사했어요 ✓" : "🔗 링크 복사"}</button>}
        </div>
      )}
    </article>
  );
}

function WriteForm({ people, onDone, edit = null, editPw = "" }) {
  const [writer, setWriter] = useState(edit?.writer ?? "");
  const [partner, setPartner] = useState(edit?.partner_ext ? OTHER : edit?.partner ?? "");
  // 다른 챕터 멤버 직접 입력 (초대장의 '그 외 멤버'와 같은 방식)
  const [extName, setExtName] = useState(edit?.partner_ext ? edit.partner : "");
  const [extChapter, setExtChapter] = useState(edit?.partner_ext ? edit.partner_chapter ?? "" : "");
  const [extField, setExtField] = useState(edit?.partner_ext ? edit.partner_field ?? "" : "");
  const ext = partner === OTHER;
  // 상대 얼굴 (다른 챕터 멤버만): 이미 저장된 주소 또는 새로 고른 얼굴
  const [face, setFace] = useState(edit?.partner_ext ? edit.partner_face ?? "" : ""); // 저장된 주소
  const [pick, setPick] = useState(null);        // 새로 고른 얼굴 { preview, blob }
  const [cands, setCands] = useState(null);      // 찾은 얼굴 후보들
  const [finding, setFinding] = useState(false);
  const [consent, setConsent] = useState(false);

  async function findFace() {
    setFinding(true); setErr(""); setCands(null);
    try {
      const { findFaces } = await import("@/lib/faceFind");
      const found = await findFaces(photos.map((p) => p.url));
      setCands(found);
      if (found.length === 1) setPick(found[0]);
    } catch (x) { setErr(x.message); }
    setFinding(false);
  }
  const [stage, setStage] = useState(edit?.stage ?? "");
  const [place, setPlace] = useState(edit?.place ?? "");
  const [promise, setPromise] = useState(edit?.promise ?? "");
  const [photos, setPhotos] = useState(edit?.photos ?? []); // [{url, path}]
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(""); // "" | "photo" | "send"
  const [err, setErr] = useState("");

  async function addPhotos(e) {
    const files = [...e.target.files].slice(0, MAX_PHOTOS - photos.length);
    e.target.value = "";
    if (!files.length) return;
    setBusy("photo"); setErr("");
    try {
      for (const f of files) { const u = await upload(f); setPhotos((ps) => [...ps, u]); }
    } catch (x) { setErr(x.message); }
    setBusy("");
  }

  function addChip(c) {
    setPromise((t) => (t.includes(c) ? t : t ? `${t}, ${c}` : c));
  }

  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy("send"); setErr("");
    try {
      if (ext && pick && !consent) throw new Error("상대 대표님 얼굴 사진을 쓰려면 사용 동의 칸에 체크해 주세요.");
      const partnerFace = ext ? (pick ? await uploadFace(pick.blob) : face) : "";
      const res = await fetch("/api/121", {
        method: edit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: edit?.id, password: edit ? editPw : pw,
          metOn: f.get("metOn"), place, writer, stage,
          partner: ext ? extName.trim() : partner, partnerExt: ext, partnerChapter: extChapter.trim(), partnerField: extField.trim(), partnerFace,
          business: f.get("business"), referral: f.get("referral"), promise,
          photos, website: f.get("website"),
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "저장하지 못했습니다.");
      const wp = people.find((p) => p.name === writer), pp = people.find((p) => p.name === partner);
      onDone({
        ...edit,
        id: edit ? edit.id : typeof data.id === "number" ? data.id : `new-${Date.now()}`,
        met_on: f.get("metOn"), place, writer, writer_field: edit ? edit.writer_field : wp?.field ?? "",
        partner: ext ? extName.trim() : partner, partner_field: ext ? extField.trim() : pp?.field ?? "",
        partner_ext: ext, partner_chapter: ext ? extChapter.trim() : "", partner_face: partnerFace, stage,
        business: String(f.get("business")).trim(), referral: String(f.get("referral")).trim(), promise: promise.trim(), photos,
      });
    } catch (x) { setErr(x.message); setBusy(""); }
  }

  const opts = (except) => people.filter((p) => p.name !== except).map((p) => (
    <option key={p.name} value={p.name}>{p.name}{p.field ? ` · ${p.field}` : ""}</option>
  ));

  return (
    <form className="oto-form" onSubmit={submit}>
      {!edit && (
        <div className="oto-public oto-howto">
          <b>처음이세요? 이렇게 쓰시면 돼요</b>
          <ol>
            <li><b>나</b>와 <b>상대 멤버</b>를 고르세요. 다른 챕터 분이면 목록 맨 아래 <b>「다른 챕터 멤버 (직접 입력)」</b></li>
            <li>인증샷을 올리고, 다른 챕터 분이면 <b>「사진에서 얼굴 찾기」</b>로 얼굴을 넣을 수 있어요</li>
            <li><b>비밀번호</b>(숫자 4자리 이상)는 나중에 고칠 때 써요. 꼭 기억해 두세요</li>
          </ol>
          <small>이 후기는 누구나 볼 수 있어요. 상대 대표님이 공개를 원치 않는 내용은 빼고 적어 주세요. · <a href="/guide#oto">자세한 방법 →</a></small>
        </div>
      )}

      <div className="oto-row">
        <label>1. 일시 *<input type="date" name="metOn" required defaultValue={edit?.met_on ?? todayKST()} max={todayKST()} /></label>
        <label>장소
          <span className="oto-inline">
            <input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={80} placeholder="예: 동탄 ○○카페" />
            <button type="button" className="oto-chip" aria-pressed={place === "Zoom"} onClick={() => setPlace(place === "Zoom" ? "" : "Zoom")}>Zoom</button>
          </span>
        </label>
      </div>

      <div className="oto-row">
        <label>2. 나 *
          <select required value={writer} onChange={(e) => setWriter(e.target.value)} disabled={!!edit}>
            <option value="">멤버 선택</option>{opts(partner)}
          </select>
        </label>
        <label>상대 멤버 *
          <select required value={partner} onChange={(e) => setPartner(e.target.value)}>
            <option value="">멤버 선택</option>{opts(writer)}
            <option value={OTHER}>다른 챕터 멤버 (직접 입력)</option>
          </select>
        </label>
      </div>

      {ext && (
        <div className="oto-ext">
          <label>상대 이름 *<input required value={extName} onChange={(e) => setExtName(e.target.value)} maxLength={40} placeholder="예: 홍길동" autoFocus={!edit} /></label>
          <label>챕터<input value={extChapter} onChange={(e) => setExtChapter(e.target.value)} maxLength={40} placeholder="예: 하모니챕터" /></label>
          <label>업종<input value={extField} onChange={(e) => setExtField(e.target.value)} maxLength={80} placeholder="예: 세무사" /></label>
        </div>
      )}

      <fieldset className="oto-stages">
        <legend>단계 *</legend>
        {STAGES.map((s) => (
          <button type="button" key={s.id} className={`oto-stage-pick oto-stage-${s.id}`} aria-pressed={stage === s.id} onClick={() => setStage(s.id)}>
            <b>{s.id}</b> {s.label}
          </button>
        ))}
      </fieldset>

      <label>3. 핵심 비즈니스 이해 *
        <input name="business" required maxLength={300} defaultValue={edit?.business} placeholder="상대 대표님의 핵심 상품·서비스 한 줄 요약" />
      </label>
      <label>4. 찾는 이상적인 리퍼럴 (타깃 고객) *
        <textarea name="referral" required maxLength={1000} rows={3} defaultValue={edit?.referral} placeholder="상대 대표님이 이번 주/이번 달에 만나고 싶어 하는 고객층" />
      </label>
      <label>5. 향후 협업 / 실행 약속 *
        <span className="oto-chips">
          {PROMISE_CHIPS.map((c) => <button type="button" key={c} className="oto-chip" onClick={() => addChip(c)}>+ {c}</button>)}
        </span>
        <textarea required value={promise} onChange={(e) => setPromise(e.target.value)} maxLength={1000} rows={3} placeholder="소개 연결, 비지터 추천, BNI Connect 등록 등" />
      </label>

      <div className="oto-photos">
        <span>사진 <small>(최대 {MAX_PHOTOS}장)</small></span>
        <div className="oto-thumbs">
          {photos.map((p, i) => (
            <figure key={p.path}>
              <img src={p.url} alt={`첨부 사진 ${i + 1}`} />
              <button type="button" aria-label="사진 빼기" onClick={() => setPhotos((ps) => ps.filter((x) => x.path !== p.path))}>×</button>
            </figure>
          ))}
          {photos.length < MAX_PHOTOS && (
            <label className="oto-add">
              {busy === "photo" ? "올리는 중…" : "+ 사진"}
              <input type="file" accept="image/*" multiple onChange={addPhotos} disabled={busy === "photo"} hidden />
            </label>
          )}
        </div>
      </div>

      {ext && (
        <div className="oto-faceset">
          <span>상대 얼굴 사진 <small className="oto-hint">인증샷에서 {extName.trim() || "상대"} 님 얼굴을 찾아 동그랗게 넣어 드려요 · 안 넣으면 BNI 로고</small></span>
          <div className="oto-facerow">
            <span className="oto-person">
              {pick || face
                ? <span className="oto-extpic oto-extpic-lg"><img src={pick?.preview || face} alt="고른 얼굴" /><img className="oto-extbadge" src="/brand/bni-logo.png" alt="BNI" /></span>
                : <span className="oto-extface oto-extpic-lg"><img src="/brand/bni-logo.png" alt="BNI" /></span>}
            </span>
            <button type="button" className="oto-chip" onClick={findFace} disabled={finding || !photos.length}>
              {finding ? "얼굴 찾는 중…" : !photos.length ? "사진을 먼저 올려 주세요" : "👤 사진에서 얼굴 찾기"}
            </button>
            {(pick || face) && <button type="button" className="oto-chip" onClick={() => { setPick(null); setFace(""); }}>얼굴 빼기</button>}
          </div>
          {cands && (cands.length ? (
            <>
              <p className="oto-hint">{cands.length > 1 ? `얼굴 ${cands.length}개를 찾았어요. ${extName.trim() || "상대"} 님 얼굴을 눌러 주세요.` : "이 얼굴로 넣을게요. 아니면 '얼굴 빼기'를 눌러 주세요."}</p>
              <div className="oto-cands">
                {cands.map((c, i) => (
                  <button type="button" key={i} aria-pressed={pick === c} onClick={() => setPick(c)}><img src={c.preview} alt={`얼굴 후보 ${i + 1}`} /></button>
                ))}
              </div>
            </>
          ) : <p className="oto-hint">얼굴을 찾지 못했어요. 정면에 가깝고 얼굴이 크게 나온 사진을 올려 보세요. (그대로 두면 BNI 로고가 들어가요)</p>)}
          {pick && (
            <label className="oto-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> {extName.trim() || "상대"} 님께 얼굴 사진을 후기에 써도 된다고 동의받았어요</label>
          )}
        </div>
      )}

      {!edit && (
        <label>비밀번호 * <small className="oto-hint">나중에 이 후기를 고칠 때 씁니다 · 숫자 4자리 이상 · 전화번호 뒷자리·생일은 피해 주세요</small>
          <input type="password" inputMode="numeric" autoComplete="new-password" required minLength={4} maxLength={12} pattern="[0-9]{4,12}"
            value={pw} onChange={(e) => setPw(e.target.value.replace(/\D/g, "").slice(0, 12))} placeholder="숫자 4자리 이상" />
        </label>
      )}

      {/* 사람에게는 안 보이는 칸: 자동 등록 프로그램 막기 */}
      <input name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
      {err && <p className="oto-err">{err}</p>}
      <button type="submit" className="btn btn-main" disabled={!!busy || !stage}>
        {busy === "send" ? "저장하는 중…" : !stage ? "단계(V·C·P)를 골라 주세요" : edit ? "고친 내용 저장" : "121 후기 올리기"}
      </button>
    </form>
  );
}

// 링크로 연 후기 한 건 (/121/번호)
export function SingleReview({ r: first, people }) {
  const router = useRouter();
  const [r, setR] = useState(first);
  return <ReviewCard r={r} people={people} onSaved={(x) => { setR(x); router.refresh(); }} />;
}

export default function OneToOneBoard({ people, initial }) {
  const router = useRouter();
  const [reviews, setReviews] = useState(initial);
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState("");
  const [stage, setStage] = useState("");

  const shown = useMemo(
    () => reviews.filter((r) => (!who || r.writer === who || (!r.partner_ext && r.partner === who)) && (!stage || r.stage === stage)),
    [reviews, who, stage]
  );
  const count = (id) => reviews.filter((r) => r.stage === id).length;

  function saved(r) {
    setReviews((rs) => rs.map((x) => (x.id === r.id ? r : x)));
    router.refresh();
  }

  function done(r) {
    setReviews((rs) => [r, ...rs]);
    setOpen(false);
    setWho(""); setStage("");
    router.refresh();
  }

  return (
    <>
      <section className="oto-write">
        {open ? (
          <>
            <div className="oto-write-head">
              <h2>121 후기 남기기</h2>
              <button type="button" className="oto-close" onClick={() => setOpen(false)}>접기</button>
            </div>
            <WriteForm people={people} onDone={done} />
          </>
        ) : (
          <button type="button" className="btn btn-main oto-open" onClick={() => setOpen(true)}>🤝 121 후기 남기기</button>
        )}
      </section>

      <div className="oto-filters">
        <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="멤버로 걸러 보기">
          <option value="">모든 멤버</option>
          {people.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        <div className="filters">
          <button type="button" aria-pressed={!stage} onClick={() => setStage("")}>전체 {reviews.length}</button>
          {STAGES.map((s) => (
            <button type="button" key={s.id} aria-pressed={stage === s.id} onClick={() => setStage(stage === s.id ? "" : s.id)}>{s.id} {s.label} {count(s.id)}</button>
          ))}
        </div>
      </div>

      {shown.length ? (
        <div className="oto-list">{shown.map((r) => <ReviewCard key={r.id} r={r} people={people} onSaved={saved} />)}</div>
      ) : (
        <p className="post-empty">{reviews.length ? "조건에 맞는 후기가 없습니다." : "아직 올라온 121 후기가 없습니다. 첫 후기를 남겨 주세요!"}</p>
      )}
    </>
  );
}
