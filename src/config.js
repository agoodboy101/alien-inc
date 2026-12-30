// 게임 밸런스는 전부 여기서 조절한다.
export const CONFIG = {
  // 시장 = GenRank 카테고리. key 를 알면 검색 호출을 아낄 수 있다.
  markets: [
    { key: 'services-restaurant-brands', q: '외식', label: '외식 프랜차이즈', short: '외식', img: 'icon-food' },
    { key: 'places-cafes', q: '카페', label: '카페 및 베이커리', short: '카페', img: 'icon-cafe' },
    { key: 'software-ai-assistants', q: 'AI', label: 'AI 어시스턴트', short: 'AI', img: 'icon-ai',
      // 같은 회사 중복·기업용 요금제는 목록에서 뺀다 (점수는 안 건드림, 화면 순위는 API 순위 그대로라 번호가 건너뛸 수 있음)
      hide: ['Microsoft Copilot (Microsoft 365용)', 'Microsoft Copilot', 'OpenAI ChatGPT Enterprise', 'ChatGPT Team',
        'Claude for Enterprise', 'Google Gemini for Workspace', 'Gemini for Google Workspace', 'Gemini Deep Research'] },
    // 커피·스마트폰은 회사가 아니라 상품명(원두, 폰 모델)이 섞여 있어서 교체 (2026-12-20)
  ],
  minTurns: 3,             // 시즌 최소 회차 (모자라면 차트용 과거 회차를 줄인다)
  seasonTurns: 8,          // 시즌 길이 (회차 수)
  maxBrands: 8,            // 시장마다 거래할 수 있는 브랜드 수 (그 회차 순위 상위 N개 + 내가 가진 종목)
  lookback: 1,             // 챕터 앞에서 차트로만 보여줄 과거 회차 수 (연습 턴도 여기서 함. 0이면 연습이 실전 1회차와 겹침)
  startCash: 10000,        // 시작 자금
  // 한 줄 소개와 대상 사용자: 표지·첫 HTML(prerender)·README 가 같은 문장을 쓴다
  tagline: '지구를 돈으로 사려는 외계인이 되어, AI가 실제로 한 말을 엿듣고 다음 주 브랜드 추천 순위를 맞히는 도청 게임.',
  who: 'AI가 어떤 브랜드를 왜 추천하는지 궁금한 사람이, 매주 새 순위가 나오는 날 5분 동안 푸는 게임. 친구에게 내기 링크를 보내 누가 더 잘 맞히는지 겨룰 수도 있고, 다음 주엔 결과를 확인하러 다시 옵니다.',
  op: { markets: ['외식', '카페'], reward: 300 }, // 3분 작전: 문제를 만드는 시장(markets 의 q, AI 시장은 영문 이름이라 가리기 어려워 제외), 맞힌 문제당 본편 시작 자금 보너스
  priceScale: 10,          // 게임 주가 = GenRank 점수 × priceScale
  eventWindow: [5, 20],    // 긴급 보고가 뜨는 때: 거래소에 들어온 뒤 몇 초~몇 초 사이 랜덤 (제한 시간은 없음)
  aiQuestions: 3,          // AI별 추천 도청에 쓰는 질문 수 (시장마다 처음 열 때 이 수 + 1번 API 호출)
  aiNames: { 'openai/gpt-6-luna': 'ChatGPT', 'anthropic/claude-haiku-5.5': 'Claude', 'google/gemini-3.6-flash': 'Gemini 3.6', 'google/gemini-3.5-flash-lite': 'Gemini 3.5 Lite',
  'serpapi/bing-copilot': 'Bing Copilot', 'serpapi/google-ai-mode': '구글 AI 모드', 'serpapi/google-ai-overview': '구글 AI 개요', 'serpapi/naver-ai-mode': '네이버 AI 탭', 'serpapi/naver-ai-overview': '네이버 AI 브리핑' }, // 화면에 쓰는 AI 이름 (게임·정적 페이지 공용)
  boomPnl: 500, // 정산 주식 손익이 +이 이상이면 폭등 연출(흔들림+환호), -이 이하면 폭락 연출(좌절)
  slowMs: 3000, // 처음 불러오기·3분 작전이 이 시간(ms) 넘게 걸리면 '통신 상태 나쁨, 저장된 기록으로 먼저 시작할까?' 버튼
  slowPanelMs: 5000, // 도청 패널(AI별 추천·신문 해독)이 이 시간(ms) 넘게 로딩 중이면 '응답이 늦어지고 있어요' 안내
  aiCalmRate: 0.6, // AI 전체 추천률이 이 이상이면 "잔잔한 편" 표시
  // 엔딩: 시즌 끝에 priority 순서대로 처음 맞는 것 (game.js pickEnding). 파산·라이벌 승리는 그 즉시, 지구 100%는 사는 순간
  endings: {
    priority: ['conquer', 'cat', 'wolf', 'aigod', 'chicken', 'friend', 'partial', 'recall'],
    wolfShare: 0.5,        // 월가의 늑대: 공매도 수익이 전체 주식 수익의 이 비율 이상 (전체 수익이 플러스일 때)
    aigodRate: 0.9,        // AI의 신: 예측 정답률 (0.8은 "순위 그대로"만 찍어도 실제 데이터에서 절반이 달성해서 올림)
    aigodMin: 12,          // AI의 신: 최소 이만큼은 답해야 함 (6회차 × 3문제 = 18)
    chickenQ: '외식',      // 치킨 교주: 이 시장(config.markets 의 q)에서만 거래
    friendHelps: 3,        // 지구인 친구: 긴급 보고에서 돕는 선택(events.js help) 횟수
    catChuru: 3,           // 고양이 행성(숨겨진 엔딩): 츄르를 바친 횟수
  },
  // 정산 화면 속보 (실제 순위 변화로만 만든다, game.js breakingNews)
  news: {
    topN: 8,               // 이 순위 안 = 상장. 처음 들어오면 신규 상장, 밖으로 밀리면 상장 폐지 위기
    surge: 3,              // 한 회차에 이 계단 이상 오르면 급등 속보
    max: 5,                // 정산 화면에 보여줄 속보 수
  },
  // AI 의견 분열 = 위험도: 이번 회차에 이 브랜드를 추천한 AI 비율 (game.js riskOf). 시장 탭을 열면 자동 계산
  risk: {
    stable: 0.6,           // 추천한 AI 비율이 이 이상이면 안정
    high: 0.3,             // 이 이하면 고위험 (AI 의견이 갈림)
    dividendMul: { stable: 1, normal: 1, high: 0 },    // 배당 배율 (고위험은 배당 없음)
    quizMul: { stable: 1, normal: 1, high: 1.5 },      // 예측 문제에 이 브랜드가 나오면 보상 배율 (여러 개면 가장 큰 값)
  },
  // 도청 종합 신호: 근거 3개(순위 추세·AI 동의 수·출처 성격)가 각각 +1/0/-1 → 합쳐서 판정 (game.js signal)
  signal: {
    rankMove: 1,           // 최근 3회차 동안 순위가 이 계단 이상 오르면 +1, 내리면 -1
    agreeMove: 1,          // 추천한 AI 수가 지난 회차보다 이만큼 이상 늘면 +1, 줄면 -1
    credibleTypes: ['media', 'reference', 'public'], // 믿을 만한 출처 (언론·백과·공공)
    credibleHi: 0.3,       // 인용 기사 중 믿을 만한 출처 비율이 이 이상이면 +1
    credibleLo: 0.1,       // 이 이하면 -1 (블로그·SNS 위주)
    strong: 2,             // 합이 이 이상이고 반대(-1) 신호가 없으면 '강함'
  },
  energyPerTurn: 3,        // 턴마다 쓸 수 있는 도청 에너지 (차트는 무료, 추가 정보에만 씀)
  landBaseCost: 220,       // 지구 1% 가격 (2026-12-23 패치: 실제 데이터 6회차 시뮬 → 안 함 소환, 대충 부분 정복 93%·정복 6%, 추세 따라가기 정복 100%. 260 때는 추세도 정복 37%라 너무 어려움)
  landCostGrowth: 0,       // 1% 살 때마다 다음 1% 가격 상승률 (0 = 고정가. 올리면 정복이 급격히 어려워짐)
  seasonGoalLand: 80,      // 시즌 목표 매입률(%) — 못 채우면 소환 엔딩 (50 이던 때는 거의 모든 플레이가 부분 정복)
  missionReward: 1500,     // 임무 성공 보상
  rivalLandShare: 0.4,     // 라이벌이 매 턴 현금 중 땅에 쓰는 비율
  predictReward: 500,      // 예측 문제 정답 1개당 보상
  dividend: [30, 20, 10],  // 보유 브랜드가 TOP3일 때 1주당 배당 (1위, 2위, 3위)
  landRent: 10,            // 지구 1%당 매 턴 임대료
  // 업그레이드 상점 (한 번씩만 구매). 땅 1% = landBaseCost 라서 가격 ÷ landBaseCost = 땅 몇 % 를 포기하는지
  upgrades: {
    antenna: { name: '도청 장치 강화', desc: '매 회차 에너지 +1', cost: 1500 },
    decoder: { name: '해독기', desc: 'ChatGPT 추천은 에너지 없이 항상 공개', cost: 1200 },
    vault: { name: '우주선 금고', desc: '파산 1번 막고 비상금 지급', cost: 1000 },
  },
  vaultCash: 2000,         // 우주선 금고가 파산을 막으면 총자산이 이 금액이 됨
  // 이벤트 카드 숫자 (카드 내용은 src/events.js)
  events: {
    supply: 1500,          // 본부 보급선 현금
    saleMul: 0.7,          // 블랙프라이데이 땅값 배율 (이번 턴)
    repair: 400,           // 도청 장치 수리비
    hush: 800,             // 기자 입막음 비용
    pressMul: 1.2,         // 기자 무시 시 다음 턴 땅값 배율
    offering: 500,         // 치킨 신 제물 (이번 턴 예측 보상 2배)
    spyRival: 2,           // 스파이 정보 받으면 라이벌 매입률 +%
    tax: 600,              // 우주 세금
    goods: 800,            // UFO 굿즈 판매 수익
    goodsMul: 1.1,         // 굿즈 판매 시 다음 턴 땅값 배율
    snack: 600,            // 떡볶이 회식비
    dealMul: 0.5,          // 급매 땅값 배율
    gift: 500,             // 사령관 생일 선물 (이번 턴 임무 보상 2배)
    rest: 300,             // 휴가비
    lottery: 300,          // 복권 값
    lotteryWin: 1200,      // 복권 당첨금 (반반 확률)
    party: 400,            // 라이벌 파티 선물
    partyRival: 2,         // 파티 가면 라이벌 매입률 -%
    cat: 300,              // 고양이 츄르
    subscribe: 500,        // 청약 계약금
    subscribeMul: 0.8,     // 청약 시 다음 턴 땅값 배율
    momcall: 1000,         // 엄마 용돈
    fortune: 400,          // 점집 복채 (이번 턴 예측 보상 1.5배)
    meteor: 400,           // 운석 보험료
    giftWin: 2000,         // 사령관 선물 퀴즈 정답 보상 (오답이면 이번 턴 임무 보상 절반)
    presidentLand: 5,      // 대통령 딜 성공 시 지구 +% (반반 확률)
  },
};
