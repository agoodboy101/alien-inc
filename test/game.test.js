// 게임 규칙 자가 점검: node test/game.test.js (mock 데이터로 한 시즌을 끝까지 돌린다)
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { mockMarket } from '../src/mock.js';
import * as G from '../src/game.js';

const markets = CONFIG.markets.map((c) => ({ ...c, ...mockMarket(c) }));
const st = G.newGame(markets);

// A. 정산 행의 순위·점수는 데이터 그대로여야 한다
const key = st.markets[0].key;
const top = G.tradables(st, key)[0];
assert.equal(G.buy(st, key, top.id, 3), null);
const t = st.turn;
const r = G.nextTurn(st);
const row = r.rows[0];
assert.equal(row.r0, top.ranks[t]);
assert.equal(row.r1, top.ranks[t + 1]);
assert.equal(row.s0, top.scores[t]);
assert.equal(row.s1, top.scores[t + 1]);
assert.equal(row.pnl, 3 * (row.p1 - row.p0));
console.log('A 정산 예시:', `${row.name} ${row.r0}위→${row.r1}위, 점수 ${row.s0}→${row.s1} → 주가 ${row.p1 - row.p0} × 3주 = ${row.pnl}`);


// B. 예측·배당·임대료
{
  const s = G.newGame(markets);
  const k = s.markets[0].key, b1 = G.tradables(s, k)[0];
  G.buy(s, k, b1.id, 2);
  s.land = 5;
  s.quiz.forEach((x, i) => G.pick(s, i, x.choices[0][0]));
  const quiz = s.quiz.map((x) => ({ ...x })), t0 = s.turn, cash0 = s.cash;
  const rep = G.nextTurn(s);
  // 정답은 다음 회차 실제 데이터와 일치해야 한다
  const q0 = rep.quiz.find((x) => x.kind === 'top1');
  assert.equal(q0.ans, s.markets.find((m) => m.key === q0.key).brands.find((b) => b.ranks[t0 + 1] === 1)?.id ?? null);
  const want = CONFIG.dividend[b1.ranks[t0 + 1] - 1] ?? 0;
  assert.equal(rep.divCash, 2 * want);
  assert.equal(rep.rent, 5 * CONFIG.landRent);
  assert.equal(rep.quizCash, rep.quiz.filter((x) => x.ok).length * CONFIG.predictReward);
  assert.equal(s.cash, cash0 + rep.divCash + rep.rent + rep.quizCash + rep.missionCash);
  assert.equal(quiz.length, 3);
  console.log('B 예측:', rep.quiz.map((x) => `${x.text} → ${x.ok ? 'O' : 'X'}`).join(' / '), '· 배당', rep.divCash, '· 임대료', rep.rent);
}

// C. 이벤트 카드: 모든 카드·선택지가 돌아가고, 비용이 빠지고, 덱 안에서 중복이 없다
{
  const { CARDS } = await import('../src/events.js');
  assert.ok(CARDS.length >= 10);
  for (const c of CARDS) {
    const n = G.currentCard({ ...G.newGame(markets), event: c.id }).options.length;
    for (let i = 0; i < n; i++) {
      const s = G.newGame(markets); s.land = 3; s.event = c.id;
      const o = G.currentCard(s).options[i], cost = G.optionCost(s, o), cash0 = s.cash;
      assert.equal(G.chooseEvent(s, i), null, `${c.id}#${i}`);
      assert.equal(s.event, null);
      assert.ok(s.cash <= cash0 - cost + Math.max(CONFIG.events.supply, CONFIG.events.giftWin), `${c.id}#${i} 비용`);
    }
  }
  // 선물 퀴즈: 정답 = 이번 회차 실제 점수 1위, 오답 보기는 모두 점수가 더 낮다, 다시 그려도 보기가 같다
  {
    const s = G.newGame(markets); s.event = 'gift';
    const opts = G.currentCard(s).options.map((o) => o.label);
    assert.deepEqual(G.currentCard(s).options.map((o) => o.label), opts);
    const q = s.giftQ, m = s.markets.find((x) => x.name === q.market), top = G.tradables(s, m.key)[0];
    assert.equal(q.answer, top.id);
    for (const b of q.choices) if (b.id !== q.answer) assert.ok(G.findBrand(s, m.key, b.id).scores[s.turn] < top.scores[s.turn]);
    const right = q.choices.findIndex((b) => b.id === q.answer), cash0 = s.cash;
    G.chooseEvent(s, right);
    assert.equal(s.cash, cash0 + CONFIG.events.giftWin);
    assert.ok(s.eventMsg.includes('정답'));
  }
  const s = G.newGame(markets); s.cash = 0; s.event = 'press';
  assert.equal(G.chooseEvent(s, 0), '현금이 부족해');
  const s2 = G.newGame(markets); s2.event = 'sale'; G.chooseEvent(s2, 0);
  assert.equal(G.myLandCost(s2), Math.round(G.landCost(0) * CONFIG.events.saleMul));
  const s3 = G.newGame(markets), seen = [];
  for (let i = 0; i < 5; i++) { G.nextTurn(s3); seen.push(s3.event); }
  assert.equal(new Set(seen).size, seen.length);
  console.log('C 카드 순서:', seen.join(', '));
}

