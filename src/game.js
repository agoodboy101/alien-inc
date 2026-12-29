// 게임 규칙 (화면과 분리된 순수 로직)
import { CONFIG } from './config.js';
import { CARDS } from './events.js';

// ── 가격 ──────────────────────────────────────────
// 점수가 없는 주(top 밖)는 가장 가까운 이전 점수를 쓴다.
export function scoreAt(brand, t) {
  for (let i = t; i >= 0; i--) if (brand.scores[i] != null) return brand.scores[i];
  return null;
}
export const priceAt = (brand, t) => {
  const s = scoreAt(brand, t);
  return s == null ? null : Math.round(s * CONFIG.priceScale);
};
export const findBrand = (st, key, id) => st.markets.find((m) => m.key === key)?.brands.find((b) => b.id === id);

// 이번 턴에 거래 가능한 종목 (점수 높은 순)
export function tradables(st, key) {
  const m = st.markets.find((x) => x.key === key);
  return m.brands.filter((b) => b.scores[st.turn] != null).sort((a, b) => b.scores[st.turn] - a.scores[st.turn])
    .filter((b, i) => i < CONFIG.maxBrands || st.pos[posKey(key, b.id)]); // 상위 N개만, 단 보유 종목은 팔 수 있게 남김
}

// ── 상태 ──────────────────────────────────────────
// GenRank 점수는 방법론 메이저 버전이 다르면 비교 불가 → 같은 메이저 버전 회차끼리 묶어 챕터로 만든다.
export const major = (v) => (v == null ? null : String(v).split('.')[0]);
function pickSeasonWeeks(markets) {
  const common = markets[0].weeks.filter((w) => markets.every((m) => m.weeks.includes(w)));
  const verOf = (w) => major(markets[0].versions?.[markets[0].weeks.indexOf(w)]);
  const blocks = [];
  for (const w of common) {
    const v = verOf(w);
    if (v == null) continue;
    if (blocks.length && blocks.at(-1).v === v) blocks.at(-1).weeks.push(w);
    else blocks.push({ v, weeks: [w] });
  }
  return blocks.filter((b) => b.weeks.length >= 2); // 챕터 = 2회차 이상인 버전 블록 (시간 순)
}

// 챕터 안에서: 앞쪽 lookback 회차는 차트용, 나머지가 플레이 회차
function span(len) {
  const start = Math.max(0, Math.min(CONFIG.lookback, len - 1 - CONFIG.minTurns));
  return { start, turns: Math.min(CONFIG.seasonTurns, len - 1 - start) };
}

// 튜토리얼용 연습 게임: 시즌 시작 직전 회차(차트로 이미 보이는 과거)에서 한 턴만 → 실전 결과를 미리 알 수 없다
// 실전과 완전히 따로라서 연습에서 쓴 돈은 실전에 영향 없음
export function newPractice(raw) {
  const st = newGame(raw);
  if (st.start > 0) { // shortcut: 과거 회차가 없으면(start=0) 실전 1회차로 연습 → 그 결과는 실전에서 다시 나옴. 과거 회차가 늘 있으면 무시
    st.turn = st.start - 1;
    st.mission = makeMission(st);
    st.quiz = makeQuiz(st);
  }
  return st;
}

function enterChapter(st, i) {
  const block = st.chapters[i], len = block.weeks.length, { start, turns } = span(len);
  const keep = block.weeks.slice(len - 1 - turns - start);
  st.markets = st.raw.map((m) => {
    const ix = keep.map((w) => m.weeks.indexOf(w));
    return { ...m, weeks: keep, versions: ix.map((j) => m.versions?.[j] ?? null), methodology: block.v,
      brands: m.brands.map((b) => ({ ...b, scores: ix.map((j) => b.scores[j]), ranks: ix.map((j) => b.ranks?.[j] ?? null) })) };
  });
  Object.assign(st, { chapter: i, start, turn: start, totalTurns: turns, energy: energyMax(st), unlocked: {}, selected: null });
  st.mission = makeMission(st);
  st.quiz = makeQuiz(st);
}

// 전체 진행도 (챕터를 이어 붙여서 센다)
export function progress(st) {
  const before = st.chapters.slice(0, st.chapter).reduce((a, c) => a + span(c.weeks.length).turns, 0);
  return { now: before + st.turn - st.start + 1, total: st.chapters.reduce((a, c) => a + span(c.weeks.length).turns, 0) };
}

export function newGame(raw) {
  const chapters = pickSeasonWeeks(raw);
  if (!chapters.length) throw new Error('같은 방법론 버전의 회차 데이터가 부족함 (최소 2회차 필요)');
  const st = {
    raw, chapters,
    cash: CONFIG.startCash, pos: {}, land: 0, landSpent: 0, upg: {}, // upg = 산 업그레이드
    mods: {}, pending: {}, event: null, deck: [], // 이벤트 카드 효과 (이번 턴 / 다음 턴)
    stats: { stockPnl: 0, shortPnl: 0, quizAsked: 0, quizOk: 0, traded: {}, helps: 0, churu: 0 }, // 엔딩 판정용 누적 기록
    risk: {}, // 이번 회차 위험도 (시장 탭을 열면 AI 데이터로 채움)
    rival: { cash: CONFIG.startCash, pos: {}, land: 0 },
    lastReport: null, ending: null,
    current: raw[0].key,
  };
  enterChapter(st, 0);
  st.event = drawCard(st); // 1회차부터 긴급 보고 (화면은 회차 도중에 띄움)
  return st;
}

const posKey = (key, id) => `${key}|${id}`;
const splitKey = (k) => k.split('|');

export function holdingsValue(st, pos = st.pos, t = st.turn) {
  let v = 0;
  for (const [k, q] of Object.entries(pos)) {
    const [key, id] = splitKey(k);
    v += q * (priceAt(findBrand(st, key, id), t) ?? 0);
  }
  return v;
}
export const assets = (st) => st.cash + holdingsValue(st);
export const qtyOf = (st, key, id) => st.pos[posKey(key, id)] || 0;

