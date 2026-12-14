"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { STAGES } from "@/lib/oneToOnes";
import { refreshSite } from "./shared";

const BUCKET = "onetoone";
const stageLabel = (id) => STAGES.find((s) => s.id === id)?.label ?? "";

// 관리자: 121 후기 — 고치기·숨기기·지우기 ('활동 게시판' 권한과 같이 묶임)
// 멤버는 비밀번호로 자기 글만 고치고, 비밀번호를 잊었거나 지워야 할 때 여기서 처리한다.
export default function OneToOneTab() {
  const sb = supabaseBrowser();
  const [list, setList] = useState(null);
  const [people, setPeople] = useState([]);
  const [r, setR] = useState(null); // 고치는 중인 후기
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data, error } = await sb.from("one_to_ones").select("*").order("met_on", { ascending: false }).order("created_at", { ascending: false });
    if (error) return setMsg(["42P01", "PGRST205"].includes(error.code) ? "121 후기 저장 칸이 아직 없습니다. 사이트 담당자에게 '121 후기 SQL' 실행을 부탁하세요." : `불러오지 못했습니다: ${error.message}`);
    setList(data);
  };
  useEffect(() => {
    load();
    sb.from("members").select("name, specialty, company, active, leader_only").order("name").then(({ data }) =>
      setPeople((data ?? []).filter((m) => m.active && !m.leader_only).map((m) => ({ name: m.name, field: m.specialty || m.company || "" }))));
  }, []);

  const set = (k) => (v) => setR({ ...r, [k]: v });
  const fieldOf = (name) => people.find((p) => p.name === name)?.field ?? "";
  // 지금 멤버 목록에 없는 이름(그만둔 멤버)도 고를 수 있게 남겨 둔다
  const opts = (current, except) => {
    const names = people.map((p) => p.name);
    if (current && !names.includes(current)) names.unshift(current);
    return names.filter((n) => n !== except).map((n) => <option key={n} value={n}>{n}</option>);
  };

  async function save() {
    if (!r.writer || !r.partner.trim() || r.writer === r.partner.trim()) return setMsg("진행 멤버 두 분을 골라 주세요.");
    if (!r.met_on) return setMsg("일시를 넣어 주세요.");
    if (!r.business.trim() || !r.referral.trim() || !r.promise.trim()) return setMsg("3·4·5번을 모두 채워 주세요.");
    setBusy(true); setMsg("저장 중…");
    const row = {
      met_on: r.met_on, place: r.place.trim(), writer: r.writer, writer_field: r.writer_field.trim(), partner: r.partner.trim(), partner_field: r.partner_field.trim(),
      partner_ext: !!r.partner_ext, partner_chapter: r.partner_ext ? (r.partner_chapter ?? "").trim() : "",
      stage: r.stage, business: r.business.trim(), referral: r.referral.trim(), promise: r.promise.trim(), photos: r.photos, published: r.published,
    };
    const { error } = await sb.from("one_to_ones").update(row).eq("id", r.id);
    setBusy(false);
    if (error) return setMsg(`저장하지 못했습니다: ${error.message}`);
    // 화면에서 뺀 사진은 보관함에서도 지운다
    const gone = (r._photos0 ?? []).filter((p) => !r.photos.some((x) => x.path === p.path)).map((p) => p.path);
    if (gone.length) await sb.storage.from(BUCKET).remove(gone);
    await refreshSite();
    setMsg(r.published ? "저장했습니다. 사이트 '121 후기'에 1분 안에 반영됩니다." : "저장했습니다. (숨김 상태라 사이트에는 안 보여요)");
    setR(null);
    load();
  }

  async function remove() {
    if (!confirm(`${r.writer} ↔ ${r.partner} (${r.met_on}) 후기를 지울까요? 사진도 함께 지워지고 되돌릴 수 없습니다.`)) return;
    setBusy(true);
    const paths = [...(r._photos0 ?? []), ...r.photos].map((p) => p.path).filter(Boolean);
    if (paths.length) await sb.storage.from(BUCKET).remove([...new Set(paths)]);
    const { error } = await sb.from("one_to_ones").delete().eq("id", r.id);
    setBusy(false);
    if (error) return setMsg(`지우지 못했습니다: ${error.message}`);
    await refreshSite();
    setMsg("지웠습니다.");
    setR(null);
    load();
  }

  if (r) return (
    <section className="adm-panel">
      <div className="adm-row"><h2>121 후기 고치기</h2><button className="adm-btn" onClick={() => { setR(null); setMsg(""); }}>← 목록</button></div>
      <div className="adm-grid" style={{ gridTemplateColumns: "1fr 2fr" }}>
        <label className="adm-field"><span>1. 일시</span><input type="date" value={r.met_on ?? ""} onChange={(e) => set("met_on")(e.target.value)} /></label>
        <label className="adm-field"><span>장소</span><input value={r.place} maxLength={80} onChange={(e) => set("place")(e.target.value)} /></label>
      </div>
      <div className="adm-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <label className="adm-field"><span>2. 나 (쓴 멤버)</span>
          <select value={r.writer} onChange={(e) => setR({ ...r, writer: e.target.value, writer_field: fieldOf(e.target.value) || r.writer_field })}>{opts(r.writer, r.partner)}</select></label>
        <label className="adm-field"><span>나의 업종</span><input value={r.writer_field} maxLength={80} onChange={(e) => set("writer_field")(e.target.value)} /></label>
        <label className="adm-field"><span>상대 멤버</span>
          {r.partner_ext
            ? <input value={r.partner} maxLength={40} placeholder="다른 챕터 멤버 이름" onChange={(e) => set("partner")(e.target.value)} />
            : <select value={r.partner} onChange={(e) => setR({ ...r, partner: e.target.value, partner_field: fieldOf(e.target.value) || r.partner_field })}>{opts(r.partner, r.writer)}</select>}</label>
        <label className="adm-field"><span>상대 업종</span><input value={r.partner_field} maxLength={80} onChange={(e) => set("partner_field")(e.target.value)} /></label>
        <label className="adm-check"><input type="checkbox" checked={!!r.partner_ext}
          onChange={(e) => setR({ ...r, partner_ext: e.target.checked, partner: "", partner_chapter: e.target.checked ? r.partner_chapter : "" })} /> 상대가 다른 챕터 멤버 (직접 입력 · BNI 로고로 표시)</label>
        {r.partner_ext && <label className="adm-field"><span>상대 챕터</span><input value={r.partner_chapter} maxLength={40} placeholder="예: 하모니챕터" onChange={(e) => set("partner_chapter")(e.target.value)} /></label>}
      </div>
      <div className="filters" style={{ justifyContent: "flex-start", margin: "4px 0 12px" }}>
        {STAGES.map((s) => (
          <button type="button" key={s.id} aria-pressed={r.stage === s.id} onClick={() => set("stage")(s.id)}>{s.id} {s.label}</button>
        ))}
      </div>
      <label className="adm-field"><span>3. 핵심 비즈니스 이해</span><input value={r.business} maxLength={300} onChange={(e) => set("business")(e.target.value)} /></label>
      <label className="adm-field"><span>4. 찾는 이상적인 리퍼럴</span><textarea rows={3} maxLength={1000} value={r.referral} onChange={(e) => set("referral")(e.target.value)} /></label>
      <label className="adm-field"><span>5. 향후 협업 / 실행 약속</span><textarea rows={3} maxLength={1000} value={r.promise} onChange={(e) => set("promise")(e.target.value)} /></label>

      <h3 className="adm-sub">사진 {r.photos.length}장 <small className="muted">· 빼고 저장하면 보관함에서도 지워집니다</small></h3>
      <div className="act-photos">
        {r.photos.map((ph) => (
          <div className="act-photo" key={ph.path}>
            <img src={ph.url} alt="" />
            <div><button className="adm-btn adm-danger" type="button" onClick={() => set("photos")(r.photos.filter((x) => x.path !== ph.path))}>빼기</button></div>
          </div>
        ))}
      </div>

      <label className="adm-check" style={{ marginTop: 14 }}><input type="checkbox" checked={r.published} onChange={(e) => set("published")(e.target.checked)} /> 사이트에 공개</label>
      <div className="adm-save">
        <button className="btn btn-main" onClick={save} disabled={busy}>저장</button>
        <button className="adm-btn adm-danger" onClick={remove} disabled={busy}>후기 지우기</button>
        {msg && <span className="adm-msg">{msg}</span>}
      </div>
    </section>
  );

  return (
    <section className="adm-panel">
      <div className="adm-row"><h2>121 후기</h2></div>
      <p className="muted">멤버가 사이트 '121 후기'에서 남긴 글입니다. 멤버는 쓸 때 정한 비밀번호로 자기 글을 고칠 수 있고, 비밀번호를 잊었거나 지워야 할 글은 여기서 처리합니다. 줄을 누르면 고칠 수 있어요.</p>
      {msg && <p className="adm-msg">{msg}</p>}
      {list && (list.length ? (
        <table className="adm-table">
          <thead><tr><th>일시</th><th>쓴 멤버 ↔ 상대</th><th>단계</th><th>사진</th><th>공개</th></tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id} className={x.published ? "" : "adm-off"}
                onClick={() => { setR({ ...x, place: x.place ?? "", partner_chapter: x.partner_chapter ?? "", photos: x.photos ?? [], _photos0: x.photos ?? [] }); setMsg(""); }}>
                <td>{x.met_on}</td><td>{x.writer} ↔ {x.partner}{x.partner_ext ? ` (${x.partner_chapter || "타 챕터"})` : ""}</td><td>{x.stage} {stageLabel(x.stage)}</td>
                <td>{x.photos?.length ?? 0}장</td><td>{x.published ? "공개" : "숨김"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">아직 올라온 121 후기가 없습니다.</p>)}
    </section>
  );
}
