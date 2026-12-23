// 데이터 계층: GenRank API(서버 함수 경유) → 게임이 쓰는 모양으로 변환
// 실제 응답 모양이 다르면 아래 normalize 함수들만 고치면 된다.
import { CONFIG } from './config.js';
import { mockMarket, mockNews, mockAiAnswers } from './mock.js';

export const IS_MOCK = import.meta.env?.VITE_MOCK === '1';

// 스냅샷 모드: API 가 에러·호출 한도 초과(429)면 public/snapshot/ 의 저장본(실제 응답 원문, npm run snapshot)으로 자동 전환
// snapshot = 전환됐으면 { week: 스냅샷의 최신 측정 주 }, 아니면 null (화면 배지용)
export let snapshot = null;
let snapIndex = null, forceSnap = false;
// 느린 통신에서 사용자가 '저장된 기록으로 시작'을 누르면: 이후 호출은 스냅샷부터 (스냅샷에 없는 요청만 API)
export const useSnapshot = () => { forceSnap = true; };
// 상태 미리보기 (개발 서버 전용): ?state=slow(응답 5초 지연) | error(API 429 → 스냅샷 자동 전환) | empty(AI 답변 빈 결과) | pending(내기 결과 대기)
export const STATE = import.meta.env?.DEV ? new URLSearchParams(location.search).get('state') : null;
async function fromSnapshot(qs) {
  snapIndex ||= fetch('/snapshot/index.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const ix = await snapIndex, f = ix?.files?.[qs.toString()];
  if (!f) return null;
  const r = await fetch(`/snapshot/${f}.json`).catch(() => null);
  if (!r?.ok) return null;
  snapshot = { week: ix.latestWeek };
  console.warn('[GenRank] 스냅샷 사용:', qs.get('path'));
  return r.json();
}

async function call(path, params = {}) {
  const qs = new URLSearchParams({ path, language: 'ko', ...params });
  if (forceSnap) { const snap = await fromSnapshot(qs); if (snap) return snap; }
  if (STATE === 'slow') await new Promise((r) => setTimeout(r, 5000));
  const res = STATE === 'error' ? { ok: false, status: 429, headers: new Headers(), json: async () => ({ error: '호출 한도 초과 (미리보기)' }) } : await fetch(`/api/genrank?${qs}`).catch((e) => ({ ok: false, status: 0, headers: new Headers(), json: async () => ({ error: e.message }) }));
  const body = await res.json().catch(() => ({}));
  const left = res.headers.get('x-quota-remaining'), month = res.headers.get('x-quota-month-remaining'); // KST 하루 · KST 월 남은 호출 (배포판에서만 옴)
  if (!res.ok) {
    const snap = await fromSnapshot(qs);
    if (snap) return snap;
    const wait = res.headers.get('retry-after');
    throw new Error((body.error || `API 요청 실패 (${res.status})`) + (wait ? ` · ${wait}초 후 다시 시도` : ''));
  }
  console.log(`[GenRank] ${path}`, `(캐시: ${res.headers.get('x-cache') || '없음'}${left ? `, 오늘 남은 호출 ${left}` : ''}${month ? `, 이번 달 ${month}` : ''})`, body);
  return body;
}

// 응답에서 배열을 꺼낸다 (키 이름이 뭐든)
const arr = (x) =>
  Array.isArray(x) ? x
  : x?.items || x?.data || x?.results || x?.rows || x?.rankings
  || x?.categories || x?.editions || x?.history || x?.entries || [];

// history 응답 → { weeks:[날짜], versions:[방법론 버전], brands:[{id,name,scores:[주차별 점수|null]}] }
// 실제 모양: { weeks:[{week_start, methodology_version}], entities:[{id,name}], points:[{week_start, entity_id, rank, score}] }
export function normalizeHistory(raw) {
  const weeks = (raw.weeks || []).map((w) => w.week_start).sort();
  const ver = Object.fromEntries((raw.weeks || []).map((w) => [w.week_start, w.methodology_version]));
  const idx = Object.fromEntries(weeks.map((w, i) => [w, i]));
  const brands = (raw.entities || []).map((e) => ({ id: e.id, slug: e.slug, name: e.name, scores: weeks.map(() => null), ranks: weeks.map(() => null) }));
  const byId = Object.fromEntries(brands.map((b) => [b.id, b]));
  for (const p of raw.points || []) {
    const b = byId[p.entity_id], i = idx[p.week_start];
    if (b && i != null) { b.scores[i] = Math.round(p.score * 10) / 10; b.ranks[i] = p.rank; }
  }
  return { weeks, versions: weeks.map((w) => ver[w] ?? null), brands };
}

// GenRank.com 페이지 주소: c=카테고리 key, e=브랜드 slug, q=질문 slug (API 응답의 인용 링크에서 확인한 규칙, 2026-12-22)
// 페이지는 항상 최신 데이터라 시즌 진행 중 화면에서는 "최신 순위 · 스포일러 주의" 표시와 함께 단다 (main.js grLive). 측정 주 지정 주소는 확인 안 됨
export const genrankUrl = (kind, id) => (id ? `https://www.genrank.com/ko-kr/${kind}/${encodeURIComponent(id)}` : null);

// 질문 주간 기록 → [{week, entity, model, mentioned, rank}]
// 실제 모양: { question:{slug}, entities:[{id,name}], points:[{week_start, entity_id, model_id, mentioned, rank}] } (질문별 상위 10개 브랜드)
export const normalizeQuestionHistory = (raw) => (raw.points || []).map((p) => ({
  week: p.week_start, entity: p.entity_id, model: p.model_id, mentioned: !!p.mentioned, rank: p.rank ?? null,
}));

// 질문 결과 → 그 주 AI 답변들 [{model, text, entities:[{id,name,rank}], citations:[{title,url,domain,type}]}]
// 실제 모양: { week_start, responses:[{model_id, week_start, status, response_text, entities:[{id,name,rank,role}], citations:[{url,domain,title,type}]}] }
// 다른 주 답변은 빼고(규칙 7), 링크는 http(s)만
export function normalizeResults(raw, week) {
  const safe = (u) => (/^https?:\/\//.test(u || '') ? u : null);
  return (raw.responses || []).filter((r) => r.week_start === week && r.status === 'ok').map((r) => ({
    model: r.model_id,
    text: r.response_text || '',
    entities: (r.entities || []).map((e) => ({ id: e.id, name: e.name, rank: e.rank })),
    citations: (r.citations || []).filter((c) => c.domain).map((c) => ({
      title: c.title || c.domain, url: safe(c.url) || `https://${c.domain}`, domain: c.domain, type: c.type ?? 'other',
    })),
  }));
}

// 시장 하나 불러오기
async function loadMarket(cfg) {
  if (IS_MOCK) return { ...cfg, ...mockMarket(cfg) };
  let key = cfg.key, name = cfg.label;
  if (!key) {
    const cats = arr(await call('/categories', { q: cfg.q, limit: 5 }));
    if (!cats.length) throw new Error(`'${cfg.q}' 카테고리를 찾지 못함`);
    key = cats[0].key; name = cats[0].name_ko ?? cfg.label;
  }
  const hist = await call(`/categories/${key}/history`, { weeks: 26, top: 12 });
  const h = normalizeHistory(hist);
  h.brands = h.brands.filter((b) => !cfg.hide?.includes(b.name)); // config 의 hide 목록 제외
  return {
    ...cfg, key, name,
    ...h,
  };
}

// 한꺼번에 요청하면 분당 제한에 걸리므로 시장을 하나씩 불러온다
export async function loadMarkets() {
  const out = [];
  for (const m of CONFIG.markets) out.push(await loadMarket(m));
  return out;
}

// 시장의 질문 목록 (AI별 추천 · 신문 해독이 같이 씀, 시장마다 1번)
const qCache = {};
const loadQuestions = (market) => (qCache[market.key] ||= call(`/categories/${market.key}/questions`, { limit: 20 })
  .then((r) => (r.questions || []).filter((q) => q.status === 'active').slice(0, CONFIG.aiQuestions))
  .catch((e) => { delete qCache[market.key]; throw e; }));

// AI별 추천: 처음 열 때만 질문 aiQuestions개 기록을 받고 캐시 (matrix 는 최근 4주 합계뿐이라 회차별로 못 써서 대체)
const aiCache = {};
export function loadAiAnswers(market) {
  const k = `${market.key}:${market.weeks[0]}`;
  return (aiCache[k] ||= (async () => {
    if (IS_MOCK) return mockAiAnswers(market);
    const out = [];
    for (const q of await loadQuestions(market)) out.push({ text: q.text, slug: q.slug, points: normalizeQuestionHistory(await call(`/questions/${q.slug}/history`, { weeks: 26 })) });
    return out;
  })().catch((e) => { delete aiCache[k]; throw e; })); // 실패하면 다음에 다시 시도
}

// 지구 신문 해독: 그 주 AI 답변(질문 aiQuestions개)을 열 때만 받는다 → 시장·회차마다 질문 수만큼 호출, 이후 캐시
const newsCache = {};
export function loadNews(market, week) {
  const k = `${market.key}:${week}`;
  return (newsCache[k] ||= (async () => {
    if (IS_MOCK) return mockNews(market, week);
    if (STATE === 'empty') return [];
    const out = [];
    for (const q of await loadQuestions(market)) out.push(...normalizeResults(await call(`/questions/${q.slug}/results`, { week }), week).map((a) => ({ ...a, q: q.slug, qText: q.text }))); // 3분 작전이 질문별로 묶어 씀
    return out;
  })().catch((e) => { delete newsCache[k]; throw e; }));
}