// ── 거래 ──────────────────────────────────────────
export function buy(st, key, id, qty) {
  const p = priceAt(findBrand(st, key, id), st.turn);
  if (!p || qty <= 0) return '수량을 확인해';
  if (p * qty > st.cash) return '현금이 부족해';
  st.cash -= p * qty;
  st.stats.traded[key] = true;
  const k = posKey(key, id);
  st.pos[k] = (st.pos[k] || 0) + qty;
  if (st.pos[k] === 0) delete st.pos[k];
  return null;
}

// 보유보다 많이 팔면 공매도(음수 보유). 공매도 총액은 총자산을 넘을 수 없다.
export function sell(st, key, id, qty) {
  const p = priceAt(findBrand(st, key, id), st.turn);
  if (!p || qty <= 0) return '수량을 확인해';
  const k = posKey(key, id);
  const next = (st.pos[k] || 0) - qty;
  const shortExposure = Object.entries({ ...st.pos, [k]: next })
    .filter(([, q]) => q < 0)
    .reduce((s, [kk, q]) => { const [a, b] = splitKey(kk); return s - q * priceAt(findBrand(st, a, b), st.turn); }, 0);
  if (shortExposure > assets(st)) return '공매도 한도 초과 (총자산까지만 가능)';
  st.cash += p * qty;
  st.stats.traded[key] = true;
  st.pos[k] = next;
  if (st.pos[k] === 0) delete st.pos[k];
  return null;
}

// ── 땅 ────────────────────────────────────────────
export const landCost = (land) => Math.round(CONFIG.landBaseCost * (1 + land * CONFIG.landCostGrowth));
export const myLandCost = (st) => Math.round(landCost(st.land) * (st.mods.landMul ?? 1)); // 이벤트 카드 할인·할증 반영
export function buyLand(st) {
  if (st.land >= 100) return '이미 지구 전체를 샀어';
  const c = myLandCost(st);
  if (c > st.cash) return '현금이 부족해';
  st.cash -= c;
  st.landSpent += c;
  st.land += 1;
  if (st.land >= 100) st.ending = 'conquer';
  return null;
}

// ── 도청 ──────────────────────────────────────────
// ── 업그레이드 상점: 한 번씩만 산다 (금고는 쓰면 다시 살 수 있음) ──
const energyMax = (st) => CONFIG.energyPerTurn + (st.upg?.antenna ? 1 : 0);
export function buyUpgrade(st, k) {
  const u = CONFIG.upgrades[k];
  if (!u) return '그런 물건은 없어';
  if (st.upg[k]) return '이미 갖고 있어';
  if (st.cash < u.cost) return '현금이 부족해';
  st.cash -= u.cost; st.upg[k] = true;
  if (k === 'antenna') st.energy += 1; // 산 회차부터 바로 +1
  return null;
}

export function unlock(st, id, kind) {
  const k = `${id}:${kind}`;
  if (st.unlocked[k]) return null;
  if (st.energy <= 0) return '도청 에너지가 없어 (다음 회차에 충전)';
  st.energy -= 1;
  st.unlocked[k] = true;
  return null;
}

// ── 임무 ──────────────────────────────────────────
function makeMission(st) {
  const types = ['market', 'noloss', 'short'];
  const type = types[(((st.turn - st.start) % types.length) + types.length) % types.length]; // 연습 회차(음수)도 안전
  if (type === 'market') {
    const m = st.markets[st.turn % st.markets.length];
    return { type, key: m.key, text: `이번 주는 ${m.name} 시장에서 수익을 내라` };
  }
  if (type === 'noloss') return { type, text: '이번 주는 손실 없이 버텨라 (종목 1개 이상 보유)' };
  return { type, text: '공매도로 수익을 내라' };
}

function checkMission(mission, report) {
  if (mission.type === 'market') return (report.byMarket[mission.key] || 0) > 0;
  if (mission.type === 'noloss') return report.held && report.total >= 0;
  return report.shortPnl > 0;
}

// ── 예측 ──────────────────────────────────────────
// 문제는 지금 회차 데이터로만 만들고, 정답은 다음 회차 데이터로 채점한다 (미래 정보 누설 금지: 정답을 미리 저장하지 않음)
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
function makeQuiz(st) {
  const ms = st.markets, mk = (i) => ms[(st.turn + i) % ms.length];
  const q = [];
  const top = tradables(st, mk(0).key).slice(0, 4);
  if (top.length >= 2) q.push({ kind: 'top1', key: mk(0).key, text: `다음 회차 ${mk(0).name} 1위는?`, choices: top.map((b) => [b.id, b.name]) });
  const t1 = tradables(st, mk(1).key);
  if (t1.length) {
    const b = pickOne(t1);
    q.push({ kind: 'rank', key: mk(1).key, id: b.id, text: `${b.name} (지금 ${b.ranks?.[st.turn] ?? '?'}위), 다음 회차 순위는?`,
      choices: [['up', '오른다'], ['same', '그대로'], ['down', '내린다']] });
  }
  const t2 = tradables(st, mk(2).key);
  if (t2.length >= 2) {
    const i = Math.floor(Math.random() * (t2.length - 1)); // 붙어 있는 두 순위끼리 대결
    q.push({ kind: 'vs', key: mk(2).key, text: `다음 회차 ${mk(2).name} 점수가 더 높은 쪽은?`, choices: [t2[i], t2[i + 1]].map((b) => [b.id, b.name]) });
  }
  return q.map((x) => ({ ...x, pick: null }));
}
export const quizReward = (st) => Math.round(CONFIG.predictReward * (st.mods.quizMul ?? 1));
export const missionReward = (st) => Math.round(CONFIG.missionReward * (st.mods.missionMul ?? 1));
export function pick(st, i, v) { if (st.quiz[i]) st.quiz[i].pick = v; }

