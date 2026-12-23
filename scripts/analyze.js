// 데이터 확인 (upgrade-report A): "이 서비스 없이는 모르는 사실" 후보 계산 + 지금 표지 발견 2종 검증. 화면에는 안 쓰고 결과만 출력
// 실행: 개발 서버를 켠 뒤 `node scripts/analyze.js http://localhost:5320`
// 스냅샷에 있는 응답은 스냅샷에서, 없는 질문(시장마다 대표 3개 밖)은 로컬 프록시(/api/genrank, 하루 디스크 캐시)로 받는다. 키는 서버 쪽에만 있음
import fs from 'node:fs';
import { CONFIG } from '../src/config.js';
import { normalizeHistory, normalizeQuestionHistory } from '../src/data.js';
import { aiVotes, aiCalm, major, normUrl } from '../src/game.js';

const BASE = process.argv[2];
const SNAP = 'public/snapshot', ix = JSON.parse(fs.readFileSync(`${SNAP}/index.json`, 'utf8'));
const WEEK = ix.latestWeek;
let calls = 0;
async function get(p, params = {}) {
  const q = new URLSearchParams({ path: p, language: 'ko', ...params }).toString();
  if (ix.files[q]) return JSON.parse(fs.readFileSync(`${SNAP}/${ix.files[q]}.json`, 'utf8'));
  if (!BASE) throw new Error(`스냅샷에 없음: ${p} (프록시 주소를 인자로 주세요)`);
  const res = await fetch(`${BASE}/api/genrank?${q}`);
  if (res.headers.get('x-cache') !== 'DISK') { calls++; await new Promise((r) => setTimeout(r, 2500)); } // 분당 30 한도 아래로
  if (!res.ok) throw new Error(`${res.status} ${p}`);
  return res.json();
}

console.assert(normUrl('https://m.blog.naver.com/PostView.naver?blogId=ab&logNo=12&utm_source=x') === 'blog.naver.com/ab/12');
console.assert(normUrl('https://www.a.com/x/?utm_source=g#top') === normUrl('https://a.com/x'));

// 경고 판정: 그 답변이 추천한 브랜드 이름이 든 문장에 아래 단어가 같이 있으면 "추천하며 덧붙인 경고"
const WARN = ['단점', '주의', '아쉬', '비싸', '가격이 높', '불만', '논란', '위생', '호불호', '웨이팅', '대기 시간', '혼잡', '폐점', '해지', '부족', '유의', '불친절', '품질 편차', '편차가'];

const name = (m) => CONFIG.aiNames[m] || m.split('/').pop();
const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '-');
const mean = (a) => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 10) / 10 : null);

const out = { week: WEEK, markets: [] };
for (const cfg of CONFIG.markets) {
  const ql = await get(`/categories/${cfg.key}/questions`, { limit: 20 });
  const qs = ql.questions.filter((q) => q.status === 'active');
  const h = normalizeHistory(await get(`/categories/${cfg.key}/history`, { weeks: 26, top: 12 }));
  h.brands = h.brands.filter((b) => !cfg.hide?.includes(b.name));
  const snapSlugs = new Set(qs.filter((q) => ix.files[new URLSearchParams({ path: `/questions/${q.slug}/history`, language: 'ko', weeks: 26 })]).map((q) => q.slug));
  const Q = [];
  for (const q of qs) {
    const hist = normalizeQuestionHistory(await get(`/questions/${q.slug}/history`, { weeks: 26 }));
    const res = await get(`/questions/${q.slug}/results`, { week: WEEK });
    Q.push({ slug: q.slug, text: q.text, rep: snapSlugs.has(q.slug), points: hist, resp: (res.responses || []).filter((r) => r.week_start === WEEK && r.status === 'ok') });
  }
  out.markets.push({ cfg, h, Q });
}

console.log(`\n측정 주 ${WEEK} · 새 API 호출 ${calls}번\n`);
const rows = [];