// D. 챕터: mock 은 v4 / v7 두 블록 → 챕터 2개, 바뀔 때 강제 정산
{
  const s = G.newGame(markets);
  assert.equal(s.chapters.length, 2);
  assert.deepEqual(s.chapters.map((c) => c.v), ['4', '7']);
  const k = s.markets[0].key;
  let rep;
  while (!(rep = G.nextTurn(s)).reform && !s.ending) {
    // 챕터 1 마지막 회차 직전에 사 둔다
    if (s.turn === s.start + s.totalTurns - 1) G.buy(s, k, G.tradables(s, k)[0].id, 2);
    s.event = null;
  }
  assert.ok(rep.reform, '챕터 전환이 일어나야 함');
  const f = rep.reform;
  assert.equal(s.chapter, 1);
  assert.deepEqual(s.pos, {});
  assert.equal(f.rows.length, 1);
  // 새 챕터의 모든 회차는 같은 메이저 버전
  assert.ok(s.markets[0].versions.every((v) => v.startsWith('7')));
  assert.ok(!s.ending);
  console.log('D 대개편:', `v${f.from}→v${f.to}, 정산`, f.rows.map((x) => `${x.name} ${x.qty}주×${x.price}=${x.value}`).join(', '), '· 진행', JSON.stringify(G.progress(s)));
}

