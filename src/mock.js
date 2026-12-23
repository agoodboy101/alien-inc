// 테스트 데이터 (npm run mock 전용). 실제 GenRank 데이터가 아니므로 화면에 MOCK 표시가 뜬다.
// 브랜드 이름도 일부러 가짜 이름을 쓴다.

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export function mockMarket(cfg) {
  const r = rng(cfg.q.length * 999 + cfg.q.charCodeAt(0));
  const n = 16; // 앞 6주 v4.3, 뒤 10주 v7.2 → 챕터 2개 테스트
  const start = new Date('2026-09-27T00:00:00Z');
  const weeks = Array.from({ length: n }, (_, i) => new Date(start.getTime() + i * 7 * 864e5).toISOString().slice(0, 10));
  const brands = ['A', 'B', 'C', 'D', 'E', 'F'].map((c, i) => {
    let v = 90 - i * 8 + r() * 6;
    const scores = weeks.map(() => (v = Math.max(5, v + (r() - 0.5) * 14), Math.round(v * 10) / 10));
    return { id: `${cfg.q}-${c}`, name: `${cfg.label} 브랜드${c}`, scores };
  });
  // 순위 = 그 주 점수 순서 (실제 API는 rank 를 따로 준다)
  for (const b of brands) b.ranks = weeks.map((_, i) => 1 + brands.filter((o) => o.scores[i] > b.scores[i]).length);
  return { key: `mock-${cfg.q}`, name: cfg.label, weeks, versions: weeks.map((_, i) => (i < 6 ? '4.3' : '7.2')), brands };
}

// 질문 3개 × AI 4개: 순위가 높을수록 자주 추천하는 가짜 기록
export function mockAiAnswers(market) {
  const r = rng(market.key.length * 77 + 1), models = ['mock/ai-1', 'mock/ai-2', 'mock/ai-3', 'mock/ai-4'];
  return [1, 2, 3].map((n) => ({ text: `[MOCK] ${market.name} 추천 질문 ${n}`, points: market.weeks.flatMap((week, i) => market.brands.flatMap((b) => models.map((model) => {
    const mentioned = b.ranks[i] != null && r() < 1 - b.ranks[i] / 8;
    return { week, entity: b.id, model, mentioned, rank: mentioned ? b.ranks[i] : null };
  })))}));
}

// 그 주 AI 답변 4개: 상위 브랜드를 추천하고 가짜 기사를 인용
export function mockNews(market, week) {
  const i = market.weeks.indexOf(week), top = market.brands.filter((b) => b.ranks[i] != null).sort((a, b) => a.ranks[i] - b.ranks[i]);
  return ['mock/ai-1', 'mock/ai-2', 'mock/ai-3', 'mock/ai-4'].map((model, n) => {
    const picks = top.slice(n % 2, n % 2 + 3);
    return { model, q: 'mock-q', qText: `[MOCK] ${market.name} 추천해 줘`, text: `[MOCK] ${picks[0].name}는 요즘 인기가 많은 곳이에요. ${picks[1].name}도 메뉴가 다양하고 맛이 좋아서 추천해요.`,
      entities: picks.map((b, r) => ({ id: b.id, name: b.name, rank: r + 1 })),
      citations: [{ title: `[MOCK] ${market.name} 추천 기사 ${n % 2 + 1}`, url: `https://mock.example/${n % 2}`, domain: 'mock.example', type: n % 2 ? 'media' : 'portal' }] };
  });
}