// ── 후보 1: 여러 AI가 함께 인용한 글 ──
console.log('■ 후보 1. 여러 AI가 함께 인용한 글 (같은 주, 주소 정리 후 서로 다른 AI 수)');
for (const { cfg, Q } of out.markets) {
  const by = {};
  let qWith3 = 0;
  for (const q of Q) {
    const per = {};
    for (const r of q.resp) for (const c of r.citations || []) {
      const u = normUrl(c.url);
      if (!u) continue;
      ((by[u] ||= { title: c.title, url: c.url, ais: new Set(), qs: new Set() }).ais.add(r.model_id), by[u].qs.add(q.slug));
      (per[u] ||= new Set()).add(r.model_id);
    }
    if (Object.values(per).some((s) => s.size >= 3)) qWith3++;
  }
  const all = Object.values(by), hot = all.filter((x) => x.ais.size >= 3).sort((a, b) => b.ais.size - a.ais.size);
  console.log(`  ${cfg.label}: 인용 글 ${all.length}개 중 AI 3곳 이상이 함께 인용 ${hot.length}개 · 질문 ${Q.length}개 중 한 질문 안에서 3곳 이상 겹친 글이 있는 질문 ${qWith3}개`);
  for (const x of hot.slice(0, 3)) console.log(`    - ${x.ais.size}곳 [${[...x.ais].map(name).join(', ')}] 질문 ${x.qs.size}개 · ${x.title} (${x.url.slice(0, 80)})`);
  rows.push(['1 함께 인용', cfg.label, `${hot.length}/${all.length} 글`, hot[0] ? `최다 ${hot[0].ais.size}곳` : '없음']);
}

// ── 후보 2: 인용 글의 나이 ──
const fields = new Set(out.markets.flatMap((m) => m.Q.flatMap((q) => q.resp.flatMap((r) => (r.citations || []).flatMap((c) => Object.keys(c))))));
console.log(`\n■ 후보 2. 인용 글의 나이: 인용 항목 필드 = ${[...fields].join(', ')} → 게시일 없음, 계산 불가 (제목 속 연도는 게시일이 아니라 안 씀)`);
rows.push(['2 글 나이', '전체', '불가', '게시일 필드 없음']);

// ── 후보 3: 추천하며 덧붙인 경고 ──
console.log(`\n■ 후보 3. 추천하며 덧붙인 경고 (추천 브랜드 이름이 든 문장 + 경고 단어: ${WARN.join(' ')})`);
for (const { cfg, Q } of out.markets) {
  let n = 0, k = 0;
  const ex = [];
  for (const q of Q) for (const r of q.resp) {
    const names = (r.entities || []).filter((e) => e.role === 'answer').map((e) => e.name);
    if (!names.length) continue;
    n++;
    const hit = (r.response_text || '').split(/(?<=[.!?。])\s+|\n+/).find((s) => names.some((x) => s.includes(x)) && WARN.some((w) => s.includes(w)));
    if (hit) { k++; if (ex.length < 3) ex.push(`${name(r.model_id)}: ${hit.trim().slice(0, 110)}`); }
  }
  console.log(`  ${cfg.label}: 추천한 답변 ${n}개 중 ${k}개 (${pct(k, n)})`);
  for (const e of ex) console.log(`    예) ${e}`);
  rows.push(['3 경고', cfg.label, `${k}/${n} 답변`, pct(k, n)]);
}

