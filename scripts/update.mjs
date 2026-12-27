// 시험일정 데이터 갱신 스크립트 (Node 20+, 외부 패키지 없음)
//
// 1) data/manual.json 을 기본값으로 읽고
// 2) 환경변수 QNET_KEY(공공데이터포털 인증키)가 있으면
//    한국산업인력공단 「국가자격 시험일정 조회 서비스」(getQualExamSchdList)로 최신 일정을 받아 덮어쓰고
// 3) 이전 data/exams.json 과 비교해 바뀐 일정을 data/changes.json 에 기록한 뒤
// 4) data/exams.json 을 새로 씁니다.
//
// 사용: QNET_KEY=... node scripts/update.mjs [연도]

import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const API = "https://apis.data.go.kr/B490007/qualExamSchd/getQualExamSchdList";
const ROOT = new URL("..", import.meta.url).pathname;
const manual = JSON.parse(await readFile(ROOT + "data/manual.json", "utf8"));
const year = Number(process.argv[2] || manual.year);
const key = process.env.QNET_KEY;

const ymd = (s) => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);
const pair = (a, b) => (ymd(a) ? [ymd(a), ymd(b) || ymd(a)] : null);

// https가 안 되면 http로 한 번 더 시도 (apis.data.go.kr 는 둘 다 제공)
async function getJson(q) {
  let lastErr;
  for (const base of [API, API.replace("https://", "http://")]) {
    try {
      const res = await fetch(`${base}?${q}`, { signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 300)}`);
      try { return JSON.parse(text); } catch { throw new Error(`JSON 아님: ${text.slice(0, 300)}`); }
    } catch (e) {
      lastErr = e;
      console.error(`요청 실패 (${base.split("/")[0]}):`, e.message, e.cause?.code ?? "", e.cause?.message ?? "");
    }
  }
  throw lastErr;
}

async function fetchAll(params) {
  const items = [];
  for (let page = 1; page < 50; page++) {
    const q = new URLSearchParams({ serviceKey: key, numOfRows: "50", pageNo: String(page), dataFormat: "json", implYy: String(year), ...params });
    const body = await getJson(q);
    const b = body.body ?? body.response?.body ?? {};
    let list = b.items?.item ?? b.items ?? [];
    if (!Array.isArray(list)) list = [list];
    items.push(...list);
    const total = Number(b.totalCount ?? list.length);
    if (items.length >= total || list.length === 0) break;
  }
  return items;
}

function toRound(it) {
  const r = {
    round: it.description || `제${it.implSeq}회`,
    doc: { reg: pair(it.docRegStartDt, it.docRegEndDt), exam: pair(it.docExamStartDt ?? it.docExamDt, it.docExamEndDt ?? it.docExamDt), pass: ymd(it.docPassDt) },
    prac: { reg: pair(it.pracRegStartDt, it.pracRegEndDt), exam: pair(it.pracExamStartDt, it.pracExamEndDt), pass: ymd(it.pracPassDt) },
  };
  if (!r.prac.reg && !r.prac.exam && !r.prac.pass) delete r.prac;
  return r;
}

// 국가기술자격 공통 일정의 회차 설명을 등급 그룹으로 분류
function techGroup(desc = "") {
  if (desc.includes("기술사")) return "T-기술사";
  if (desc.includes("기능장")) return "T-기능장";
  if (desc.includes("기능사")) return "T-기능사";
  if (desc.includes("기사") || desc.includes("서비스")) return "T-기사";
  return null;
}

// PC(국내 IP)에서 올린 원본 응답이 있으면 API 대신 사용 (공공데이터포털이 해외 서버 접속을 막음)
const rawPath = ROOT + "data/raw/qnet.json";
const raw = existsSync(rawPath) ? JSON.parse(await readFile(rawPath, "utf8")) : null;
const rawYear = raw?.[String(year)];
async function source(params) {
  if (rawYear) return params.jmCd ? rawYear.JM?.[params.jmCd] ?? [] : rawYear[params.qualgbCd] ?? [];
  return fetchAll(params);
}

const groups = structuredClone(manual.groups);
const exams = structuredClone(manual.exams);
const apiSource = { name: "한국산업인력공단 국가자격 시험일정 조회 서비스 (공공데이터포털)", url: "https://www.data.go.kr/data/15074408/openapi.do" };
let apiOk = false;

if (rawYear || key) {
  try {
    // (a) 국가기술자격 정기검정 → 등급별 그룹
    //     API에는 상시·CBT 회차(기능사 제7회, 제101회 등)와 빈자리 추가접수 행이 섞여 있어서
    //     정기 회차만 남기고, 같은 회차는 접수 시작이 가장 이른 행(본 접수)을 씁니다.
    const MAXSEQ = { "T-기사": 3, "T-기능사": 4 };
    const tech = await source({ qualgbCd: "T" });
    const byGroup = {};
    for (const it of tech) {
      const g = techGroup(it.description);
      const seq = Number(it.implSeq);
      if (!g || !seq || (MAXSEQ[g] && seq > MAXSEQ[g])) continue;
      const m = (byGroup[g] ??= new Map());
      const prev = m.get(seq);
      const start = it.docRegStartDt || it.pracRegStartDt || "99999999";
      if (!prev || start < (prev.docRegStartDt || prev.pracRegStartDt || "99999999")) m.set(seq, it);
    }
    for (const [g, m] of Object.entries(byGroup)) {
      const rounds = [...m.values()].sort((a, b) => a.implSeq - b.implSeq).map((it) => ({ ...toRound(it), round: `제${it.implSeq}회` }));
      // 정기 회차가 다 올라오기 전(연초 등)에는 직접 넣어 둔 일정을 유지
      const keep = groups[g]?.rounds?.length ?? 0;
      if (rounds.length >= keep) groups[g] = { ...(groups[g] ?? { label: g.slice(2) + " 정기검정" }), rounds, source: apiSource, verified: true };
    }

    // (b) 종목코드(jmCd)가 적힌 시험은 종목별 일정으로 덮어씀 (회차 미시행 종목 반영)
    for (const ex of exams.filter((e) => e.jmCd)) {
      const list = await source({ jmCd: ex.jmCd });
      if (list.length) {
        const g = `JM-${ex.jmCd}`;
        groups[g] = { label: ex.name, rounds: list.map(toRound), source: apiSource, verified: true };
        ex.group = g;
      }
    }

    // (c) 국가전문자격: API 행에는 시험 이름이 없고 "전문자격 (2027년도 64회 1차)"처럼만 옵니다.
    //     그래서 manual.json 의 PRO-* 시험 중 회차 번호가 같고 접수일이 가장 가까운(60일 이내) 시험에 붙입니다.
    const pro = await source({ qualgbCd: "S" });
    const day = (s) => (s ? Date.parse(s) / 864e5 : NaN);
    const touched = new Set();
    for (const it of pro) {
      const seq = Number(it.implSeq);
      const stage = /(2차|3차|면접)/.exec(it.description || "")?.[1] || "1차";
      if (stage === "3차" || stage === "면접") continue;
      const reg = pair(it.docRegStartDt, it.docRegEndDt);
      const exam = pair(it.docExamStartDt, it.docExamEndDt);
      if (!seq || !reg) continue;
      let best = null;
      for (const [g, grp] of Object.entries(groups)) {
        if (!g.startsWith("PRO-") || !grp.rounds?.length) continue;
        const r = grp.rounds.find((x) => Number(/(\d+)/.exec(x.round)?.[1]) === seq);
        if (!r) continue;
        const ref = stage === "2차" && r.prac ? r.prac : r.doc;
        const dist = Math.abs(day(reg[0]) - day(ref?.reg?.[0]));
        if (dist <= 60 && (!best || dist < best.dist)) best = { g, r, dist };
      }
      if (!best) continue;
      const slot = stage === "2차" && best.r.prac ? best.r.prac : best.r.doc;
      if (stage === "2차" && !best.r.prac) continue;
      slot.reg = reg;
      if (exam) slot.exam = exam;
      if (ymd(it.docPassDt)) slot.pass = ymd(it.docPassDt);
      touched.add(best.g);
    }
    for (const g of touched) Object.assign(groups[g], { source: apiSource, verified: true });
    apiOk = true;
    console.log(`${rawYear ? "PC 업로드 데이터" : "API"} OK: 기술 ${tech.length}건, 전문 ${pro.length}건`);
  } catch (e) {
    console.error("API 호출 실패, manual.json 값으로 진행:", e.message);
  }
} else {
  console.log("API 데이터 없음: manual.json 값만 사용");
}

// 이전 데이터와 비교해 변경 내역 기록
const outPath = ROOT + "data/exams.json";
const prev = existsSync(outPath) ? JSON.parse(await readFile(outPath, "utf8")) : null;
const changes = [];
if (prev) {
  for (const [g, grp] of Object.entries(groups)) {
    const before = JSON.stringify(prev.groups?.[g]?.rounds ?? null);
    const after = JSON.stringify(grp.rounds);
    if (before !== after) changes.push({ group: g, label: grp.label, at: new Date().toISOString() });
  }
}

const out = { year, updatedAt: new Date().toISOString(), apiOk, groups, exams };
const same = prev && JSON.stringify({ ...prev, updatedAt: 0 }) === JSON.stringify({ ...out, updatedAt: 0 });
if (same) {
  console.log("변경 없음");
} else {
  await writeFile(outPath, JSON.stringify(out, null, 1));
  if (changes.length) {
    const logPath = ROOT + "data/changes.json";
    const log = existsSync(logPath) ? JSON.parse(await readFile(logPath, "utf8")) : [];
    await writeFile(logPath, JSON.stringify([...changes, ...log].slice(0, 200), null, 1));
    console.log("변경된 일정:", changes.map((c) => c.label).join(", "));
  }
  console.log(`저장: ${outPath}`);
}
