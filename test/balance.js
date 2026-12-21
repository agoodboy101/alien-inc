// 밸런스 시뮬레이터: node test/balance.js ['{"landBaseCost":500}']
// 플레이 방식별(안 함/1위만/추세/미래 앎)로 시즌을 300번씩 돌려 엔딩 분포를 본다. 실제 데이터는 npm start 캐시에서 읽음 (API 호출 없음)
import fs from 'node:fs'; import crypto from 'node:crypto';
const R = new URL('../src/', import.meta.url).href;
const { CONFIG } = await import(R + 'config.js');
Object.assign(CONFIG, JSON.parse(process.argv[2] || '{}'));
const G = await import(R + 'game.js'); const { mockMarket } = await import(R + 'mock.js'); const { normalizeHistory } = await import(R + 'data.js');
const cache = 'node_modules/.cache/genrank/';
let real = null;
try { real = CONFIG.markets.map((c) => {
  const q = '?' + new URLSearchParams({ path: `/categories/${c.key}/history`, language: 'ko', weeks: 26, top: 12 });
  const f = cache + crypto.createHash('md5').update(q).digest('hex') + '.json';
  const h = normalizeHistory(JSON.parse(fs.readFileSync(f, 'utf8'))); h.brands = h.brands.filter((b) => !c.hide?.includes(b.name));
  return { ...c, name: c.label, ...h, matrix: null };
}); } catch { console.log('실제 데이터 캐시 없음 → mock 만 (npm start 를 한 번 실행하면 생김)'); }
const mock = CONFIG.markets.map((c) => ({ ...c, ...mockMarket(c) }));

const allPos = (st) => Object.keys(st.pos);
function sellAll(st) { for (const k of allPos(st)) { const [key, id] = k.split('|'); const q = st.pos[k]; q > 0 ? G.sell(st, key, id, q) : G.buy(st, key, id, -q); } }
function landAll(st) { while (!G.buyLand(st)); }
function quiz(st, smart) { st.quiz.forEach((x, i) => G.pick(st, i, x.choices[Math.floor(Math.random() * x.choices.length)][0])); }
const gain = (st, key, b) => (b.scores[st.turn + 1] ?? b.scores[st.turn]) - b.scores[st.turn];

const S = {
  // 아무것도 안 하고 시작하자마자 땅만 산다
  idle: { turn(st) { if (st.turn === st.start && st.chapter === 0) landAll(st); } },
  // 보통 사람: 매 회차 이번 임무 시장(없으면 첫 시장)의 1위를 현금 70%로 산다, 예측은 찍기, 땅은 매 회차 현금 30%
  casual: { turn(st) {
    sellAll(st); quiz(st);
    const key = st.mission.key || st.markets[st.turn % st.markets.length].key, b = G.tradables(st, key)[0];
    G.buy(st, key, b.id, Math.floor((st.cash * 0.7) / G.priceAt(b, st.turn)));
    let budget = st.cash * 0.3; while (G.myLandCost(st) <= budget) { budget -= G.myLandCost(st); G.buyLand(st); }
  } },
  // 중수: 지난 회차에 가장 많이 오른 종목(추세)을 산다, 예측은 '지금 순위 그대로'라고 찍는다
  smart: { turn(st) {
    sellAll(st);
    st.quiz.forEach((x, i) => G.pick(st, i, x.kind === 'rank' ? 'same' : x.choices[0][0]));
    let best = null;
    for (const m of st.markets) for (const b of G.tradables(st, m.key)) { const prev = b.scores[st.turn - 1]; if (prev == null) continue; const g = b.scores[st.turn] / prev - 1; if (!best || g > best.g) best = { g, key: m.key, b }; }
    if (best) G.buy(st, best.key, best.b.id, Math.floor((st.cash * 0.7) / G.priceAt(best.b, st.turn)));
    let budget = st.cash * 0.3; while (G.myLandCost(st) <= budget) { budget -= G.myLandCost(st); G.buyLand(st); }
  } },
  // 고수(상한선): 다음 회차를 아는 사람. 제일 많이 오를 종목 매수, 예측 전부 정답
  oracle: { turn(st) {
    sellAll(st);
    let best = null;
    for (const m of st.markets) for (const b of G.tradables(st, m.key)) { const g = gain(st, m.key, b) / b.scores[st.turn]; if (!best || g > best.g) best = { g, key: m.key, b }; }
    if (best.g > 0) G.buy(st, best.key, best.b.id, Math.floor((st.cash * 0.8) / G.priceAt(best.b, st.turn)));
    let budget = st.cash * 0.2; while (G.myLandCost(st) <= budget) { budget -= G.myLandCost(st); G.buyLand(st); }
    st.quiz.forEach((x) => { x.pick = '__oracle'; }); st.__oracle = true;
  } },
};

const isLast = (st) => st.chapter === st.chapters.length - 1 && st.turn === st.start + st.totalTurns - 1;
function run(markets, strat, n = 300) {
  const ends = {}; let land = 0;
  for (let i = 0; i < n; i++) {
    const st = G.newGame(markets);
    while (!st.ending) {
      st.event = null; S[strat].turn(st);
      if (isLast(st)) { sellAll(st); landAll(st); } // 마지막 회차엔 다 팔아서 땅으로
      const oracle = !!st.__oracle; if (oracle) st.quiz.forEach((x) => (x.pick = null));
      const rep = G.nextTurn(st);
      if (oracle) st.cash += rep.quiz.filter((x) => x.ans != null).length * CONFIG.predictReward; // 예측 전부 정답 처리
    }
    ends[st.ending] = (ends[st.ending] || 0) + 1; land += st.land;
  }
  return `${strat.padEnd(7)} 평균 땅 ${(land / n).toFixed(1)}%  엔딩 ${JSON.stringify(ends)}`;
}
for (const [name, mk] of [['실제', real], ['mock', mock]].filter(([, x]) => x)) {
  const st = G.newGame(mk);
  console.log(`\n[${name}] ${G.progress(st).total}회차`);
  console.log('  ' + Object.keys(S).map((s) => run(mk, s)).join('\n  '));
}