// t 회차 문제의 정답 (t+1 회차 데이터로 계산). 정답이 없으면 null
function quizAnswer(st, x, t) {
  const m = st.markets.find((mm) => mm.key === x.key);
  const B = (id) => m.brands.find((b) => b.id === id);
  if (x.kind === 'top1') return m.brands.find((b) => b.ranks?.[t + 1] === 1)?.id ?? null;
  if (x.kind === 'rank') {
    const b = B(x.id), r0 = b.ranks?.[t], r1 = b.ranks?.[t + 1];
    if (r1 == null) return 'down'; // 순위권 밖으로 밀려남
    return r1 < r0 ? 'up' : r1 > r0 ? 'down' : 'same';
  }
  const [a, b] = x.choices.map(([id]) => B(id).scores[t + 1] ?? -1);
  return a === b ? null : x.choices[a > b ? 0 : 1][0];
}

// ── AI별 추천: 그 주(week) 질문들에서 AI마다 이 브랜드를 몇 번 추천했고 평균 몇 위였나 (그 주 데이터만 → 미래 누설 없음) ──
export function aiVotes(questions, brandId, week) {
  const by = {};
  for (const q of questions) {
    const pts = q.points.filter((p) => p.week === week);
    for (const model of new Set(pts.map((p) => p.model))) { // 그 주에 답한 AI만 센다
      const v = (by[model] ||= { model, asked: 0, hit: 0, ranks: [] });
      v.asked += 1;
      const p = pts.find((x) => x.model === model && x.entity === brandId && x.mentioned);
      if (p) { v.hit += 1; if (p.rank) v.ranks.push(p.rank); }
    }
  }
  return Object.values(by).map(({ ranks, ...v }) => ({ ...v, avgRank: ranks.length ? ranks.reduce((s, x) => s + x, 0) / ranks.length : null }))
    .sort((x, y) => y.hit / y.asked - x.hit / x.asked || (x.avgRank ?? 99) - (y.avgRank ?? 99));
}

// AI 동향 힌트: 지난 회차보다 추천 비율이 오른 AI / 내린 AI (실제 데이터 검사: 맞을 때도 틀릴 때도 있음, 2026-12-21)
export function aiTrend(prev, now) {
  const before = Object.fromEntries(prev.map((v) => [v.model, v.hit / v.asked]));
  const ch = now.filter((v) => v.model in before).map((v) => ({ model: v.model, d: v.hit / v.asked - before[v.model] }));
  return { up: ch.filter((c) => c.d > 0).map((c) => c.model), down: ch.filter((c) => c.d < 0).map((c) => c.model) };
}
// 의견 일치: 전체 추천률이 높으면 다음 회차 점수가 덜 출렁였다 (카페 변동폭 5.7 vs 7.4)
export const aiCalm = (votes) => votes.reduce((s, v) => s + v.hit, 0) / votes.reduce((s, v) => s + v.asked, 0) >= CONFIG.aiCalmRate;

// ── 위험도: 이번 회차 AI 동의 비율 → 안정/보통/고위험. st.risk[시장|id] 에 이번 회차 것만 저장 (회차가 바뀌면 비움) ──
export function riskOf(votes) {
  if (!votes.length) return null;
  const { yes, of } = aiAgree(votes), r = yes / of;
  return r >= CONFIG.risk.stable ? 'stable' : r <= CONFIG.risk.high ? 'high' : 'normal';
}
export function setRisk(st, key, questions) {
  const wk = st.markets.find((m) => m.key === key).weeks[st.turn];
  for (const b of tradables(st, key)) { const lv = riskOf(aiVotes(questions, b.id, wk)); if (lv) st.risk[posKey(key, b.id)] = lv; }
}
export const riskAt = (st, key, id) => st.risk?.[posKey(key, id)] ?? 'normal';
// 예측 문제 하나의 보상 배율: 문제에 나온 브랜드 중 가장 큰 위험도 배율
export const quizRiskMul = (st, x) => Math.max(1, ...(x.id ? [x.id] : x.choices.map(([id]) => id)).map((id) => CONFIG.risk.quizMul[riskAt(st, x.key, id)]));

// ── 도청 종합 신호: 실제 데이터 3가지를 +1/0/-1 로 바꿔 합친다 (점수는 안 건드림, 힌트일 뿐) ──
// 순위 추세: 지금 회차 포함 최근 3회차 (같은 챕터 = 같은 방법론). 순위 밖(null)은 뺀다. 양수 = 순위가 올랐다
export function rankTrend(b, t) {
  const r = [t - 2, t - 1, t].filter((i) => i >= 0).map((i) => b.ranks?.[i]).filter((x) => x != null);
  return r.length >= 2 ? { from: r[0], to: r.at(-1), up: r[0] - r.at(-1) } : null;
}
export const aiAgree = (votes) => ({ yes: votes.filter((v) => v.hit).length, of: votes.length });
// trend = rankTrend 결과, agree/agreePrev = aiAgree 결과(지난 회차 없으면 null), articles = brandNews().articles (안 열었으면 null)
export function signal({ trend, agree, agreePrev, articles }) {
  const S = CONFIG.signal, sign = (d, k) => (d >= k ? 1 : d <= -k ? -1 : 0);
  const parts = [];
  parts.push({ k: 'rank', v: trend ? sign(trend.up, S.rankMove) : 0, text: trend ? `순위 ${trend.from}위 → ${trend.to}위 (최근 3회차)` : '순위 기록 부족' });
  parts.push({ k: 'ai', v: agreePrev ? sign(agree.yes - agreePrev.yes, S.agreeMove) : 0,
    text: `AI ${agree.of}곳 중 ${agree.yes}곳 추천${agreePrev ? ` (지난 회차 ${agreePrev.yes}곳)` : ' (지난 회차 기록 없음)'}` });
  if (articles?.length) {
    const good = articles.filter((a) => S.credibleTypes.includes(a.type)).length, r = good / articles.length;
    parts.push({ k: 'src', v: r >= S.credibleHi ? 1 : r <= S.credibleLo ? -1 : 0, text: `인용 기사 ${articles.length}개 중 언론·백과·공공 ${good}개 (${Math.round(r * 100)}%)` });
  } else parts.push({ k: 'src', v: 0, text: articles ? '인용 기사 없음' : '출처는 지구 신문 해독을 열면 반영' });
  const sum = parts.reduce((a, p) => a + p.v, 0), mixed = parts.some((p) => p.v > 0) && parts.some((p) => p.v < 0);
  return { parts, sum, level: mixed ? 'mixed' : sum >= S.strong ? 'strong' : 'weak' };
}