// 신문 해독: 실제 results 응답 모양(값은 가짜)으로 normalizeResults · brandNews · quote 확인
{
  const { normalizeResults } = await import('../src/data.js');
  const W = '2026-12-20';
  const raw = { week_start: W, responses: [
    { model_id: 'gpt', week_start: W, status: 'ok', response_text: '**추천**\n1. 스타벅스는 좌석이 많다. 메가커피는 싸다.', entities: [{ id: 's', name: '스타벅스', rank: 1 }, { id: 'm', name: '메가커피', rank: 2 }],
      citations: [{ url: 'https://a.example/1', domain: 'a.example', title: '카페 비교', type: 'portal' }, { url: 'javascript:alert(1)', domain: 'c.example', title: null }] },
    { model_id: 'claude', week_start: W, status: 'ok', response_text: '스타벅스 추천', entities: [{ id: 's', name: '스타벅스', rank: 1 }],
      citations: [{ url: 'https://a.example/1', domain: 'a.example', title: '카페 비교', type: 'portal' }] },
    { model_id: 'gem', week_start: W, status: 'error', response_text: '', entities: [{ id: 'm', name: '메가커피', rank: 1 }], citations: [] },
    { model_id: 'old', week_start: '2026-12-13', status: 'ok', response_text: '', entities: [{ id: 'm', name: '메가커피', rank: 1 }], citations: [] },
  ] };
  const ans = normalizeResults(raw, W);
  assert.deepEqual(ans.map((a) => a.model), ['gpt', 'claude']); // 실패 답변·다른 주 답변은 빠짐 (규칙 7)
  assert.deepEqual(ans[0].citations[1], { title: 'c.example', url: 'https://c.example', domain: 'c.example', type: 'other' }); // 이상한 링크·빈 제목 → 사이트
  const s = G.brandNews(ans, 's'), m = G.brandNews(ans, 'm');
  assert.equal(s.total, 2); assert.equal(s.answers.length, 2); assert.equal(m.answers.length, 1);
  assert.deepEqual(s.articles.map((a) => [a.url, a.n]), [['https://a.example/1', 2], ['https://c.example', 1]]); // 같은 기사는 합치고 AI 수로 정렬
  assert.equal(G.quote(ans[0].text, '메가커피'), null); // 짧고 칭찬 없음
  assert.equal(G.quote(ans[0].text, '폴바셋'), null);
  assert.equal(G.quote('- **동대문엽기떡볶이(엽떡)**: 매운 떡볶이의 대명사로 인기가 많다. [3]', '동대문 엽기떡볶이'), '동대문엽기떡볶이(엽떡) : 매운 떡볶이의 대명사로 인기가 많다.'); // 띄어쓰기 달라도 찾고 각주 지움
  assert.equal(G.quote('Claude가 우세했고, ChatGPT는 번역투가 반복된다고 봤습니다.', 'ChatGPT'), null); // 비판 문장 제외
  assert.equal(G.quote('ChatGPT는 범용으로 좋고 Claude는 글쓰기가 강하다는 평가입니다.', 'ChatGPT', ['Claude']), null); // 비교 문장 제외
  assert.equal(G.quote('맥도날드는 메뉴가 다양하고 무난한 선택이지만 굳이 갈 이유가 없다는 의견도 있다.', '맥도날드'), null); // 칭찬+비판 섞이면 제외
  assert.equal(G.quote('[0] [BBQ 추천 순위 최고](https://x.example/a)', 'BBQ'), null); // 링크 줄 제외
  assert.equal(G.quote('bhc는 뿌링클로 유명하고 가맹점도 꾸준히 늘어난 인기 브랜드다.', 'BHC'), 'bhc는 뿌링클로 유명하고 가맹점도 꾸준히 늘어난 인기 브랜드다.'); // 대소문자 무시
  console.log('news OK');
}

// 튜토리얼: 연습은 시즌 시작 전 과거 회차에서, 실전과 따로
{
  const p = G.newPractice(markets);
  assert.ok(p.start > 0);
  assert.equal(p.turn, p.start - 1); // 실전 1회차 결과를 미리 보여주지 않음
  const k = p.markets[0].key;
  G.buy(p, k, G.tradables(p, k)[0].id, 5);
  const rep = G.nextTurn(p);
  assert.ok(!rep.reform && !p.ending);
  const real = G.newGame(markets);
  assert.equal(real.cash, CONFIG.startCash);
  assert.deepEqual(real.pos, {});
  console.log('튜토리얼 OK: 연습 주', rep.week, '/ 실전 첫 주', real.markets[0].weeks[real.turn]);
}

// 시즌 끝 자동 매입: 주식이 남지 않고, 남은 현금은 땅 1% 값보다 적다
{
  const s = G.newGame(markets);
  while (!s.ending) { const k = s.markets[0].key; G.buy(s, k, G.tradables(s, k)[0].id, 1); s.event = null; G.nextTurn(s); }
  if (['partial', 'recall'].includes(s.ending)) {
    assert.deepEqual(s.pos, {});
    assert.ok(s.cash < G.myLandCost(s));
    console.log('자동 매입:', s.lastReport.autoLand + '%', '→ 최종', s.land + '%', s.ending);
  }
}

// 브랜드 수 제한: 상위 maxBrands 개 + 보유 종목
{
  const s = G.newGame(markets), k = s.markets[0].key;
  const save = CONFIG.maxBrands; CONFIG.maxBrands = 3;
  const list = G.tradables(s, k);
  assert.equal(list.length, 3);
  const all = s.markets[0].brands.filter((b) => b.scores[s.turn] != null).sort((a, b) => b.scores[s.turn] - a.scores[s.turn]);
  CONFIG.maxBrands = 10; G.buy(s, k, all[4].id, 1); CONFIG.maxBrands = 3;
  assert.ok(G.tradables(s, k).some((b) => b.id === all[4].id), '보유 종목은 남아야 함');
  CONFIG.maxBrands = save;
}