// ── 후보 4: 출처 없이 추천한 비율 (AI별) ──
console.log('\n■ 후보 4. 출처 없이 추천한 답변 (추천 브랜드가 있는데 인용 0개), AI별 · 세 시장 전체 질문');
const ai = {};
for (const { Q } of out.markets) for (const q of Q) for (const r of q.resp) {
  if (!(r.entities || []).some((e) => e.role === 'answer')) continue;
  const v = (ai[r.model_id] ||= { n: 0, k: 0 });
  v.n++;
  if (!(r.citations || []).length) v.k++;
}
for (const [m, v] of Object.entries(ai).sort((a, b) => b[1].k / b[1].n - a[1].k / a[1].n)) console.log(`  ${name(m)}: ${v.k}/${v.n} (${pct(v.k, v.n)})`);
const tk = Object.values(ai).reduce((s, v) => s + v.k, 0), tn = Object.values(ai).reduce((s, v) => s + v.n, 0);
rows.push(['4 출처 없음', '전체', `${tk}/${tn} 답변`, pct(tk, tn)]);

// ── 검증 1: "TOP 5인데 추천한 AI 0곳" (대표 3질문 vs 전체 질문) ──
console.log('\n■ 검증 1. 순위 TOP 5 브랜드의 AI 추천 (대표 3질문 → 전체 질문)');
for (const { cfg, h, Q } of out.markets) {
  const n = h.weeks.length - 1, wk = h.weeks[n];
  const top = h.brands.filter((b) => b.ranks[n] != null && b.ranks[n] <= 5).sort((a, b) => a.ranks[n] - b.ranks[n]);
  const s = (qq, b) => { const v = aiVotes(qq, b.id, wk); return `${v.reduce((t, x) => t + x.hit, 0)}/${v.reduce((t, x) => t + x.asked, 0)}`; };
  console.log(`  ${cfg.label} (${wk}): ` + top.map((b) => `${b.ranks[n]}위 ${b.name} ${s(Q.filter((q) => q.rep), b)} → ${s(Q, b)}`).join(' · '));
}

// ── 검증 2: 의견 일치 vs 다음 회차 변화율, 비슷한 점수대끼리 ──
console.log('\n■ 검증 2. AI 의견 일치 브랜드는 다음 회차 점수가 덜 움직이나 (변화율 |Δ|/점수, 같은 메이저 버전끼리)');
for (const [label, pick] of [['대표 3질문', (Q) => Q.filter((q) => q.rep)], ['전체 질문', (Q) => Q]]) {
  const S = [];
  for (const { h, Q } of out.markets) for (let i = 0; i < h.weeks.length - 1; i++) {
    if (major(h.versions?.[i]) !== major(h.versions?.[i + 1])) continue;
    for (const b of h.brands) {
      const s0 = b.scores[i], s1 = b.scores[i + 1], v = aiVotes(pick(Q), b.id, h.weeks[i]);
      if (s0 && s1 != null && v.length) S.push({ s0, calm: aiCalm(v), ch: (Math.abs(s1 - s0) / s0) * 100 });
    }
  }
  const c = S.filter((x) => x.calm), r = S.filter((x) => !x.calm);
  console.log(`  [${label}] 전체: 일치 ${mean(c.map((x) => x.ch))}% (n=${c.length}) vs 나머지 ${mean(r.map((x) => x.ch))}% (n=${r.length})`);
  const sorted = S.map((x) => x.s0).sort((a, b) => a - b), cut = [1, 2, 3].map((i) => sorted[Math.floor((sorted.length * i) / 4)]);
  [0, 1, 2, 3].forEach((i) => {
    const lo = i ? cut[i - 1] : -Infinity, hi = i < 3 ? cut[i] : Infinity, band = S.filter((x) => x.s0 >= lo && x.s0 < hi);
    const bc = band.filter((x) => x.calm), br = band.filter((x) => !x.calm);
    console.log(`    점수 ${i ? lo : '최저'}~${i < 3 ? hi : '최고'}: 일치 ${mean(bc.map((x) => x.ch)) ?? '-'}% (n=${bc.length}) vs 나머지 ${mean(br.map((x) => x.ch)) ?? '-'}% (n=${br.length})`);
  });
}

console.log('\n■ 요약');
console.table(rows.map(([a, b, c, d]) => ({ 후보: a, 시장: b, 값: c, 비고: d })));