// ── 지구 신문 해독: 이 브랜드를 추천한 AI 답변들과, 그 답변들이 인용한 기사 (같은 기사는 몇 개 AI가 인용했는지로 묶음) ──
export function brandNews(answers, brandId) {
  const hit = answers.filter((a) => a.entities.some((e) => e.id === brandId));
  const arts = {};
  for (const a of hit) for (const c of a.citations) (arts[c.url] ||= { ...c, ais: new Set() }).ais.add(a.model);
  return { total: answers.length, answers: hit, articles: Object.values(arts).map(({ ais, ...c }) => ({ ...c, n: ais.size })).sort((x, y) => y.n - x.n) };
}
// 답변 원문에서 이 브랜드를 칭찬하는 문장 하나. 없으면 null (칭찬 아닌 문장을 보여주느니 안 보여준다)
// shortcut: 단어 목록으로 칭찬/비판을 가림 (API 에 감정 정보 없음, role 은 늘 'answer'). 틀린 문장이 보이면 목록에 단어 추가
const PRAISE = /추천|좋|인기|강점|장점|우세|대표|최고|만족|맛있|사랑받|탁월|뛰어나|가성비|편리|유명|풍부|강력|정석|대명사|선두|1위|꾸준|호평|적합|유용|강하|돋보|무난|안정적/;
const BAD = /단점|아쉽|비싸|비싼|불편|부족|떨어|문제|논란|감소|약하|약점|번역투|불만|느리|하지만|지만|반면|다만|주의|비추|별로|한계|부담|어렵|빠듯|없다|않|아니/;
const bare = (s) => s.replace(/\s/g, '').toLowerCase(); // AI마다 띄어쓰기·대소문자가 다름
export function quote(text, name, others = [], max = 90) {
  const line = text.split(/\n|(?<=[.!?])\s+/)
    .filter((s) => !/https?:|www\./.test(s)) // 링크 줄 제외
    .map((s) => s.replace(/\[\d+\]|\\/g, '').replace(/[*#|>`_]+/g, ' ').replace(/\s+/g, ' ').replace(/^[-•\d.)\s]+/, '').replace(/\s\d+\s?\.$/, '').trim())
    .find((s) => bare(s).includes(bare(name)) && !others.some((o) => bare(s).includes(bare(o))) // 다른 브랜드와 비교하는 문장은 제외
      && s.length > name.length + 15 && PRAISE.test(s) && !BAD.test(s));
  return line ? (line.length > max ? line.slice(0, max) + '…' : line) : null;
}

// ── 이벤트 카드 ──────────────────────────────────
// 덱을 섞어 한 장씩 뽑는다 → 덱이 빌 때까지 같은 카드가 다시 안 나온다
function drawCard(st) {
  if (!st.deck.length) st.deck = CARDS.map((c) => c.id).sort(() => Math.random() - 0.5); // shortcut: 살짝 치우친 섞기, 게임엔 충분
  st.giftQ = null;
  return st.deck.pop();
}
// 퀴즈 카드 문제: 이번 회차(미래 아님) 실제 점수 1위 + 점수가 더 낮은 2개를 섞는다. 동점은 오답 후보에서 뺀다
export function giftQuiz(st) {
  const m = st.markets[Math.floor(Math.random() * st.markets.length)];
  const list = tradables(st, m.key), top = list[0];
  if (!top) return { market: m.name, choices: [] };
  const others = list.filter((b) => b.scores[st.turn] < top.scores[st.turn]).sort(() => Math.random() - 0.5).slice(0, 2);
  return { market: m.name, answer: top.id, answerName: top.name,
    choices: [top, ...others].sort(() => Math.random() - 0.5).map((b) => ({ id: b.id, name: b.name })) };
}
export function currentCard(st) {
  const c = CARDS.find((x) => x.id === st.event);
  if (!c?.quiz) return c;
  const q = (st.giftQ ||= giftQuiz(st)); // 다시 그려도 보기 순서가 안 바뀌게 저장
  const options = q.choices.length > 1
    ? q.choices.map((b) => ({ label: b.name, run: (s) => (b.id === q.answer ? c.win(s) : c.lose(s, q.answerName)) }))
    : [{ label: '"그건 잘 모르겠습니다" (아무 일도 없다)' }]; // 시장에 비교할 종목이 없을 때
  return { ...c, text: c.text(q.market), options };
}
export const optionCost = (st, o) => (typeof o.cost === 'function' ? o.cost(myLandCost(st)) : o.cost ?? 0);
export function chooseEvent(st, i) {
  const o = currentCard(st)?.options[i];
  if (!o) return '카드가 없어';
  const c = optionCost(st, o);
  if (c > st.cash) return '현금이 부족해';
  st.cash -= c;
  if (o.help) st.stats.helps += 1;
  const r = o.run?.(st);
  st.eventMsg = typeof r === 'string' ? r : ''; // 퀴즈 카드만 결과 문구를 돌려준다 (다른 카드의 run 은 숫자를 돌려줄 수 있음)
  st.event = null;
  st.giftQ = null;
  if (st.land >= 100) st.ending = 'conquer';
  return null;
}

// ── 라이벌: 매 턴 '점수 1위 브랜드'에 전부 투자하고 일부는 땅을 산다 ──
function rivalAct(st) {
  const r = st.rival;
  r.cash += holdingsValue(st, r.pos); r.pos = {};
  const m = st.markets[st.turn % st.markets.length];
  const top = tradables(st, m.key)[0];
  let budget = r.cash * CONFIG.rivalLandShare;
  while (r.land < 100 && landCost(r.land) <= budget) { budget -= landCost(r.land); r.cash -= landCost(r.land); r.land++; }
  if (top) {
    const p = priceAt(top, st.turn);
    const q = Math.floor(r.cash / p);
    if (q > 0) { r.cash -= q * p; r.pos[posKey(m.key, top.id)] = q; }
  }
}

// ── 지구 AI 대개편: 챕터가 바뀌면 버전이 다른 점수끼리 비교할 수 없으므로, 보유 주식을 이번 챕터 마지막 주가로 강제 정산 ──
function reform(st) {
  const rows = Object.entries(st.pos).map(([k, q]) => {
    const [key, id] = splitKey(k), b = findBrand(st, key, id), p = priceAt(b, st.turn) ?? 0;
    return { name: b.name, qty: q, price: p, value: q * p };
  });
  st.cash += holdingsValue(st); st.pos = {};
  st.rival.cash += holdingsValue(st, st.rival.pos); st.rival.pos = {};
  const from = st.chapters[st.chapter].v;
  enterChapter(st, st.chapter + 1);
  return { from, to: st.chapters[st.chapter].v, chapter: st.chapter + 1, rows };
}

// ── 속보: t → t+1 실제 순위 변화 (모든 시장). 같은 챕터 안에서만 본다 (방법론이 같아야 비교 가능) ──
export function breakingNews(st, t) {
  const N = CONFIG.news.topN, inTop = (r) => r != null && r <= N, out = [];
  for (const m of st.markets) for (const b of m.brands) {
    const r0 = b.ranks?.[t], r1 = b.ranks?.[t + 1], held = !!st.pos[posKey(m.key, b.id)];
    const base = { market: m.name, name: b.name, slug: b.slug, r0, r1, held };
    if (inTop(r1) && b.ranks.slice(0, t + 1).every((r) => !inTop(r))) out.push({ ...base, kind: 'new' });
    else if (inTop(r0) && !inTop(r1)) out.push({ ...base, kind: 'drop' });
    else if (r0 != null && r1 != null && r0 - r1 >= CONFIG.news.surge) out.push({ ...base, kind: 'surge' });
  }
  return out.sort((a, b) => b.held - a.held || (a.r1 ?? 99) - (b.r1 ?? 99)).slice(0, CONFIG.news.max); // 내 종목 → 표에 보이는 높은 순위 먼저
}

// ── 다음 회차 ─────────────────────────────────────
export function nextTurn(st) {
  const t = st.turn;
  const report = { byMarket: {}, rows: [], total: 0, shortPnl: 0, held: Object.keys(st.pos).length > 0, week: st.markets[0].weeks[t + 1], version: st.markets[0].versions?.[t + 1], no: progress(st).now };
  for (const [k, q] of Object.entries(st.pos)) {
    const [key, id] = splitKey(k);
    const b = findBrand(st, key, id);
    const p0 = priceAt(b, t), p1 = priceAt(b, t + 1) ?? p0;
    const pnl = q * (p1 - p0);
    // 정산 화면에서 '왜' 벌었는지 보여주려고 순위·점수 변화를 API 값 그대로 담는다
    const risk = riskAt(st, key, id); // 산 회차(t)의 위험도
    const div = q > 0 ? Math.round(q * (CONFIG.dividend[b.ranks?.[t + 1] - 1] ?? 0) * CONFIG.risk.dividendMul[risk]) : 0; // 다음 회차 TOP3면 배당 (공매도는 없음)
    report.rows.push({ name: b.name, slug: b.slug, qty: q, p0, p1, pnl, div, risk, r0: b.ranks?.[t], r1: b.ranks?.[t + 1], s0: scoreAt(b, t), s1: b.scores[t + 1],
      hist: b.scores.slice(0, t + 2) }); // 개표 화면 차트용 (챕터가 바뀌어도 이 챕터 점수로 그리도록 복사)
    report.divCash = (report.divCash || 0) + div;
    report.byMarket[key] = (report.byMarket[key] || 0) + pnl;
    report.total += pnl;
    if (q < 0) report.shortPnl += pnl;
  }
  report.news = breakingNews(st, t);
  if (t === st.start) rivalAct(st); // 라이벌 첫 투자
  st.turn += 1;

  report.mission = st.mission;
  report.missionOk = checkMission(st.mission, report);
  report.missionCash = report.missionOk ? missionReward(st) : 0;
  st.cash += report.missionCash;
  report.divCash ||= 0;
  report.rent = st.land * CONFIG.landRent;
  report.quiz = st.quiz.map((x) => { const ans = quizAnswer(st, x, t); return { ...x, ans, ok: x.pick != null && x.pick === ans, mul: quizRiskMul(st, x) }; });
  report.quizCash = report.quiz.filter((x) => x.ok).reduce((a, x) => a + Math.round(quizReward(st) * x.mul), 0);
  st.risk = {}; // 위험도는 회차마다 새로 계산
  st.cash += report.divCash + report.rent + report.quizCash;
  Object.assign(st.stats, { stockPnl: st.stats.stockPnl + report.total, shortPnl: st.stats.shortPnl + report.shortPnl,
    quizAsked: st.stats.quizAsked + report.quiz.filter((x) => x.pick != null).length, quizOk: st.stats.quizOk + report.quiz.filter((x) => x.ok).length });
  st.lastReport = report;

  rivalAct(st);
  st.energy = energyMax(st);
  st.unlocked = {};
  st.mission = makeMission(st);
  st.quiz = makeQuiz(st);
  st.mods = st.pending; st.pending = {};
  st.event = drawCard(st);

  if (assets(st) <= 0 && st.upg.vault) { st.upg.vault = false; st.cash += CONFIG.vaultCash - assets(st); report.vault = true; } // 우주선 금고: 파산 1번 막고 총자산을 비상금만큼으로
  if (assets(st) <= 0) st.ending = 'bankrupt';
  else if (st.rival.land >= 100) st.ending = 'rival';
  else if (st.turn >= st.start + st.totalTurns) {
    if (st.chapter + 1 < st.chapters.length) report.reform = reform(st);
    else {
      // 시즌 끝: 남은 주식·현금으로 본부가 땅을 자동 매입 (타이머로 끝나서 땅으로 못 바꾸는 억울한 실패 방지)
      st.cash += holdingsValue(st); st.pos = {};
      const before = st.land;
      while (!buyLand(st));
      report.autoLand = st.land - before;
      st.ending = pickEnding(st);
    }
  }
  return report;
}

// ── 엔딩 판정: 조건별 참/거짓 → config 우선순위에서 처음 맞는 것 ──
export function endingChecks(st) {
  const E = CONFIG.endings, s = st.stats, traded = Object.keys(s.traded);
  const chicken = st.markets.find((m) => m.q === E.chickenQ)?.key;
  return {
    conquer: st.land >= 100,
    cat: s.churu >= E.catChuru,
    wolf: s.stockPnl > 0 && s.shortPnl >= E.wolfShare * s.stockPnl,
    aigod: s.quizAsked >= E.aigodMin && s.quizOk / s.quizAsked >= E.aigodRate,
    chicken: traded.length > 0 && traded.every((k) => k === chicken),
    friend: s.helps >= E.friendHelps,
    partial: st.land >= CONFIG.seasonGoalLand,
    recall: true,
  };
}
export const pickEnding = (st) => { const c = endingChecks(st); return CONFIG.endings.priority.find((k) => c[k]) ?? 'recall'; };

// ── 주간 챌린지: 최신 회차에서 브랜드 하나 찍기 → 다음 회차 데이터가 나오면 실제 점수 변화로 채점 ──
export const challengeWeek = (raw) => raw[0].weeks.at(-1);
// c = { market, id, week }. 아직 다음 회차가 없으면 null, 방법론 메이저 버전이 바뀌었거나 순위 밖이면 { void: true } (규칙 8)
export function judgeChallenge(raw, c) {
  const m = raw.find((x) => x.key === c.market), b = m?.brands.find((x) => String(x.id) === String(c.id)), i = m ? m.weeks.indexOf(c.week) : -1;
  if (!b || i < 0 || i >= m.weeks.length - 1) return null;
  const s0 = b.scores[i], s1 = b.scores[i + 1];
  if (major(m.versions?.[i]) !== major(m.versions?.[i + 1]) || s0 == null || s1 == null) return { void: true, week1: m.weeks[i + 1] };
  return { week1: m.weeks[i + 1], s0, s1, r0: b.ranks[i], r1: b.ranks[i + 1], pct: ((s1 - s0) / s0) * 100 };
}

// ── 이번 주 발견 (표지): 최신 회차 실제 점수·순위로 만든 사실 문장 + 근거 숫자. 지난 회차와 방법론 메이저 버전이 같을 때만 비교 (규칙 8) ──
export function weeklyFinds(raw) {
  const out = [];
  let up = null, down = null, streak = null;
  for (const m of raw) {
    const n = m.weeks.length - 1, p = n - 1;
    const same = p >= 0 && major(m.versions?.[p]) === major(m.versions?.[n]);
    for (const b of m.brands) {
      const s0 = b.scores[p], s1 = b.scores[n];
      if (same && s0 != null && s1 != null) {
        const d = Math.round((s1 - s0) * 10) / 10, x = { m, b, s0, s1, d };
        if (d > 0 && (!up || d > up.d)) up = x;
        if (d < 0 && (!down || d < down.d)) down = x;
      }
      let k = 0;
      while (n - k >= 0 && b.ranks[n - k] === 1 && major(m.versions?.[n - k]) === major(m.versions?.[n])) k++;
      if (k >= 2 && (!streak || k > streak.k)) streak = { m, b, k, from: m.weeks[n - k + 1] };
    }
  }
  if (up) out.push({ slug: up.b.slug, id: up.b.id, text: `${up.b.name}, ${up.m.label}에서 AI 추천 점수가 가장 크게 올랐다`, why: `${up.s0} → ${up.s1} (+${up.d})` });
  if (down) out.push({ slug: down.b.slug, id: down.b.id, text: `${down.b.name}, ${down.m.label}에서 AI 추천 점수가 가장 크게 내렸다`, why: `${down.s0} → ${down.s1} (${down.d})` });
  if (streak) out.push({ slug: streak.b.slug, id: streak.b.id, text: `${streak.b.name}, ${streak.m.label} AI 추천 1위 ${streak.k}회차 연속`, why: `${streak.from} 회차부터 계속 1위` });
  return out;
}

// 인용 주소 정리: 같은 페이지면 같은 문자열이 되게 www.·m.·추적 파라미터(utm 등)·#·끝 / 제거, 네이버 블로그 PostView 주소 통일
export function normUrl(u) {
  let x;
  try { x = new URL(u); } catch { return null; }
  const host = x.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (host === 'blog.naver.com' && x.searchParams.get('logNo')) return `blog.naver.com/${x.searchParams.get('blogId')}/${x.searchParams.get('logNo')}`;
  for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|srsltid|ref$|from$)/i.test(k)) x.searchParams.delete(k);
  const qs = x.searchParams.toString();
  return host + x.pathname.replace(/\/+$/, '') + (qs ? `?${qs}` : '');
}

// 외계인 연구소 보고서: AI 답변 속 인용을 겹쳐 봐야 보이는 사실 + 근거 숫자 (prerender 가 스냅샷으로 만들어 report.json 으로 내보냄)
// ms = [{ label, week, qs: [{ slug, text, answers: 그 주 normalizeResults }] }]
// 인용과 순위 변화는 "때문에"로 잇지 않는다: 함께 인용됐다까지만
export function labReport(ms) {
  const out = [];
  const week = ms.map((m) => m.week).sort().at(-1);
  // 질문마다 정리한 주소 → 인용한 AI 모음
  const Q = ms.flatMap((m) => m.qs.map((q) => {
    const pages = {};
    for (const a of q.answers) for (const c of a.citations) {
      const u = normUrl(c.url);
      if (u) (pages[u] ||= { url: c.url, title: c.title, domain: c.domain, ais: new Set() }).ais.add(a.model);
    }
    return { m, q, pages: Object.values(pages) };
  }));
  // 1) 같은 질문에 가장 많은 AI가 함께 인용한 페이지
  let best = null;
  for (const x of Q) for (const p of x.pages) if (!best || p.ais.size > best.p.ais.size) best = { ...x, p };
  if (best && best.p.ais.size >= 2) {
    const n3 = Q.filter((x) => x.pages.some((p) => p.ais.size >= 3)).length;
    out.push({ q: best.q.slug, url: best.p.url,
      text: `"${best.q.text}" 질문에 답한 AI ${best.q.answers.length}곳 중 ${best.p.ais.size}곳이 같은 페이지를 인용했다: ${best.p.domain.replace(/^(www|m)\./, '')}`,
      why: `${best.m.week} 측정 · ${best.m.label} · 질문 ${Q.length}개 중 AI 3곳 이상이 함께 인용한 페이지가 있는 질문 ${n3}개 · 주소의 www·m·utm·끝 슬래시를 정리해 비교`,
    });
  }
  // 2) AI 한 곳만 인용한 페이지 비율 (질문 안에서 센 페이지 수)
  const all = Q.flatMap((x) => x.pages), one = all.filter((p) => p.ais.size === 1).length;
  if (all.length) out.push({
    text: `AI 답변이 인용한 페이지 ${all.length}개 중 ${one}개(${Math.round(one / all.length * 100)}%)는 AI 한 곳만 인용했다. 같은 질문이어도 AI마다 보는 페이지가 거의 다르다`,
    why: `${week} 측정 · 질문 ${Q.length}개 · AI 답변 ${Q.reduce((t, x) => t + x.q.answers.length, 0)}개 (${ms.map((m) => m.label).join('·')}) · 같은 질문 안에서 주소의 www·m·utm·끝 슬래시를 정리해 비교`,
  });
  // 3) AI 답변이 근거로 인용한 출처의 성격 (최신 회차, 전 시장)
  const cites = Q.flatMap((x) => x.q.answers.flatMap((a) => a.citations));
  if (cites.length) {
    const share = (types) => Math.round(cites.filter((c) => types.includes(c.type)).length / cites.length * 100);
    const doms = {};
    for (const c of cites) doms[c.domain.replace(/^m\./, '')] = (doms[c.domain.replace(/^m\./, '')] || 0) + 1;
    const [top, k] = Object.entries(doms).sort((x, y) => y[1] - x[1])[0];
    out.push({
      text: `AI가 브랜드를 추천하며 인용한 출처 ${cites.length}개 중 블로그·포털·SNS·커뮤니티가 ${share(['portal', 'community', 'social'])}%, 언론은 ${share(['media'])}%뿐이다`,
      why: `${week} 측정 · 가장 많이 인용된 곳: ${top} ${k}번 · AI 답변 ${Q.reduce((t, x) => t + x.q.answers.length, 0)}개 (${ms.map((m) => m.label).join('·')})`,
    });
  }
  return out;
}

// 순위 번호가 건너뛰는지 (숨긴 중복 항목 등): 화면에 "원본 순위 그대로" 설명을 붙일지 판단. 순위 밖(null)은 무시
export function rankGap(ranks) {
  const r = ranks.filter((x) => x != null).sort((a, b) => a - b);
  return r.length > 0 && (r[0] > 1 || r.some((x, i) => i > 0 && x - r[i - 1] > 1));
}
export const rankGapNote = (hidden) => `순위 번호는 GenRank 원본 그대로라 건너뛸 수 있어요${hidden ? ' (기업용 요금제 등 같은 서비스의 중복 항목은 목록에서 제외)' : ''}.`;

// ── 3분 작전 (표지): 최신 회차 실제 AI 답변으로 만든 도청 문제 + 출처 추적 문제 + 베팅 브랜드 ──
// 같은 주·같은 seed 면 항상 같은 문제 (친구에게 보낸 링크에서 같은 문제를 재현하려고)
const rng = (seed) => { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
const shuffle = (a, r) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const MASK = '■■■';
const COMMON = ['떡볶이', '치킨', '커피', '버거', '카페', '피자', '만든', '잘하는집'];
const baseName = (n) => n.replace(/\s*\(.*?\)\s*/g, ' ').trim(); // "BBQ (제너시스BBQ)" → "BBQ"
// 브랜드 이름(띄어쓰기 단어 포함)이 든 어절을 통째로 가린다: "투썸플레이스는" → "■■■". 다 가렸는데 이름 앞 두 글자나 영문이 남으면 null (별칭·영문명으로 정답이 새는 문장은 안 씀)
// shortcut: "엽떡" 같은 줄임말은 못 잡음, 별칭 목록이 생기면 거기서 가릴 것
export function maskBrand(sentence, name) {
  const base = baseName(name), words = [base, base.replace(/\s+/g, ''), ...base.split(/\s+/).filter((w) => w.length >= 2 && !COMMON.includes(w))];
  if (!/^[가-힣]/.test(base) || !words.some((w) => sentence.includes(w))) return null;
  let s = sentence;
  for (const w of [...new Set(words)].sort((a, b) => b.length - a.length)) s = s.replace(new RegExp(`[\\p{L}\\p{N}]*${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\p{L}\\p{N}]*`, 'gu'), MASK);
  if (/[A-Za-z]{2,}/.test(s) || words.some((w) => s.includes(w.slice(0, 2)))) return null;
  return s;
}
const clean = (s) => s.replace(/\[[^\]]*\]/g, '').replace(/[*#`>|]/g, '').replace(/\s+/g, ' ').trim();

// ms = [{ key, label, week, brands: [{id, name, score, rank}] 최신 회차, qs: [{slug, text, answers: normalizeResults}] }]
// 돌려줌: { week, probs: [{type:'tap'|'track', ...}], bet: {market, id, name, s0} } — 문제가 하나도 없으면 null
export function makeOp(ms, seed = '') {
  const week = ms.map((m) => m.week).sort().at(-1), r = rng(`${week}|${seed}`);
  // 도청 후보: 답변이 추천한 브랜드(최신 회차 순위표에 있는 것)의 이름이 든 문장을 가려서 3지선다
  const taps = [];
  for (const m of ms) for (const q of m.qs) for (const a of q.answers) for (const e of a.entities) {
    const b = m.brands.find((x) => x.id === e.id && x.rank <= 12); // 그 주 12위 안만 (data.js history top=12): 나중에 순위표에 새로 들어온 브랜드 때문에 지난 회차 문제가 바뀌면 내기 링크가 어긋남
    if (!b) continue;
    for (const raw of a.text.split(/(?<=[.!?。])\s+|\n+/)) {
      const full = clean(raw);
      if (full.length > 140) continue;
      const masked = maskBrand(full, e.name);
      if (!masked || masked.replaceAll(MASK, '').replace(/[^가-힣\d]/g, '').length < 20) continue; // 단서가 될 글자가 너무 적은 문장 제외
      // 오답: 같은 질문에 다른 AI가 추천한 브랜드 (문장에 안 나오고, 정답·서로와 앞 두 글자가 다른 것)
      const head = (n) => baseName(n).slice(0, 2), others = [];
      for (const x of q.answers.flatMap((y) => y.entities)) {
        if (x.id === b.id || full.includes(head(x.name)) || [b, ...others].some((y) => head(y.name) === head(x.name))) continue;
        others.push({ id: x.id, name: baseName(x.name) });
      }
      if (others.length < 2) continue;
      taps.push({ type: 'tap', market: m.key, label: m.label, week: m.week, q: q.slug, qText: q.text, model: a.model, full, masked, answer: b.id, name: b.name, others });
      break; // 답변·브랜드 하나당 문장 하나
    }
  }
  // 출처 추적 후보: 같은 질문에 AI 3곳 이상이 함께 인용한 페이지가 하나뿐인 질문 → 그 페이지 + AI 한 곳만 인용한 다른 사이트 페이지 2개
  const tracks = [];
  for (const m of ms) for (const q of m.qs) {
    const pages = {};
    for (const a of q.answers) for (const c of a.citations) { const u = normUrl(c.url); if (u) (pages[u] ||= { ...c, ais: new Set() }).ais.add(a.model); }
    const list = Object.values(pages).sort((x, y) => y.ais.size - x.ais.size), top = list[0];
    if (!top || top.ais.size < 3 || list[1]?.ais.size === top.ais.size) continue;
    const dom = (p) => p.domain.replace(/^(www|m)\./, '');
    const singles = list.filter((p) => p.ais.size === 1 && dom(p) !== dom(top)).filter((p, i, a) => a.findIndex((x) => dom(x) === dom(p)) === i);
    if (singles.length < 2) continue;
    const pg = (p) => ({ url: p.url, title: p.title, domain: dom(p), ais: [...p.ais] });
    tracks.push({ type: 'track', market: m.key, label: m.label, week: m.week, q: q.slug, qText: q.text, answers: q.answers.length, top: pg(top), others: shuffle(singles, r).slice(0, 2).map(pg) });
  }
  // 도청 2문제(가능하면 다른 시장) + 추적 1문제, 추적할 질문이 없는 회차는 도청 문제로 대체
  const pool = shuffle(taps, r), probs = [];
  if (pool[0]) probs.push(pool[0]);
  const t2 = pool.find((x) => x.market !== pool[0].market) || pool.find((x) => x.answer !== pool[0].answer);
  if (t2) probs.push(t2);
  const track = shuffle(tracks, r)[0];
  if (track) probs.push(track);
  else { const t = pool.find((x) => !probs.some((p) => p.answer === x.answer)); if (t) probs.push(t); }
  if (!probs.length) return null;
  // 보기 순서·오답도 seed 로 고정
  for (const p of probs) p.choices = p.type === 'tap'
    ? shuffle([{ id: p.answer, name: p.name }, ...shuffle(p.others, r).slice(0, 2)], r)
    : shuffle([p.top, ...p.others], r);
  for (const p of probs) delete p.others;
  const t0 = probs.find((p) => p.type === 'tap'), bm = t0 && ms.find((m) => m.key === t0.market), bb = bm?.brands.find((x) => x.id === t0.answer);
  return { week, probs, bet: bb ? { market: bm.key, id: bb.id, name: bb.name, s0: bb.score, rank: bb.rank } : null };
}

// ── 커피 내기 링크: ?vs=2026-12-20.2.up (측정 주.맞힌 문제 수.베팅 방향). 이름 등 개인정보는 안 담음 ──
// 주소 값은 누구나 고칠 수 있으니 친구끼리 하는 내기용으로만 쓰고, 모양이 틀리면 null (화면이 깨지지 않게)
export function parseVs(v) {
  const m = /^(\d{4}-\d{2}-\d{2})\.(\d)\.(up|down)$/.exec(v || '');
  return m && !isNaN(Date.parse(m[1])) ? { week: m[1], score: Number(m[2]), dir: m[3] } : null;
}
export const vsParam = (week, score, dir) => `${week}.${score}.${dir}`;
// 최종 승자: 점수 = 맞힌 문제 + 베팅 적중 1점. 다음 회차가 아직 없으면 null, 채점 불가(순위 밖·방법론 버전 바뀜)면 { void }
export function judgeVs(raw, bet, week, me, friend) {
  const res = judgeChallenge(raw, { market: bet.market, id: bet.id, week });
  if (!res || res.void) return res;
  const hit = (dir) => (dir === 'up' ? res.s1 > res.s0 : res.s1 < res.s0);
  const a = me.score + (hit(me.dir) ? 1 : 0), b = friend.score + (hit(friend.dir) ? 1 : 0);
  return { ...res, me: a, friend: b, meHit: hit(me.dir), friendHit: hit(friend.dir), winner: a > b ? 'me' : a < b ? 'friend' : 'tie' };
}