// AI별 추천: 그 주 데이터만 세고, AI마다 추천 비율·평균 순위
{
  const { normalizeQuestionHistory } = await import('../src/data.js');
  const pts = normalizeQuestionHistory({ points: [
    { week_start: 'W1', entity_id: 'x', model_id: 'gpt', mentioned: true, rank: 2 },
    { week_start: 'W1', entity_id: 'y', model_id: 'gpt', mentioned: true, rank: 1 },
    { week_start: 'W1', entity_id: 'x', model_id: 'claude', mentioned: false, rank: null },
    { week_start: 'W2', entity_id: 'x', model_id: 'claude', mentioned: true, rank: 1 }, // 다음 주 = 미래, 세면 안 됨
  ] });
  const q2 = [{ week: 'W1', entity: 'x', model: 'gpt', mentioned: true, rank: 4 }];
  const v = G.aiVotes([{ points: pts }, { points: q2 }], 'x', 'W1');
  assert.deepEqual(v, [{ model: 'gpt', asked: 2, hit: 2, avgRank: 3 }, { model: 'claude', asked: 1, hit: 0, avgRank: null }]);
  const t = G.aiTrend([{ model: 'gpt', asked: 2, hit: 1 }, { model: 'claude', asked: 2, hit: 2 }, { model: 'old', asked: 1, hit: 0 }], v);
  assert.deepEqual(t, { up: ['gpt'], down: ['claude'] }); // 지난 회차에 없던 AI는 비교 안 함
  assert.deepEqual(G.aiTrend([], v), { up: [], down: [] });
  assert.equal(G.aiCalm(v), true); // 3개 중 2개 = 67% ≥ 60%
  assert.equal(G.aiCalm([{ asked: 3, hit: 1 }]), false);
  console.log('AI별 추천 OK');
}
// 업그레이드 상점
{
  const u = G.newGame(st.raw), cost = CONFIG.upgrades.antenna.cost;
  u.cash = cost + 10;
  assert.equal(G.buyUpgrade(u, 'antenna'), null);
  assert.equal(u.cash, 10); assert.equal(u.energy, CONFIG.energyPerTurn + 1); // 산 회차부터 +1
  assert.equal(G.buyUpgrade(u, 'antenna'), '이미 갖고 있어');
  assert.equal(G.buyUpgrade(u, 'vault'), '현금이 부족해');
  G.nextTurn(u); assert.equal(u.energy, CONFIG.energyPerTurn + 1); // 다음 회차에도 +1
  // 금고: 파산 1번 막기
  const v = G.newGame(st.raw); v.upg.vault = true; v.cash = -1e9;
  G.nextTurn(v); assert.equal(v.ending, null); assert.equal(v.lastReport.vault, true); assert.equal(v.upg.vault, false); assert.equal(G.assets(v), CONFIG.vaultCash);
  v.cash = -1e9; G.nextTurn(v); assert.equal(v.ending, 'bankrupt'); // 두 번째는 못 막음
  console.log('업그레이드 OK');
}
// 주간 챌린지
{
  const raw = [{ key: 'k', weeks: ['W1', 'W2', 'W3'], versions: ['4.1', '4.2', '7.0'], brands: [{ id: 'b', scores: [100, 110, 50], ranks: [2, 1, 3] }] }];
  assert.equal(G.challengeWeek(raw), 'W3');
  assert.equal(G.judgeChallenge(raw, { market: 'k', id: 'b', week: 'W3' }), null); // 다음 회차 아직 없음
  const r = G.judgeChallenge(raw, { market: 'k', id: 'b', week: 'W1' });
  assert.deepEqual([r.week1, r.s0, r.s1, r.r0, r.r1, Math.round(r.pct)], ['W2', 100, 110, 2, 1, 10]);
  assert.equal(G.judgeChallenge(raw, { market: 'k', id: 'b', week: 'W2' }).void, true); // 4.x → 7.x 는 비교 안 함
  assert.equal(G.judgeChallenge(raw, { market: 'x', id: 'b', week: 'W1' }), null); // 없는 시장
  console.log('챌린지 OK');
}
// 도청 종합 신호: 근거 숫자가 판정과 맞는지
{
  const b = { ranks: [5, null, 4, 2] };
  assert.deepEqual(G.rankTrend(b, 3), { from: 4, to: 2, up: 2 }); // 최근 3회차만, 순위 밖은 뺌
  assert.equal(G.rankTrend({ ranks: [3] }, 0), null);
  const art = (type) => ({ type });
  const s1 = G.signal({ trend: { from: 4, to: 2, up: 2 }, agree: { yes: 5, of: 6 }, agreePrev: { yes: 3, of: 6 }, articles: [art('media'), art('portal')] });
  assert.equal(s1.level, 'strong');
  const s2 = G.signal({ trend: { from: 2, to: 4, up: -2 }, agree: { yes: 5, of: 6 }, agreePrev: { yes: 3, of: 6 }, articles: null });
  assert.equal(s2.level, 'mixed');
  const s3 = G.signal({ trend: null, agree: { yes: 2, of: 6 }, agreePrev: null, articles: null });
  assert.equal(s3.level, 'weak');
  assert.equal(s3.parts[1].text, 'AI 6곳 중 2곳 추천 (지난 회차 기록 없음)');
  console.log('종합 신호 OK');
}
// 속보: 실제 순위 변화로만
{
  const N = CONFIG.news.topN;
  const s = { pos: {}, markets: [{ key: 'k', name: 'M', brands: [
    { id: 'a', name: 'A', ranks: [N + 3, N + 2, 2] },   // 처음 TOP N → 신규 상장
    { id: 'b', name: 'B', ranks: [1, 2, N + 1] },       // TOP N 밖으로 → 폐지 위기
    { id: 'c', name: 'C', ranks: [3, N, N - 3] },       // 3계단 상승 → 급등
    { id: 'd', name: 'D', ranks: [4, 4, 4] } ] }] };
  assert.deepEqual(G.breakingNews(s, 1).map((n) => `${n.kind}:${n.name}`).sort(), ['drop:B', 'new:A', 'surge:C']);
  console.log('속보 OK');
}
// 위험도: AI 동의 비율 → 배지, 고위험은 배당 없음 + 예측 보상 배율
{
  const v = (hit) => ({ hit, asked: 3 });
  assert.equal(G.riskOf([v(1), v(1), v(1), v(0)]), 'stable');
  assert.equal(G.riskOf([v(1), v(0), v(0), v(0)]), 'high');
  assert.equal(G.riskOf([v(1), v(1), v(0), v(0)]), 'normal');
  assert.equal(G.riskOf([]), null);
  const s = G.newGame(markets), k = s.markets[0].key, b = G.tradables(s, k)[0];
  const { mockAiAnswers } = await import('../src/mock.js');
  G.setRisk(s, k, mockAiAnswers(s.markets[0]));
  assert.ok(['stable', 'normal', 'high'].includes(G.riskAt(s, k, b.id)));
  s.risk[`${k}|${b.id}`] = 'high';
  assert.equal(G.quizRiskMul(s, { key: k, id: b.id }), CONFIG.risk.quizMul.high);
  assert.equal(G.quizRiskMul(s, { key: k, choices: [['nope', 'x']] }), 1);
  G.buy(s, k, b.id, 2);
  const rep = G.nextTurn(s);
  assert.equal(rep.rows[0].div, 0, '고위험은 배당 없음');
  assert.deepEqual(s.risk, {}, '회차가 바뀌면 위험도 초기화');
  console.log('위험도 OK');
}
// 엔딩: 조건별 판정 + 우선순위
{
  const E = CONFIG.endings, base = () => { const s = G.newGame(markets); s.land = 10; return s; };
  const chickenKey = markets.find((m) => m.q === E.chickenQ).key, otherKey = markets.find((m) => m.q !== E.chickenQ).key;
  const cases = [
    ['recall', () => {}],
    ['partial', (s) => { s.land = CONFIG.seasonGoalLand; }],
    ['wolf', (s) => { s.stats.stockPnl = 1000; s.stats.shortPnl = 500; }],
    ['aigod', (s) => { s.stats.quizAsked = 12; s.stats.quizOk = 11; }],
    ['chicken', (s) => { s.stats.traded[chickenKey] = true; }],
    ['friend', (s) => { s.stats.helps = E.friendHelps; }],
    ['cat', (s) => { s.stats.churu = E.catChuru; }],
    ['conquer', (s) => { s.land = 100; }],
  ];
  for (const [want, set] of cases) { const s = base(); set(s); assert.equal(G.pickEnding(s), want, want); }
  const no = base(); no.stats.traded[chickenKey] = true; no.stats.traded[otherKey] = true; assert.equal(G.pickEnding(no), 'recall', '다른 시장도 거래하면 치킨 교주 아님');
  const few = base(); few.stats.quizAsked = 2; few.stats.quizOk = 2; assert.equal(G.pickEnding(few), 'recall', '너무 적게 답하면 AI의 신 아님');
  const both = base(); both.stats.churu = 3; both.stats.helps = 9; assert.equal(G.pickEnding(both), E.priority.indexOf('cat') < E.priority.indexOf('friend') ? 'cat' : 'friend', '우선순위');
  // 기록이 실제로 쌓이는지: 츄르·돕는 선택·거래·예측
  const s = G.newGame(markets); s.event = 'cat'; G.chooseEvent(s, 0);
  assert.deepEqual([s.stats.churu, s.stats.helps, s.deck.includes('cat')], [1, 1, true], '츄르 주면 고양이가 덱으로 돌아옴');
  G.buy(s, chickenKey, G.tradables(s, chickenKey)[0].id, 1);
  s.quiz.forEach((x, i) => G.pick(s, i, x.choices[0][0]));
  const asked = s.quiz.length; G.nextTurn(s);
  assert.deepEqual([Object.keys(s.stats.traded), s.stats.quizAsked], [[chickenKey], asked]);
  console.log('엔딩 판정 OK');
}
// 시즌 끝까지
while (!st.ending) G.nextTurn(st);
console.log('엔딩:', st.ending, '· 현금', st.cash);
console.log('OK');
// 이번 주 발견: 같은 메이저 버전 회차끼리만 비교
{
  const raw = [{ key: 'k', label: '카페', weeks: ['W1', 'W2', 'W3'], versions: ['7.0', '7.1', '7.2'], brands: [
    { id: 'a', name: 'A', scores: [100, 110, 120.5], ranks: [1, 1, 1] },
    { id: 'b', name: 'B', scores: [90, 95, 80], ranks: [2, 2, 2] },
    { id: 'c', name: 'C', scores: [null, 50, 53], ranks: [null, 3, 3] }] }];
  const f = G.weeklyFinds(raw);
  assert.deepEqual(f.map((x) => x.why), ['110 → 120.5 (+10.5)', '95 → 80 (-15)', 'W1 회차부터 계속 1위']);
  raw[0].versions = ['4.3', '4.3', '7.0']; // 버전이 바뀐 회차는 비교 안 함
  assert.deepEqual(G.weeklyFinds(raw), []);
  console.log('이번 주 발견 OK');
}
// 순위 건너뜀 판단
{
  assert.equal(G.rankGap([1, 2, 3]), false);
  assert.equal(G.rankGap([3, 1, 2, null]), false); // 순서·순위 밖 무시
  assert.equal(G.rankGap([1, 2, 4]), true);
  assert.equal(G.rankGap([2, 3]), true); // 1위가 빠짐
  assert.equal(G.rankGap([]), false);
  console.log('순위 건너뜀 OK');
}
// 외계인 연구소 보고서: 같은 질문에 함께 인용된 페이지, AI 한 곳만 인용한 비율, 출처 성격
{
  assert.equal(G.normUrl('https://www.a.com/x/?utm_source=g#top'), G.normUrl('https://m.a.com/x'));
  assert.equal(G.normUrl('https://m.blog.naver.com/PostView.naver?blogId=ab&logNo=12'), 'blog.naver.com/ab/12');
  assert.equal(G.normUrl('notaurl'), null);
  const c = (url, type = 'other') => ({ url, domain: new URL(url).hostname, title: 't', type });
  const qs = [
    { slug: 'q1', text: '치킨', answers: [
      { model: 'x', citations: [c('https://www.p.com/a/'), c('https://news.com/1', 'media')] },
      { model: 'y', citations: [c('https://p.com/a?utm_source=z'), c('https://m.blog.naver.com/b/1', 'portal')] },
      { model: 'z', citations: [c('https://m.p.com/a')] }] },
    { slug: 'q2', text: '커피', answers: [{ model: 'x', citations: [c('https://p.com/a')] }, { model: 'y', citations: [] }] }, // 질문이 다르면 따로 센다
  ];
  const f = G.labReport([{ label: '시장', week: 'W1', qs }]);
  assert.equal(f[0].q, 'q1'); assert.match(f[0].text, /"치킨" 질문에 답한 AI 3곳 중 3곳이 같은 페이지를 인용했다: p\.com/);
  assert.match(f[0].why, /W1 측정 · 시장 · 질문 2개 중 AI 3곳 이상이 함께 인용한 페이지가 있는 질문 1개/);
  assert.match(f[1].text, /페이지 4개 중 3개\(75%\)는 AI 한 곳만/);
  assert.match(f[2].text, /출처 6개 중 블로그·포털·SNS·커뮤니티가 17%, 언론은 17%/);
  console.log('연구소 보고서 OK');
}

