// 이벤트 카드: 매 턴 시작 시 1장, 선택지 2개. 숫자는 CONFIG.events
// 카드는 돈·땅값·에너지 같은 게임 쪽 값만 바꾼다 (점수 데이터는 절대 안 건드림)
// 선택지: label, cost(숫자 또는 (지금 땅값)=>숫자, 현금이 모자라면 못 고름), run(st) — st.mods = 이번 턴 효과, st.pending = 다음 턴 효과
import { CONFIG } from './config.js';

const E = CONFIG.events;
const w = (n) => `₩${n.toLocaleString('ko-KR')}`;
const mul = (o, k, v) => { o[k] = (o[k] ?? 1) * v; };
const landPct = (n) => `${Math.round((n - 1) * 100)}%`;

export const CARDS = [
  { id: 'supply', icon: '📦', title: '본부 보급선 도착',
    text: '상자에 이렇게 적혀 있다. "지구 돈이다. 아껴 써라. 밥은 잘 먹고? -엄마"',
    options: [
      { label: `현금으로 받는다 (+${w(E.supply)})`, run: (st) => { st.cash += E.supply; } },
      { label: '도청 배터리로 바꾼다 (이번 회차 에너지 +2)', run: (st) => { st.energy += 2; } },
    ] },
  { id: 'sale', icon: '🏷️', title: '블랙프라이데이',
    text: '지구인들이 "블랙프라이데이"라는 의식을 시작했다. 모두가 미친 듯이 물건을 산다. 땅도 세일한다고?!',
    options: [
      { label: `땅 쇼핑하러 간다 (이번 회차 땅값 ${landPct(E.saleMul)})`, run: (st) => mul(st.mods, 'landMul', E.saleMul) },
      { label: '인파 속에서 쿠폰 대화를 도청한다 (에너지 +1)', run: (st) => { st.energy += 1; } },
    ] },
  { id: 'pigeon', icon: '🐦', title: '도청 장치 고장',
    text: '도청 안테나에 지구 비둘기가 둥지를 틀었다. 알도 세 개 낳았다. 귀엽지만 신호가 안 잡힌다.',
    options: [
      { help: true, label: '비둘기와 공존한다 (이번 회차 에너지 -1)', run: (st) => { st.energy = Math.max(0, st.energy - 1); } },
      { label: `지구 수리공을 부른다 (-${w(E.repair)})`, cost: E.repair },
    ] },
  { id: 'press', icon: '📰', title: '지구인 기자가 냄새를 맡았다',
    text: '"수상한 초록색 큰손, 땅을 사들이다" 기사가 준비 중이다. 사진 속 우리 더듬이가 너무 잘 나왔다.',
    options: [
      { label: `돈으로 입을 막는다 (-${w(E.hush)})`, cost: E.hush },
      { label: `무시한다 (다음 회차 땅값 +${landPct(E.pressMul)})`, run: (st) => mul(st.pending, 'landMul', E.pressMul) },
    ] },
  { id: 'chicken', icon: '🍗', title: '치킨 신에게 제물을',
    text: '지구인들은 밤마다 "치킨"이라는 신을 부른다. 30분 안에 나타나는 걸 보면 진짜 신이 틀림없다.',
    options: [
      { label: `제물을 바친다 (-${w(E.offering)}, 이번 회차 예측 보상 2배)`, cost: E.offering, run: (st) => mul(st.mods, 'quizMul', 2) },
      { label: '치킨은 우리가 먹는다 (아무 일도 없다. 맛있었다)' },
    ] },
  { id: 'spy', icon: '🕵️', title: '라이벌의 스파이',
    text: '라이벌 행성 스파이가 트렌치코트를 입고 접근했다. "정보 하나 줄게. 대신 우리 얘기는 못 들은 걸로."',
    options: [
      { label: `정보를 받는다 (에너지 +1, 라이벌 매입률 +${E.spyRival}%)`, run: (st) => { st.energy += 1; st.rival.land = Math.min(100, st.rival.land + E.spyRival); } },
      { label: '쫓아낸다 (아무 일도 없다)' },
    ] },
  { id: 'tax', icon: '🧾', title: '본국 국세청의 편지',
    text: '"지구 땅 보유세 고지서. 미납 시 땅을 압류함. 이의 제기는 3광년 내에."',
    options: [
      { label: `세금을 낸다 (-${w(E.tax)})`, cost: E.tax },
      { label: '못 본 척한다 (땅 1% 압류)', run: (st) => { st.land = Math.max(0, st.land - 1); } },
    ] },
  { id: 'ufo', icon: '🛸', title: 'UFO 목격 소동',
    text: '지구인이 우리 우주선을 찍어 SNS에 올렸다. 조회수 폭발! 댓글: "합성 티 너무 난다"',
    options: [
      { label: `외계인 굿즈를 판다 (+${w(E.goods)}, 다음 회차 땅값 +${landPct(E.goodsMul)})`, run: (st) => { st.cash += E.goods; mul(st.pending, 'landMul', E.goodsMul); } },
      { label: '조용히 숨는다 (아무 일도 없다)' },
    ] },
  { id: 'snack', icon: '🌶️', title: '떡볶이 중독 사건',
    text: '대원 하나가 지구 떡볶이에 중독되어 회사 카드를 긁었다. 영수증이 우주선 길이만 하다.',
    options: [
      { help: true, label: `다 같이 회식한다 (-${w(E.snack)}, 사기 충전 에너지 +1)`, cost: E.snack, run: (st) => { st.energy += 1; } },
      { label: '대원 월급에서 깐다 (아무 일도 없다. 대원이 운다)' },
    ] },
  { id: 'deal', icon: '🏚️', title: '수상한 공인중개사',
    text: '"사장님, 오늘만 급매예요. 지구 1%를 반값에! 계약금은 현금만 받아요."',
    options: [
      { label: '바로 계약한다 (땅 1%를 반값에)', cost: (landPrice) => Math.round(landPrice * E.dealMul),
        run: (st) => { st.land = Math.min(100, st.land + 1); } },
      { label: '전화를 끊는다 (아무 일도 없다)' },
    ] },
  { id: 'birthday', icon: '🎂', title: '사령관의 생일',
    text: '오늘은 사령관의 생일이다. 작년에 선물을 안 한 대원은 명왕성으로 발령 났다.',
    options: [
      { label: `선물을 바친다 (-${w(E.gift)}, 이번 회차 임무 보상 2배)`, cost: E.gift, run: (st) => mul(st.mods, 'missionMul', 2) },
      { label: '생일 노래만 부른다 (이번 회차 임무 보상 절반)', run: (st) => mul(st.mods, 'missionMul', 0.5) },
    ] },
  { id: 'maint', icon: '🔧', title: '지구 AI 정기 점검',
    text: '지구 AI가 점검 중이라 잡음이 사라졌다. 도청이 아주 잘 들린다! 아니면 그냥 쉬어도 되고.',
    options: [
      { label: '도청에 집중한다 (에너지 +2)', run: (st) => { st.energy += 2; } },
      { help: true, label: `대원들 휴가 보낸다 (휴가비 아껴서 +${w(E.rest)})`, run: (st) => { st.cash += E.rest; } },
    ] },
  { id: 'lottery', icon: '🎰', title: '지구 복권 판매점',
    text: '지구인들은 종이 쪼가리를 사고 "이번엔 진짜다"라고 중얼거린다. 확률을 계산해 봤다. …우리 행성 수학이 틀린 건가?',
    options: [
      { label: `한 장 산다 (-${w(E.lottery)}, 반반 확률로 +${w(E.lotteryWin)})`, cost: E.lottery,
        run: (st) => { if (Math.random() < 0.5) st.cash += E.lotteryWin; } },
      { label: '그 돈으로 땅을 산다는 생각을 한다 (아무 일도 없다)' },
    ] },
  { id: 'party', icon: '🥳', title: '라이벌의 파티 초대장',
    text: '라이벌이 "지구 매입 기념 파티"를 연다. 초대장에 반짝이가 너무 많이 붙어 있어서 손이 반짝인다.',
    options: [
      { label: `선물 들고 간다 (-${w(E.party)}, 취한 라이벌이 땅 문서를 흘림: 라이벌 매입률 -${E.partyRival}%)`, cost: E.party,
        run: (st) => { st.rival.land = Math.max(0, st.rival.land - E.partyRival); } },
      { label: '안 간다 (삐친 라이벌이 땅을 더 산다: 라이벌 매입률 +1%)', run: (st) => { st.rival.land = Math.min(100, st.rival.land + 1); } },
    ] },
  { id: 'cat', icon: '🐈', title: '지구 고양이의 우주선 점령',
    text: '고양이가 조종석에 앉아 비켜주지 않는다. 버튼을 하나씩 앞발로 밀어 떨어뜨리고 있다. 지구 최강의 생명체다.',
    options: [
      { help: true, label: `츄르를 바친다 (-${w(E.cat)}, 고양이가 안테나를 지켜준다: 에너지 +1)`, cost: E.cat,
        run: (st) => { st.energy += 1; st.stats.churu += 1; st.deck.splice(Math.max(0, st.deck.length - 1), 0, 'cat'); } }, // 맛을 본 고양이는 곧 다시 온다
      { label: '억지로 내쫓는다 (안테나 할큄: 에너지 -1)', run: (st) => { st.energy = Math.max(0, st.energy - 1); } },
    ] },
  { id: 'subscribe', icon: '🏠', title: '지구 청약 당첨',
    text: '지구인 이름으로 넣은 청약이 당첨됐다! 서류의 "외계인 아님" 칸에 체크한 건 비밀이다.',
    options: [
      { label: `계약금을 낸다 (-${w(E.subscribe)}, 다음 회차 땅값 ${landPct(E.subscribeMul)})`, cost: E.subscribe,
        run: (st) => mul(st.pending, 'landMul', E.subscribeMul) },
      { help: true, label: '포기한다 (아무 일도 없다. 다른 지구인이 기뻐한다)' },
    ] },
  { id: 'momcall', icon: '📱', title: '엄마의 영상통화',
    text: '엄마다. "밥은 먹고 다니니? 더듬이가 왜 이렇게 말랐어!" 통화가 길어질 것 같다.',
    options: [
      { label: `받는다 (용돈 +${w(E.momcall)}, 통화가 길어 에너지 -1)`, run: (st) => { st.cash += E.momcall; st.energy = Math.max(0, st.energy - 1); } },
      { label: '"엄마 나 회의 중!" 하고 끊는다 (아무 일도 없다. 조금 미안하다)' },
    ] },
  { id: 'fortune', icon: '🔮', title: '지구 점집',
    text: '점쟁이가 우리를 보자마자 말했다. "손님은… 먼 데서 오셨네." 소름. 진짜다.',
    options: [
      { label: `복채를 낸다 (-${w(E.fortune)}, 이번 회차 예측 보상 1.5배)`, cost: E.fortune, run: (st) => mul(st.mods, 'quizMul', 1.5) },
      { label: '도청으로 점쟁이 비법을 훔친다 (에너지 +1, 다음 회차 임무 보상 절반: 저주받음)', run: (st) => { st.energy += 1; mul(st.pending, 'missionMul', 0.5); } },
    ] },
  { id: 'overtime', icon: '🌙', title: '야근의 유혹',
    text: '지구 회사들은 밤에도 불이 켜져 있다. 지구인들은 이걸 "열정"이라 부른다. 우리도 해볼까?',
    options: [
      { label: '대원들 야근시킨다 (에너지 +2, 지친 대원들: 다음 회차 임무 보상 절반)', run: (st) => { st.energy += 2; mul(st.pending, 'missionMul', 0.5); } },
      { label: '칼퇴한다 (푹 쉰 대원들: 다음 회차 임무 보상 1.5배)', run: (st) => mul(st.pending, 'missionMul', 1.5) },
    ] },
  { id: 'president', icon: '🏛️', title: '지구 어느 대국의 대통령의 제안',
    text: '지구 어느 대국의 대통령이 비밀 회담을 요청했다. "당신네 기술 알려주면 지구 지분 5% 줄게. 이건 엄청난 거래요."',
    options: [
      { label: `기술을 넘긴다 (반반 확률: 지구 +${E.presidentLand}% / 딜 취소 SNS 한 줄과 함께 도청 장치 압수, 에너지 -2)`,
        run: (st) => { if (Math.random() < 0.5) st.land = Math.min(100, st.land + E.presidentLand); else st.energy = Math.max(0, st.energy - 2); } },
      { label: '본부에 보고한다 (사령관 칭찬: 이번 회차 임무 보상 1.5배)', run: (st) => mul(st.mods, 'missionMul', 1.5) },
    ] },
  // 퀴즈 카드: 선택지는 game.js giftQuiz 가 이번 회차 실제 점수로 만든다 (정답 = 그 시장 점수 1위)
  { id: 'gift', icon: '💝', title: '사령관의 극비 임무', quiz: true,
    text: (market) => `사령관이 조용히 불렀다. "여자친구 선물을 사야 한다. ${market} 중에 지구 AI가 지금 제일 추천하는 데가 어디냐? 틀리면… 알지?"`,
    win: (st) => { st.cash += E.giftWin; return `💝 정답! 여자친구가 감동했다. 사령관이 몰래 보너스 +${w(E.giftWin)}`; },
    lose: (st, answer) => { mul(st.mods, 'missionMul', 0.5); return `💔 땡! 지구 AI가 제일 추천한 곳은 ${answer}였다. 사령관 기분 최악: 이번 회차 임무 보상 절반`; } },
  { id: 'meteor', icon: '☄️', title: '운석 보험 판매원',
    text: '"사장님, 운석 떨어지면 땅 날아가요. 우주에서 오셨으니 잘 아시잖아요?" …어떻게 알았지?',
    options: [
      { label: `보험 든다 (-${w(E.meteor)})`, cost: E.meteor },
      { label: '안 든다 (반반 확률로 운석이 떨어져 땅 1% 잃음)', run: (st) => { if (Math.random() < 0.5) st.land = Math.max(0, st.land - 1); } },
    ] },
];