// 3분 작전: 이름 가리기 (어절째 가림, 별칭·영문이 남으면 안 씀) + 문제 만들기 (같은 seed = 같은 문제, 추적할 질문 없으면 도청으로 대체)
{
  assert.equal(G.maskBrand('요즘은 투썸플레이스는 케이크가 유명해요', '투썸'), '요즘은 ■■■ 케이크가 유명해요');
  assert.equal(G.maskBrand('동대문엽기떡볶이는 매운맛이 강해요', '동대문 엽기떡볶이'), '■■■ 매운맛이 강해요');
  assert.equal(G.maskBrand('메가커피와 메가MGC커피는 같은 곳', '메가커피'), null); // 가린 뒤에도 "메가"가 남음
  assert.equal(G.maskBrand('스타벅스(Starbucks)는 가장 큰 곳', '스타벅스'), null); // 영문명이 남음
  assert.equal(G.maskBrand('BBQ는 치킨 1위', 'BBQ'), null); // 영문 이름 브랜드는 문제로 안 씀
  assert.equal(G.maskBrand('다른 브랜드 이야기', '투썸'), null);
  const ans = (model, text, ents, urls) => ({ model, text, entities: ents.map(([name, id]) => ({ id, name, rank: 1 })), citations: urls.map((u) => ({ url: u, domain: new URL(u).hostname, title: u, type: 'other' })) });
  const A = ['가나다커피', 'a'], B = ['라마바커피', 'b'], C = ['사아자커피', 'c'], D = ['차카타커피', 'd'];
  const mk = (urls) => [{ key: 'cafe', label: '카페', week: 'W1', brands: [A, B, C, D].map(([name, id], i) => ({ id, name, score: 100 - i, rank: i + 1 })),
    qs: [{ slug: 'q1', text: '카페 추천', answers: [
      ans('x', '가나다커피는 가맹점 수가 가장 많고 가격이 저렴해서 학생들이 많이 찾는 곳입니다.', [A, B, C], urls[0]),
      ans('y', '라마바커피는 디저트 메뉴가 다양하고 매장이 넓어서 오래 머물기 좋은 곳입니다.', [B, C, D], urls[1]),
      ans('z', '사아자커피는 원두 품질이 좋고 라테 맛이 진해서 커피 애호가들이 좋아합니다.', [C, A, D], urls[2])] }] }];
  const shared = 'https://www.p.com/rank/';
  const ms = mk([[shared, 'https://a1.com/1'], [shared + '?utm_source=x', 'https://b1.com/1'], ['https://m.p.com/rank', 'https://c1.com/1']]);
  const o = G.makeOp(ms, 's');
  assert.deepEqual(G.makeOp(ms, 's'), o); // 같은 seed 면 같은 문제
  // 다음 회차에 새 브랜드가 순위표에 들어와도(그 주엔 13위 밖) 지난 회차 문제는 그대로 (내기 링크)
  const late = structuredClone(ms); late[0].brands.unshift({ id: 'n', name: '하파타커피', score: 1, rank: 13 });
  late[0].qs[0].answers[0].text += ' 하파타커피는 새로 생긴 곳이지만 매장이 깔끔해서 요즘 손님이 많이 늘었습니다.'; late[0].qs[0].answers[0].entities.push({ id: 'n', name: '하파타커피', rank: 4 });
  const now = structuredClone(late); now[0].brands.shift();
  for (const s of ['s', 't', 'u', 'v']) assert.deepEqual(G.makeOp(late, s), G.makeOp(now, s));
  assert.deepEqual(o.probs.map((p) => p.type), ['tap', 'tap', 'track']);
  for (const p of o.probs.filter((x) => x.type === 'tap')) {
    assert.ok(!p.masked.includes(p.name) && p.masked.includes('■■■'));
    assert.equal(p.choices.length, 3); assert.ok(p.choices.some((c) => c.id === p.answer));
  }
  const t = o.probs[2];
  assert.equal(t.top.ais.length, 3); assert.equal(t.choices.length, 3); // www·m·utm·끝 슬래시를 정리하면 AI 3곳이 같은 페이지
  assert.ok(o.bet && o.bet.id === o.probs[0].answer);
  const o2 = G.makeOp(mk([[shared, 'https://a1.com/1'], ['https://b1.com/1'], ['https://c1.com/1']]), 's'); // 함께 인용 2곳뿐 → 추적 대신 도청
  assert.deepEqual(o2.probs.map((p) => p.type), ['tap', 'tap', 'tap']);
  console.log('3분 작전 OK');
}

// 커피 내기 링크: 주소 검사 + 최종 승자
{
  assert.deepEqual(G.parseVs('2026-12-20.2.up'), { week: '2026-12-20', score: 2, dir: 'up' });
  for (const bad of ['', null, '2026-12-20.2', '2026-12-20.12.up', '2026-13-45.1.up', '2026-12-20.1.sideways', '<script>.1.up']) assert.equal(G.parseVs(bad), null);
  assert.equal(G.vsParam('2026-12-20', 3, 'down'), '2026-12-20.3.down');
  const raw = [{ key: 'm', weeks: ['W1', 'W2'], versions: ['7.1', '7.2'], brands: [{ id: 'a', scores: [100, 105], ranks: [2, 1] }] }];
  const bet = { market: 'm', id: 'a' };
  const r = G.judgeVs(raw, bet, 'W1', { score: 1, dir: 'up' }, { score: 2, dir: 'down' });
  assert.deepEqual([r.me, r.friend, r.winner], [2, 2, 'tie']); // 나 1+적중 1, 친구 2+빗나감 0
  assert.equal(G.judgeVs(raw, bet, 'W1', { score: 2, dir: 'up' }, { score: 2, dir: 'down' }).winner, 'me');
  assert.equal(G.judgeVs(raw, bet, 'W2', { score: 2, dir: 'up' }, { score: 2, dir: 'down' }), null); // 다음 회차 아직 없음
  raw[0].versions = ['4.3', '7.0'];
  assert.ok(G.judgeVs(raw, bet, 'W1', { score: 2, dir: 'up' }, { score: 2, dir: 'down' }).void); // 방법론 버전이 바뀌면 채점 안 함
  console.log('커피 내기 OK');
}
