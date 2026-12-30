// 화면 (HTML 문자열로 그리고, 클릭은 data-act 로 처리)
import { CONFIG } from './config.js';
import { loadMarkets, loadNews, loadAiAnswers, IS_MOCK, snapshot, genrankUrl, useSnapshot, STATE } from './data.js';
import * as G from './game.js';
import { sfx, bgm, muted, toggleMute } from './sfx.js';
import storyImg from '../assets/story-intro.webp';
import conquerImg from '../assets/ending-conquer.webp';
// assets/*.webp 를 이름으로 꺼내 쓴다: IMG['hud-coin']
const IMG = Object.fromEntries(Object.entries(import.meta.glob('../assets/*.webp', { eager: true, import: 'default' })).map(([k, v]) => [k.match(/([\w-]+)\.webp$/)[1], v]));
const ico = (name) => `<img class="ico" src="${IMG[name]}" alt="">`;
const boss = `<img class="boss" src="${IMG.commander}" alt="사령관">`; // 말풍선 앞 사령관 얼굴

const app = document.getElementById('app');
let st = null;
let screen = 'loading';
let qty = 1;
let toast = '';
let error = '', slow = false;
let eventFromNext = false; // '다음 회차' 눌렀는데 아직 긴급 보고가 남아서 띄운 경우
let showEvent = false; // 긴급 보고 팝업이 떠 있는지
let clock = { elapsed: 0, eventAt: -1 }; // 거래소에 있던 초, 긴급 보고가 뜰 초
let tutorial = false; // 연습 턴 중인지 (연습 게임은 끝나면 버린다)

const won = (n) => `₩${Math.round(n).toLocaleString('ko-KR')}`;
const pct = (a, b) => (b ? ((a - b) / b) * 100 : 0);
const signed = (n) => `${n > 0 ? '+' : ''}${Math.round(n * 10) / 10}`;
const rk = (r) => (r == null ? '순위 밖' : `${r}위`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const market = () => st.markets.find((m) => m.key === st.current);
const week = () => market().weeks[st.turn];

// ── 공통 하단: 출처 표시 (심사 필수) ──
const weekTag = (wk) => (wk === G.challengeWeek(st.raw) ? '최신 회차' : '과거 회차 데이터');
const footer = (wk = week(), ver = market().versions?.[st.turn]) => `
  <footer>측정 주: ${esc(wk ?? '-')} (방법론 v${esc(ver ?? '-')}) · ${weekTag(wk)} · 게임 주가 = GenRank 점수 × ${CONFIG.priceScale}
  | 출처: <a href="https://www.genrank.com" target="_blank" rel="noopener">GenRank.com</a> (Source)
  | 각 상표는 해당 기업 소유이며 본 게임 및 GenRank.com과 제휴 관계가 없습니다.${IS_MOCK ? ' <b class="mock">MOCK 데이터</b>' : ''}</footer>`;

// ── 화면들 ──
// 주간 챌린지 저장 (localStorage 가 막힌 브라우저에서도 게임은 돌아가게)
const CH_KEY = 'alien-challenge';
const loadCh = () => { try { return JSON.parse(localStorage.getItem(CH_KEY)); } catch { return null; } };
// 엔딩 도감: 본 엔딩 id 목록 (막힌 브라우저면 저장 없이 진행)
const DEX_KEY = 'alien-endings';
const loadDex = () => { try { const a = JSON.parse(localStorage.getItem(DEX_KEY)); return Array.isArray(a) ? a : []; } catch { return []; } };
const saveDex = (id) => { try { const a = loadDex(); if (!a.includes(id)) localStorage.setItem(DEX_KEY, JSON.stringify([...a, id])); } catch { /* 저장 못 해도 진행 */ } };
function dexBox() {
  const seen = loadDex(), ids = Object.keys(ENDINGS), n = ids.filter((k) => seen.includes(k)).length;
  return `<details class="file dex"><summary>엔딩 도감 <b>${n}/${ids.length}</b> 발견</summary><div class="dex-grid">${ids.map((k) => seen.includes(k)
    ? `<div class="dex-item"><b>${esc(ENDINGS[k].title)}</b><small>"${esc(ENDINGS[k].text)}"</small></div>`
    : `<div class="dex-item locked"><img class="sil" src="${IMG.alien}" alt=""><b>???</b><small>${esc(ENDINGS[k].hint)}</small></div>`).join('')}</div></details>`;
}
const saveCh = (c) => { try { if (c) localStorage.setItem(CH_KEY, JSON.stringify(c)); else localStorage.removeItem(CH_KEY); } catch { /* 저장 못 해도 진행 */ } };

function challengeBox() {
  const c = loadCh(), wk = G.challengeWeek(st.raw);
  if (c) {
    const res = G.judgeChallenge(st.raw, c);
    if (!res) return `<div class="challenge"><h3>${ico('hud-calendar')} 이번 주 챌린지</h3><p>${esc(c.week)} 회차에 <b>${esc(c.name)}</b>(점수 ${c.s0})를 찍었다.</p><p class="dim">다음 회차 데이터가 나오면 결과 공개 (GenRank 는 매주 갱신)</p><button data-act="chCal">달력에 결과 확인 알림 추가</button><p class="then"><button data-act="toBriefing">기다리는 동안 지난 회차로 투자해 보기 ▶</button></p></div>`;
    return `<div class="challenge"><h3>${ico('hud-calendar')} 챌린지 결과 (${esc(res.week1)})</h3>
      ${res.void ? `<p><b>${esc(c.name)}</b>: 채점 불가 (순위 밖이거나 방법론 버전이 바뀜)</p>`
        : `<p><b>${esc(c.name)}</b> ${rk(res.r0)}→${rk(res.r1)}, 점수 ${res.s0}→${res.s1} <b class="${res.pct >= 0 ? 'g' : 'r'}">${res.pct >= 0 ? '+' : ''}${res.pct.toFixed(1)}%</b></p><p>${res.pct > 0 ? '역시 내 촉은 우주 최강!' : '지구인 AI는 알다가도 모르겠군…'}</p>`}
      <button data-act="chNew">이번 주 새로 찍기</button> <button data-act="toBriefing">시즌 모드로 실력 쌓기 ▶</button></div>`;
  }
  return `<div class="challenge"><h3>${ico('hud-calendar')} 이번 주 챌린지 (${esc(wk)} 기준)</h3><p>다음 회차에 점수가 오를 브랜드 하나를 찍어라.</p>
    <select id="chsel" aria-label="챌린지 브랜드">${st.raw.map((m) => { const i = m.weeks.indexOf(wk); return `<optgroup label="${esc(m.label)}">${m.brands.filter((b) => b.scores[i] != null).map((b) => `<option value="${esc(m.key)}|${esc(b.id)}">${rk(b.ranks[i])} ${esc(b.name)} (${b.scores[i]})</option>`).join('')}</optgroup>`; }).join('')}</select>
    <button data-act="chPick">찍기</button></div>`;
}

// GenRank 페이지 링크 (최신 데이터 화면에만, mock 은 주소가 없으니 생략)
const gr = (kind, id, text = 'GenRank↗') => { const u = !IS_MOCK && genrankUrl(kind, id); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${text}</a>` : ''; };
// 시즌 진행 중 화면용: GenRank 페이지는 최신 데이터라 과거 회차를 플레이할 땐 앞으로의 순위가 보일 수 있음 → 표시를 붙인다
const SPOIL = '<small class="spoil">최신 순위 · 스포일러 주의</small>';
const grLive = (kind, id, text) => { const a = gr(kind, id, text); return a && `${a} ${SPOIL}`; };
// 결과 다음 행동: 발견·보고서 속 브랜드를 바로 챌린지로 찍는 버튼 (챌린지가 없고, 최신 회차에 점수가 있을 때만)
function pickBtn(id) {
  const wk = G.challengeWeek(st.raw), m = id && st.raw.find((x) => x.brands.some((b) => String(b.id) === String(id)));
  const b = m?.brands.find((x) => String(x.id) === String(id));
  if (loadCh() || !b || b.scores[m.weeks.indexOf(wk)] == null) return '';
  return ` <button class="mini" data-act="chPickId" data-key="${esc(m.key)}" data-id="${esc(b.id)}">다음 주에 오를까? 찍기</button>`;
}
const NEXT = '<p class="then"><button data-act="toBriefing">이 데이터로 투자해 보기 ▶</button></p>';
// 외계인 연구소 보고서: 빌드 때 스냅샷으로 만든 /report.json (새 API 호출 없음). 없으면(개발 서버 등) 상자를 안 그린다
let lab = null;
fetch('/report.json').then((r) => (r.ok ? r.json() : null)).then((x) => { lab = x; if (screen === 'title') render(); }).catch(() => {});
function labBox() {
  if (!lab?.facts?.length) return '';
  return `<div class="challenge"><h3>${ico('hud-headset')} 외계인 연구소 보고서 (${esc(lab.week)} 측정까지)</h3><p class="dim">같은 질문에 AI들이 인용한 페이지를 겹쳐 봐야 보이는 사실</p>${lab.facts.slice(0, 2).map((f) => `<p>${esc(f.text)}<br><span class="dim">근거: ${esc(f.why)}${f.url ? ` · <a href="${esc(f.url)}" target="_blank" rel="noopener nofollow">인용된 페이지↗</a>` : ''} ${f.q ? gr('q', f.q) : ''}</span></p>`).join('')}<p class="dim"><a href="/report/">보고서 전체 보기↗</a> · 함께 인용됐다는 사실일 뿐, 인용이 순위를 바꿨다는 뜻은 아닙니다</p>${NEXT}</div>`;
}
// 이번 주 발견: 최신 회차 실제 데이터로 만든 사실 + 근거 숫자 (game.js weeklyFinds)
function findsBox() {
  const f = G.weeklyFinds(st.raw);
  if (!f.length) return '';
  return `<div class="challenge"><h3>${ico('hud-headset')} 이번 주 발견 (${esc(G.challengeWeek(st.raw))} 측정)</h3>${f.map((x) => `<p>${esc(x.text)}<br><span class="dim">근거: ${esc(x.why)} ${gr('e', x.slug)}</span>${pickBtn(x.id)}</p>`).join('')}<p class="dim">GenRank AI 추천 점수 기준이며 품질·판매 순위가 아닙니다.</p></div>`;
}
// 달력 알림(.ics): 찍은 회차 + 8일 (다음 회차는 7일 뒤, 데이터는 보통 그다음 날 나옴)
function challengeIcs(c) {
  const day = (n) => { const d = new Date(c.week + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10).replace(/-/g, ''); };
  const t = (x) => String(x).replace(/[\\,;]/g, (m) => '\\' + m); // ics 글자 이스케이프
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//alien-inc//challenge//KO', 'BEGIN:VEVENT', `UID:${c.week}-${c.id}@alien-inc`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART;VALUE=DATE:${day(8)}`, `DTEND;VALUE=DATE:${day(9)}`,
    `SUMMARY:${t(`에일리언 주식회사 챌린지 결과 확인 (${c.name})`)}`, `DESCRIPTION:${t(`${c.week} 회차에 찍은 ${c.name}의 다음 회차 GenRank 점수 확인하기`)}`,
    `URL:${location.origin}/`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'alien-challenge.ics'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ── 3분 작전 (표지 맨 위): 최신 회차 실제 AI 답변으로 도청 → 출처 추적 → 베팅 (문제는 game.js makeOp) ──
const OP_KEY = 'alien-op'; // 끝낸 작전, 측정 주별: { [week]: { week, picks, ok, bet: {market,id,name,s0,rank,dir}, reward } }
const opSaves = () => { try { const x = JSON.parse(localStorage.getItem(OP_KEY)) || {}; return x.week ? { [x.week]: x } : x; } catch { return {}; } }; // 예전 모양(작전 1개)도 읽음
const loadOpSave = (wk = op?.week) => opSaves()[wk] || null;
const saveOp = (o) => { try { localStorage.setItem(OP_KEY, JSON.stringify({ ...opSaves(), [o.week]: o })); } catch { /* 저장 못 해도 진행 */ } };
const opPrev = () => Object.values(opSaves()).filter((o) => o.week < op.week).sort((a, b) => (a.week < b.week ? 1 : -1))[0] || null;
let op = null, opErr = '', opLoading = false, opSlow = false, opId = 0, opRun = { i: 0, picks: [], shown: false }; // 지금 푸는 중인 상태
// 커피 내기 링크로 들어왔으면 친구의 측정 주·점수·베팅 (game.js parseVs, 모양이 틀리면 무시하고 안내 한 줄)
const vsRaw = new URLSearchParams(location.search).get('vs');
let vs = G.parseVs(vsRaw), vsNote = vsRaw && !vs ? '잘못된 내기 링크라서 이번 주 작전으로 시작해요' : '';
const DIR = { up: '상승', down: '하락' };
const addDays = (wk, n) => { const d = new Date(wk + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function loadOp() {
  const my = ++opId; // 저장된 기록으로 다시 부르면 늦게 끝난 예전 요청은 버린다
  opLoading = true; opErr = ''; opSlow = false;
  const t = setTimeout(() => { if (my === opId && opLoading) { opSlow = true; if (screen === 'title') render(); } }, CONFIG.slowMs);
  try {
    const ms = [];
    const mks = st.raw.filter((x) => CONFIG.op.markets.includes(x.q));
    if (vs && mks.some((m) => !m.weeks.includes(vs.week))) { vsNote = `내기 링크의 회차(${vs.week}) 기록이 없어서 이번 주 작전으로 시작해요`; vs = null; }
    for (const m of mks) { // 시장 하나씩 (분당 호출 제한). 내기 링크면 그 회차, 아니면 최신 회차
      const n = vs ? m.weeks.indexOf(vs.week) : m.weeks.length - 1, wk = m.weeks[n], qs = {};
      for (const a of await loadNews(m, wk)) (qs[a.q] ||= { slug: a.q, text: a.qText, answers: [] }).answers.push(a);
      ms.push({ key: m.key, label: m.label, week: wk, qs: Object.values(qs),
        brands: m.brands.filter((b) => b.scores[n] != null).map((b) => ({ id: b.id, name: b.name, score: b.scores[n], rank: b.ranks[n] })) });
    }
    if (my !== opId) return;
    op = G.makeOp(ms);
    if (STATE === 'pending' && op && !loadOpSave()) saveOp({ week: op.week, picks: op.probs.map(() => 0), ok: op.probs.map(() => true), bet: { ...op.bet, dir: 'up' }, reward: 0 }); // 미리보기: 끝낸 작전처럼
    if (vs && op && vs.score > op.probs.length) { vsNote = '잘못된 내기 링크라서 점수 비교는 빼고 시작해요'; vs = null; }
  } catch (e) { if (my !== opId) return; console.warn('3분 작전 불러오기 실패', e); opErr = e.message || '알 수 없는 오류'; }
  clearTimeout(t);
  opLoading = false;
  if (screen === 'title') render();
}
// 지난 작전 채점: 다음 회차 실제 점수로 (방법론 메이저 버전이 바뀌면 채점 안 함, 규칙 8)
function opPastLine(o) {
  const res = G.judgeChallenge(st.raw, { market: o.bet.market, id: o.bet.id, week: o.week });
  const dir = o.bet.dir === 'up' ? '상승' : '하락';
  if (!res) return `<p>${esc(o.week)} 작전: <b>${esc(o.bet.name)}</b> ${dir}에 걸었다. 결과는 ${esc(addDays(o.week, 7))} 회차 측정 뒤 공개</p>`;
  if (res.void) return `<p>${esc(o.week)} 작전: <b>${esc(o.bet.name)}</b> ${dir} → 채점 불가 (순위 밖이거나 방법론 버전이 바뀜)</p>`;
  const win = o.bet.dir === 'up' ? res.s1 > res.s0 : res.s1 < res.s0;
  return `<p>${esc(o.week)} 작전: <b>${esc(o.bet.name)}</b> ${dir}에 걸었다 → 점수 ${res.s0} → ${res.s1} (${res.week1}) <b class="${win ? 'g' : 'r'}">${win ? '적중!' : '빗나감'}</b></p>`;
}
// 내기 비교: 나 vs 링크를 보낸 친구. 다음 회차가 나오면 최종 승자 (점수 = 맞힌 문제 + 베팅 적중 1점, game.js judgeVs)
function vsLine(saved) {
  const n = op.probs.length, me = { score: saved.ok.filter(Boolean).length, dir: saved.bet.dir };
  const r = G.judgeVs(st.raw, saved.bet, op.week, me, vs);
  const base = `<p class="op-vs">나 ${me.score}/${n} · 친구 ${vs.score}/${n} · 베팅: 나 ${DIR[me.dir]}, 친구 ${DIR[vs.dir]}</p>`;
  if (!r) return base + `<p class="dim">최종 승자는 ${esc(addDays(op.week, 7))} 회차 측정 뒤 이 링크를 다시 열면 공개 (점수 = 맞힌 문제 + 베팅 적중 1점)</p>`;
  if (r.void) return base + '<p>이번 내기는 무효: 다음 회차에 순위 밖이거나 방법론 버전이 바뀌어 채점할 수 없어요</p>';
  return base + `<p>${esc(saved.bet.name)} 점수 ${r.s0} → ${r.s1} (${esc(r.week1)}): 나 ${r.me}점 · 친구 ${r.friend}점</p><p class="op-sum"><b class="${r.winner === 'me' ? 'g' : r.winner === 'friend' ? 'r' : ''}">${r.winner === 'me' ? '커피는 친구가 산다!' : r.winner === 'friend' ? '커피는 내가 산다…' : '무승부! 커피는 반반'}</b></p>`;
}
const aiNm = (m) => esc(CONFIG.aiNames[m] || m.split('/').pop());
function opBox() {
  const head = `<h2>${ico('hud-headset')} 3분 작전 <small class="dim">도청 → 출처 추적 → 베팅</small></h2>`;
  const saved = op && loadOpSave(), prev = op && !vs && opPrev(), past = (prev ? opPastLine(prev) : '') + (vsNote ? `<p class="dim">${esc(vsNote)}</p>` : '');
  if (opLoading) return `<div class="challenge op">${head}<p class="dim">AI 답변 도청 중...</p>${opSlow ? '<p>통신 상태 나쁨. 저장된 기록으로 먼저 시작할까?</p><p class="then"><button class="big" data-act="opSnap">저장된 기록으로 시작</button></p>' : ''}</div>`;
  if (opErr) return `<div class="challenge op">${head}<p class="r">AI 답변을 받아오지 못했어요 (${esc(opErr)})</p><button data-act="opRetry">다시 시도</button></div>`;
  if (!op) return `<div class="challenge op">${head}<p><b>이번 주 감청 기록 없음</b></p><p class="dim">${esc(G.challengeWeek(st.raw))} 측정 AI 답변에서 문제를 만들 문장을 찾지 못했어요. 다음 측정이 나오면 새 작전이 열려요.</p><p class="then"><button data-act="toBriefing">본편에서 지난 회차로 투자하기 ▶</button></p></div>`;
  const total = op.probs.length + 1;
  // 이번 주 작전을 이미 끝냄 → 결과 카드
  if (saved && saved.week === op.week) {
    const taps = op.probs.filter((p) => p.type === 'tap'), tapOk = saved.ok.filter((x, i) => op.probs[i].type === 'tap' && x).length;
    const tr = op.probs.findIndex((p) => p.type === 'track');
    return `<div class="challenge op">${head}
      <p class="op-sum"><b>도청 ${tapOk}/${taps.length}${tr >= 0 ? `, 추적 ${saved.ok[tr] ? '성공' : '실패'}` : ''}. ${esc(saved.bet.name)} ${saved.bet.dir === 'up' ? '상승' : '하락'}에 걸었다.</b>${G.judgeChallenge(st.raw, { market: saved.bet.market, id: saved.bet.id, week: op.week }) ? '' : ` 결과는 ${esc(addDays(op.week, 7))} 회차 측정 뒤 공개.`}</p>
      ${vs ? vsLine(saved) : G.judgeChallenge(st.raw, { market: saved.bet.market, id: saved.bet.id, week: op.week }) ? opPastLine(saved) : ''}
      <div class="op-acts"><button class="big" data-act="opShare">친구에게 내기 링크 보내기</button>
      <button data-act="opCal">결과 나오는 날 달력에 넣기</button>
      <button data-act="opPlay">상금 ${won(saved.reward)} 들고 본편 시작 ▶</button></div>
      ${past}<p class="dim">${esc(op.week)} 측정 GenRank 데이터 · AI 추천 점수는 품질·판매 순위가 아닙니다</p></div>`;
  }
  const i = opRun.i, dare = vs ? `<p class="op-vs">친구의 도전장 (${esc(vs.week)} 작전): ${vs.score}/${op.probs.length} 맞히고 <b>${esc(op.bet.name)}</b> ${DIR[vs.dir]}에 걸었다. 같은 문제로 붙어 보자!</p>` : '';
  if (i >= op.probs.length) { // 베팅
    const b = op.bet;
    return `<div class="challenge op">${head}${dare}<p class="dim">${total}/${total} 베팅 (게임 돈만 씀)</p>
      <p><b>${esc(b.name)}</b>의 AI 추천 점수(지금 ${b.s0}, ${b.rank}위)가 다음 측정(${esc(addDays(op.week, 7))} 회차)에서?</p>
      <div class="op-acts"><button class="big" data-act="opBet" data-v="up">오른다 ▲</button> <button class="big" data-act="opBet" data-v="down">내린다 ▼</button></div>${past}</div>`;
  }
  const p = op.probs[i], pick = opRun.picks[i], shown = opRun.shown;
  const ok = (c) => (p.type === 'tap' ? c.id === p.answer : c.url === p.top.url);
  const btn = (c, k, label) => `<button class="op-choice${shown ? (ok(c) ? ' right' : k === pick ? ' wrong' : '') : ''}" data-act="opAns" data-i="${k}"${shown ? ' disabled' : ''}>${label}</button>`;
  const reveal = !shown ? '' : p.type === 'tap'
    ? `<p>${ok(p.choices[pick]) ? '<span class="stamp-mark">정답</span>' : '<b>오답</b>'} 가린 이름은 <b>${esc(p.name)}</b></p><p class="dim">"${esc(p.full)}"<br>${aiNm(p.model)} · 질문 "${esc(p.qText)}" · ${esc(p.week)} 측정 ${gr('q', p.q, 'GenRank에서 답변 보기↗')}</p>`
    : `<p>${ok(p.choices[pick]) ? '<span class="stamp-mark">추적 성공</span>' : '<b>추적 실패</b>'} ${esc(p.top.domain)} 페이지는 이 질문에 답한 AI ${p.answers}곳 중 <b>${p.top.ais.length}곳</b>이 인용했다 (${p.top.ais.map(aiNm).join(', ')})</p>
      <p class="dim">나머지 두 페이지는 각각 AI 1곳만 인용 · <a href="${esc(p.top.url)}" target="_blank" rel="noopener nofollow">인용된 페이지 열기↗</a> ${gr('q', p.q)} · ${esc(p.week)} 측정, 주소의 www·m·utm·끝 슬래시를 정리해 비교 · 함께 인용됐다는 사실일 뿐 순위의 이유는 아닙니다</p>`;
  const body = p.type === 'tap'
    ? `<p class="dim">${i + 1}/${total} 도청 · ${esc(p.label)}</p><p>지구인이 AI에게 "${esc(p.qText)}"라고 묻자 나온 <b>${aiNm(p.model)}</b>의 답:</p>
      <blockquote class="op-quote">${esc(p.masked).replaceAll('■■■', '<span class="redact">■■■</span>')}</blockquote><p>가려진 브랜드는?</p>
      <div class="op-choices">${p.choices.map((c, k) => btn(c, k, esc(c.name))).join('')}</div>`
    : `<p class="dim">${i + 1}/${total} 출처 추적 · ${esc(p.label)}</p><p>"${esc(p.qText)}"에 답한 AI ${p.answers}곳이 근거로 인용한 페이지들이다. 이번 주 <b>가장 많은 AI가 함께 인용한</b> 페이지는?</p>
      <div class="op-choices">${p.choices.map((c, k) => btn(c, k, c.title && c.title !== c.domain ? `${esc(c.title.slice(0, 60))}<br><small>${esc(c.domain)}</small>` : esc(c.domain))).join('')}</div>`;
  return `<div class="challenge op">${head}${dare}${body}${reveal}${shown ? '<p class="then"><button class="big" data-act="opNext">다음 ▶</button></p>' : ''}${past}</div>`;
}
// 결과 날 달력 알림: 기존 챌린지 .ics 를 같이 씀
const opIcs = (o) => challengeIcs({ week: o.week, id: o.bet.id, name: o.bet.name });

// 표지 자료실 서랍 한 칸 (내용이 없으면 안 그림)
const fileTab = (title, html) => (html ? `<details class="file"><summary>${title}</summary>${html}</details>` : '');
function viewTitle() {
  const wk = op?.week ?? G.challengeWeek(st.raw); // 내기 링크로 열면 지난 회차일 수 있음
  return `<div class="cover"><img class="ufo" src="${IMG.ufo}" alt="" aria-hidden="true"><section class="center vcenter">
    <div class="logo"><img class="head" src="${IMG['alien-head']}" alt=""> 에일리언 주식회사</div>
    <p class="intro tagline">${esc(CONFIG.tagline)}</p>
    ${opBox()}
    <p class="dim who">${esc(CONFIG.who)}</p>
    <h2 class="main-intro">본편: 작전 상금으로 주식을 굴려 지구 땅을 사라</h2>
    <img class="title-art" src="${IMG['title-key']}" alt="UFO 위에서 돈가방을 든 외계인이 지구를 내려다보는 장면">
    <p>지구 AI들의 <b>실제 브랜드 추천 점수(GenRank)</b>가 주가. 무력은 실패했다. 이제 <b>돈으로 정복한다.</b></p>
    <button class="big" data-act="toBriefing">바로 시작</button>
    <button data-act="start">스토리 보고 시작</button>
    <p class="press" aria-hidden="true">▶ PRESS START</p>
    <div class="files"><h3>자료실</h3>${fileTab('이번 주 발견: 크게 오르고 내린 브랜드', findsBox())}${fileTab('외계인 연구소 보고서: 인용 페이지에서 찾은 사실', labBox())}${fileTab('주간 챌린지: 브랜드 하나 찍기', challengeBox())}${dexBox()}</div>
    ${IS_MOCK ? '<p class="mock">테스트 데이터로 실행 중</p>' : ''}
  </section></div>${footer(wk, st.raw[0].versions?.[st.raw[0].weeks.indexOf(wk)])}`;
}

// end=true 면 스토리 위로 화면이 어두워지며 타이틀 등장
function viewStory(end = false) {
  return `<section class="center brief story vcenter">
    <img class="story-img" src="${storyImg}" alt="지구에 착륙한 외계인이 지구인에게 프라이팬으로 맞는 장면">
    <div class="bubble">
      <b>작전 기록 #001 — 무력 침공</b><br>
      우주선을 타고 당당히 내렸다. "지구는 이제 우리 것이다!"<br>
      …3초 뒤, 프라이팬에 맞았다.<br><br>
      교훈: 지구인은 무력으로 이길 수 없다.
    </div>
    ${end ? `<div class="story-end">
      <div class="story-title">에일리언 주식회사</div>
      <div class="story-slogan">무력은 실패했다. 이제 돈으로 정복한다.</div>
      <button class="big" data-act="toBriefing">본부에 보고하기</button>
    </div>` : '<button class="big" data-act="storyEnd">그래서…</button>'}
  </section>${footer()}`;
}

function viewBriefing() {
  return `<section class="center brief">
    <img class="avatar" src="${IMG['commander-salute']}" alt="경례하는 외계인 사령관">
    <div class="bubble">
      <b>사령관 브리핑</b><br>
      지구인들은 매주 AI에게 "뭐가 제일 좋아?"라고 묻는다.<br>
      우리는 그 대화를 <b>도청</b>해서, AI가 추천하는 브랜드의 주식을 굴린다.<br><br>
      ① 종목을 누르면 차트와 추세선이 보인다. 추가 정보는 도청 에너지로 연다 (회차당 ${CONFIG.energyPerTurn}개)<br>
      ② 오를 것 같으면 <b>매수</b>, 떨어질 것 같으면 <b>매도(공매도)</b><br>
      ③ <b>다음 회차</b>를 누르면 실제 AI 순위 변화대로 정산된다<br>
      ④ 번 돈으로 <b>지구 땅</b>을 사라. ${G.landCost(0)}원부터.<br><br>
      시즌은 ${G.progress(st).total}회차${st.chapters.length > 1 ? ` (챕터 ${st.chapters.length}개)` : ''}. 목표는 지구 ${CONFIG.seasonGoalLand}% 이상. 100%면… 지구는 네 것이다.
    </div>
    <button class="big" data-act="practice">연습 시작 (실전 돈은 안 빠져)</button>
  </section>${footer()}`;
}

// 무료 기본 정보: 지금 회차까지의 점수 차트 + 추세선(지난 점수들의 직선 근사). 미래 점수는 절대 안 씀
function chart(b) {
  const pts = b.scores.slice(0, st.turn + 1).map((s, i) => [i, s]).filter(([, s]) => s != null);
  if (pts.length < 2) return '<p class="dim">이 챕터 첫 관측이라 아직 기록이 없어 (방법론이 바뀌면 예전 점수와 비교 불가)</p>';
  const n = pts.length, mx = pts.reduce((a, [x]) => a + x, 0) / n, my = pts.reduce((a, [, y]) => a + y, 0) / n;
  const slope = pts.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / pts.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  const fit = (x) => my + slope * (x - mx), x0 = pts[0][0], x1 = pts.at(-1)[0];
  const ys = [...pts.map(([, s]) => s), fit(x0), fit(x1)], lo = Math.min(...ys), hi = Math.max(...ys);
  const X = (i) => 8 + ((i - x0) / Math.max(1, x1 - x0)) * 224, Y = (s) => 72 - ((s - lo) / (hi - lo || 1)) * 60;
  const flat = Math.abs(slope) < my * 0.01; // 회차당 1% 미만이면 보합
  const dir = flat ? '→ 보합' : slope > 0 ? '↗ 상승' : '↘ 하락';
  const r0 = b.ranks?.[x0], r1 = b.ranks?.[x1];
  return `<svg viewBox="0 0 240 80" class="spark">
    <line x1="${X(x0)}" y1="${Y(fit(x0))}" x2="${X(x1)}" y2="${Y(fit(x1))}" stroke="#ffcc4d" stroke-width="1.5" stroke-dasharray="4 3"/>
    <polyline fill="none" stroke="#7CFF6B" stroke-width="2" points="${pts.map(([i, s]) => `${X(i)},${Y(s)}`).join(' ')}"/>
    ${pts.map(([i, s]) => `<rect x="${X(i) - 2}" y="${Y(s) - 2}" width="4" height="4" fill="#7CFF6B"/>`).join('')}</svg>
    <p class="${flat ? '' : slope > 0 ? 'g' : 'r'}">추세 ${dir} (회차당 ${slope > 0 ? '+' : ''}${slope.toFixed(1)}점)</p>
    <p class="dim">점수 ${pts[0][1]} → ${pts.at(-1)[1]}${r0 && r1 ? ` · 순위 ${r0}위 → ${r1}위` : ''} (최근 ${n}회차)</p>`;
}

function intelPanel() {
  const b = st.selected && G.findBrand(st, st.current, st.selected);
  if (!b) return `<aside class="panel" id="intel"><h3>${ico('hud-headset')} 도청 장치</h3><p class="dim">종목을 눌러 도청 대상을 고르세요.</p><p>남은 에너지: ${ico('hud-battery').repeat(st.energy) || '없음'}</p></aside>`;
  const u = (k) => st.unlocked[`${k === 'cite' ? st.current : b.id}:${k}`]; // 출처 기사는 시장 단위라 한 번 열면 그 시장 전체
  const lock = (k, label) => `<button class="lock" data-act="unlock" data-kind="${k}">${ico('hud-battery')} ${label} 열람 (에너지 1)</button>`;
  const m = market();
  return `<aside class="panel" id="intel"><h3>${ico('hud-headset')} 도청 장치</h3><p><b>${esc(b.name)}</b></p>
    <p>남은 에너지: ${ico('hud-battery').repeat(st.energy) || '없음'}</p>
    <h4>관측 기록 (무료)</h4>${chart(b)}${grLive('e', b.slug, `GenRank에서 ${esc(b.name)} 순위 보기↗`)}
    <h3>${ico('hud-battery')} 추가 도청</h3>
    ${u('ai') ? '<h4>도청 종합 신호</h4><div id="signal" class="dim">신호 분석 중...</div>' : ''}
    <h4>AI별 추천 차이</h4>${u('ai') ? '<div id="aivotes" class="dim">AI 대화 도청 중...</div>' : (st.upg.decoder ? '<div id="aivotes" class="dim" data-one>해독기 작동 중...</div>' : '') + lock('ai', 'AI별 추천')}
    <h4>지구 신문 해독</h4>${u('cite') ? `<div id="cites" class="dim">해독 중...</div>` : lock('cite', `AI 답변 속 근거 기사 (${esc(m.name)} 전체)`)}
    <button class="totrade" data-act="toTrade">매수·매도하러 가기 ▲</button>
  </aside>`;
}

// 이번 회차에 걸린 이벤트 카드 효과
function effects() {
  const m = st.mods, out = [];
  if ((m.landMul ?? 1) !== 1) out.push(`땅값 ${m.landMul < 1 ? '' : '+'}${Math.round((m.landMul - 1) * 100)}%`);
  if ((m.quizMul ?? 1) !== 1) out.push(`예측 보상 ×${m.quizMul}`);
  if ((m.missionMul ?? 1) !== 1) out.push(`임무 보상 ×${m.missionMul}`);
  return out.length ? `<p class="dim">이번 회차 효과: ${out.join(' · ')}</p>` : '';
}

// ── 개표 방송: 보유 종목 결과를 하나씩 공개 (전부 실제 값, 연출은 공개 순서뿐) ──
let reveal = 0, revealTimer = null;
const REVEAL_MS = 900;
function revealChart(hist, open) {
  const pts = hist.map((s, i) => [i, s]).filter(([, s]) => s != null), last = hist.length - 1;
  const shown = open ? pts : pts.filter(([i]) => i < last);
  if (!pts.length) return '';
  const ys = pts.map(([, s]) => s), lo = Math.min(...ys), hi = Math.max(...ys), x0 = pts[0][0];
  const X = (i) => 8 + ((i - x0) / Math.max(1, last - x0)) * 224, Y = (s) => 72 - ((s - lo) / (hi - lo || 1)) * 60;
  const newPt = open && hist[last] != null;
  return `<svg viewBox="0 0 240 80" class="spark">
    <polyline fill="none" stroke="#7CFF6B" stroke-width="2" points="${shown.map(([i, s]) => `${X(i)},${Y(s)}`).join(' ')}"/>
    ${shown.map(([i, s]) => i === last ? '' : `<rect x="${X(i) - 2}" y="${Y(s) - 2}" width="4" height="4" fill="#7CFF6B"/>`).join('')}
    ${newPt ? `<rect class="pop" x="${X(last) - 4}" y="${Y(hist[last]) - 4}" width="8" height="8" fill="#ffd84d"/>`
      : `<text x="${X(last) - 6}" y="46" fill="#ffd84d" font-size="20" class="${open ? '' : 'blinkq'}">${open ? '✕' : '?'}</text>`}</svg>`;
}
function viewReveal() {
  const r = st.lastReport, n = r.rows.length, done = reveal >= n * 2;
  return `<section class="center">
    <h2>지구 AI 개표 중… (${esc(r.week)})</h2>
    ${r.rows.map((x, i) => {
      if (reveal < i * 2) return '';
      const open = reveal >= i * 2 + 1;
      return `<div class="reveal-row ${open ? (x.pnl >= 0 ? 'up' : 'down') : ''}">
        <b>${esc(x.name)}</b> <span class="dim">${x.qty > 0 ? `${x.qty}주` : `공매도 ${-x.qty}주`}</span>
        ${revealChart(x.hist, open)}
        ${open ? `<p>${rk(x.r0)} → <b>${rk(x.r1)}</b> · 점수 ${x.s0} → ${x.s1 ?? '집계 밖'} · 주가 ${x.p0.toLocaleString()} → ${x.p1.toLocaleString()}
          <b class="${x.pnl >= 0 ? 'g' : 'r'}">${x.pnl >= 0 ? '+' : ''}${won(x.pnl)}</b></p>` : '<p class="dim">AI들의 답변을 세는 중…</p>'}
      </div>`;
    }).join('')}
    ${done ? `<p class="big-total">주식 손익 <b class="${r.total >= 0 ? 'g' : 'r'}">${r.total >= 0 ? '+' : ''}${won(r.total)}</b></p>
      <button class="big" data-act="toReport">정산 보기 ≫</button>` : '<button data-act="toReport">건너뛰기 ≫</button>'}
  </section>${footer(r.week, r.version)}`;
}
function stepReveal() {
  clearTimeout(revealTimer);
  revealTimer = setTimeout(() => {
    if (screen !== 'reveal') return;
    reveal += 1; render();
    const row = st.lastReport.rows[(reveal - 1) / 2]; // 홀수 = 한 종목 결과 공개, 짝수 = 다음 종목 등장
    sfx(row ? (row.pnl >= 0 ? 'up' : 'down') : 'tick');
    if (reveal < st.lastReport.rows.length * 2) stepReveal();
  }, REVEAL_MS);
}

function viewReform() {
  const f = st.lastReport.reform, sum = f.rows.reduce((a, x) => a + x.value, 0);
  return `<section class="center">
    <h1 class="g">지구 AI 대개편!</h1>
    <img class="story-img" src="${IMG.reform}" alt="번개 치는 AI 서버 타워 앞에서 당황한 외계인">
    <div class="bubble">${boss} 비상! 지구 AI의 채점 방식이 <b>v${esc(f.from)}.x → v${esc(f.to)}.x</b>로 바뀌었다.<br>
      예전 점수와 새 점수는 비교할 수 없다. 그래서 보유 주식은 전부 <b>지난 챕터 마지막 주가</b>로 강제 정산했다.<br>
      땅과 현금은 그대로다. <b>챕터 ${f.chapter}</b> 시작!</div>
    ${f.rows.length ? `<table>${f.rows.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.qty > 0 ? x.qty : `공매도 ${-x.qty}`}주 × ${x.price.toLocaleString()}</td>
      <td class="${x.value >= 0 ? 'g' : 'r'}">${won(x.value)}</td></tr>`).join('')}</table><p>정산 합계 <b>${won(sum)}</b></p>` : '<p class="dim">보유 주식이 없어 정산할 게 없었다.</p>'}
    <button class="big" data-act="toMarket">챕터 ${f.chapter} 시작</button>
  </section>${footer()}`;
}

function eventPopup() {
  const c = G.currentCard(st);
  if (!showEvent || !c) return '';
  return `<div class="modal"><section class="modal-box">
    <p class="r">긴급 보고${eventFromNext ? ' · 다음 회차로 가기 전에 처리해야 한다!' : ''}</p>
    <div class="card"><div class="art">${IMG['ev-' + c.id] ? `<img src="${IMG['ev-' + c.id]}" alt="">` : ''}</div><h2>${esc(c.title)}</h2><p>${esc(c.text)}</p></div>
    ${c.options.map((o, i) => {
      const cost = G.optionCost(st, o), poor = cost > st.cash;
      return `<button class="big opt" data-act="card" data-i="${i}" ${poor ? 'disabled' : ''}>${esc(o.label)}${cost && typeof o.cost === 'function' ? ` (${won(cost)})` : ''}${poor ? ' · 현금 부족' : ''}</button>`;
    }).join('')}
    ${c.quiz ? '<button data-act="cardLater">잠깐, 거래소에서 찾아보고 올게요 (다음 회차 전에 다시 뜸)</button>' : ''}
    <p class="dim">현금 ${won(st.cash)}</p>
  </section></div>`;
}

function quizPanel() {
  if (!st.quiz.length) return '';
  return `<h4>예측 (정답당 +${won(G.quizReward(st))}, 다음 회차로 넘어가면 채점)</h4>` + st.quiz.map((x, i) => `<div class="quiz"><p>${esc(x.text)}${G.quizRiskMul(st, x) > 1 ? ` <b class="r"><i class="dot r"></i> 고위험 ×${G.quizRiskMul(st, x)}</b>` : ''}</p>
    ${x.choices.map(([v, label]) => `<button class="pick ${x.pick === v ? 'on' : ''}" data-act="pick" data-i="${i}" data-v="${esc(v)}">${esc(label)}</button>`).join(' ')}</div>`).join('');
}

// 첫 턴만:지금 상태를 보고 다음에 할 일을 알려준다
function guide() {
  if (!tutorial) return '';
  const step = !st.selected ? '① 가운데 브랜드 카드 하나를 눌러라.'
    : !Object.keys(st.unlocked).length ? `② ${matchMedia('(max-width: 900px)').matches ? '아래로 내려가' : '오른쪽'} <b>도청 장치</b>에서 차트의 <b>추세선</b>을 보고, 추가 도청도 하나 열어봐라.`
    : !Object.keys(st.pos).length ? '③ 오를 것 같으면 수량을 정하고 <b>매수</b>!'
    : '④ 준비 끝. 아래 <b>다음 회차로</b>를 눌러 결과를 보자.';
  return `<b>신입 교육</b><br>${step}`;
}

function viewMarket() {
  const m = market();
  const rows = G.tradables(st, m.key);
  const prev = (b) => G.priceAt(b, Math.max(0, st.turn - 1));
  const pg = G.progress(st), pad = (n) => String(n).padStart(2, '0');
  const lastTurn = !tutorial && st.chapter === st.chapters.length - 1 && st.turn === st.start + st.totalTurns - 1;
  const stat = (icon, label, val) => `<span class="stat">${icon ? `<i>${icon}</i>` : ''}<span><small>${label}</small>${val}</span></span>`;
  const talk = tutorial ? guide()
    : lastTurn ? `<b>마지막 회차!</b> 시즌이 끝나면 남은 주식·현금으로 땅을 자동으로 산다. 목표는 지구 ${CONFIG.seasonGoalLand}%.`
    : `지구인들이 AI에게 ${esc(m.name)} 추천을 묻고 있군.<br>어디 한번 엿들어 볼까?`;
  return `<header>
      <span class="logo-s"><img class="head" src="${IMG['alien-head']}" alt=""> 에일리언 주식회사</span>
      <span class="pill">${tutorial ? '연습 회차' : `${ico('hud-calendar')} 시즌 모드 · 챕터 ${st.chapter + 1}`}</span>
      ${tutorial ? '<span class="dim">실전에 반영 안 됨</span>' : `<span class="turn">${pad(pg.now)} / ${pad(pg.total)}회차</span>`}
      ${stat(ico('hud-coin'), '현금', `<b class="g">${won(st.cash)}</b>`)}
      ${stat('', '총자산', `<b>${won(G.assets(st))}</b>`)}
      ${stat(ico('hud-earth'), '지구 매입률', `<b class="g">${st.land}%</b>`)}
      ${stat(ico('hud-rival'), '라이벌', `<b class="r">${st.rival.land}%</b>`)}
    </header>
    <div class="cols">
      <aside class="side">
        <div class="panel scene">
          <div class="bubble${tutorial ? ' guide' : ''}">${talk}</div>
          <img class="alien" src="${IMG.alien}" alt="책상에서 턱을 괴고 있는 외계인">
        </div>
        <div class="panel brief-card">
          <img class="face" src="${IMG.commander}" alt="선글라스 쓴 외계인 사령관">
          <div><h4>사령관 임무</h4><p>${esc(st.mission.text)}</p><span class="dim">성공 시 +${won(G.missionReward(st))}</span></div>
        </div>
        <div class="panel">
          <h4>보유 종목</h4>
          ${Object.keys(st.pos).length ? Object.entries(st.pos).map(([k, q]) => {
            const [key, id] = k.split('|'); const b = G.findBrand(st, key, id);
            return `<p>${esc(b.name)} <b class="${q < 0 ? 'r' : ''}">${q > 0 ? q : `공매도 ${-q}`}주</b></p>`;
          }).join('') : '<p class="dim">없음</p>'}
          ${effects()}
        </div>
      </aside>
      <main class="panel">
        <nav>${st.markets.map((x) => `<button class="tab ${x.key === st.current ? 'on' : ''}" data-act="tab" data-key="${esc(x.key)}">${ico(x.img)} <span class="tab-full">${esc(x.name)}</span><span class="tab-short">${esc(x.short ?? x.name)}</span></button>`).join('')}</nav>
        <p class="dim">주가 = AI 추천 점수 × ${CONFIG.priceScale}. AI가 더 많이 추천할수록 오른다. ${grLive('c', st.current, `GenRank에서 ${esc(market().name)} 순위 보기↗`)}</p>
        <div class="bcards">${rows.map((b) => {
          const p = G.priceAt(b, st.turn), d = pct(p, prev(b)), q = G.qtyOf(st, m.key, b.id);
          return `<div class="bcard${st.selected === b.id ? ' sel' : ''}" role="button" tabindex="0" data-act="select" data-id="${esc(b.id)}">
            <span class="bc-rank">${rk(b.ranks?.[st.turn])}</span>${ico(m.img)}<b class="bc-name">${esc(b.name)}</b>
            <span class="bc-price">${p.toLocaleString()}</span><span class="${d > 0 ? 'g' : d < 0 ? 'r' : ''}">${d > 0 ? '▲' : d < 0 ? '▼' : '-'} ${Math.abs(d).toFixed(1)}%</span>
            <span class="bc-meta">${q ? `보유 ${q > 0 ? q : `공매도 ${-q}`}주 · ` : ''}${riskBadge(m.key, b.id)}</span></div>`;
        }).join('') || `<p><b>이번 회차 감청 기록 없음</b></p><p class="dim">${esc(market().name)} 순위 데이터가 비어 있어요.</p><p>${st.markets.filter((x) => x.key !== st.current).map((x) => `<button data-act="tab" data-key="${esc(x.key)}">${esc(x.name)} 보기</button>`).join(' ')}</p>`}</div>
        <details class="fulltable"><summary>전체 순위표 보기 (점수·GenRank 링크)</summary>
        <table class="mkt">
          <tr><th>순위</th><th>브랜드</th><th>점수</th><th>주가</th><th>전 회차 대비</th><th>보유</th></tr>
          ${rows.map((b) => {
            const p = G.priceAt(b, st.turn), d = pct(p, prev(b)), q = G.qtyOf(st, m.key, b.id);
            return `<tr class="${st.selected === b.id ? 'sel' : ''}" data-act="select" data-id="${esc(b.id)}">
              <td>${rk(b.ranks?.[st.turn])}</td><td title="${esc(b.name)}">${ico(m.img)} ${esc(b.name)} ${gr('e', b.slug, '↗')} ${riskBadge(m.key, b.id)}</td><td>${b.scores[st.turn]}</td><td>${p.toLocaleString()}</td>
              <td class="${d > 0 ? 'g' : d < 0 ? 'r' : ''}">${d > 0 ? '▲' : d < 0 ? '▼' : '-'} ${Math.abs(d).toFixed(1)}%</td>
              <td>${q || ''}</td></tr>`;
          }).join('') || `<tr><td colspan="6" class="dim">이번 회차 ${esc(market().name)} 순위 데이터가 비어 있어요. 다른 시장 탭을 눌러 보세요.</td></tr>`}
        </table></details>
        ${G.rankGap(rows.map((b) => b.ranks?.[st.turn])) ? `<p class="dim">${G.rankGapNote(CONFIG.markets.find((x) => x.key === m.key)?.hide?.length)}</p>` : ''}
        ${Object.keys(st.risk).length ? `<p class="dim">위험도 = 이번 회차 AI 의견 일치 (<i class="dot g"></i> 안정 · <i class="dot y"></i> 보통 · <i class="dot r"></i> 고위험: 추천한 AI ${Math.round(CONFIG.risk.high * 100)}% 이하). 고위험은 배당 ×${CONFIG.risk.dividendMul.high}, 예측 보상 ×${CONFIG.risk.quizMul.high}</p>` : ''}
        <div class="trade">
          <label>수량 <input type="number" min="1" value="${qty}" id="qty"></label>
          <span>보유 현금 <b class="g">${won(st.cash)}</b></span>
          <button class="big buy" data-act="buy">매수</button>
          <button class="big sell" data-act="sell">매도 / 공매도</button>
        </div>
        ${quizPanel()}
      </main>
      ${intelPanel()}
    </div>
    <div class="dock">
      <div class="land">
        <small>지구 매입까지</small>
        <div class="progress"><i style="width:${st.land}%"></i></div>
        <b>${st.land}%</b>
        <button data-act="land">땅 1% 사기 (${won(G.myLandCost(st))})</button>
      </div>
      <div class="shop"><small>업그레이드</small>${Object.entries(CONFIG.upgrades).map(([k, x]) => `<button data-act="upg" data-k="${k}" ${st.upg[k] ? 'disabled' : ''}>${x.name} <b>${st.upg[k] ? '보유' : won(x.cost)}</b><small>${esc(x.desc)}</small></button>`).join('')}</div>
      <button class="big next" data-act="next">다음 회차로 ≫</button>
    </div>
    ${eventPopup()}
    ${footer()}`;
}

const NEWS = { new: '[신규 상장]', drop: '[상장 폐지 위기]', surge: '[급등]' };
function viewReport() {
  const r = st.lastReport, cnt = (v) => `data-to="${v}" data-won`; // 숫자 카운트업 대상
  const mood = r.total >= CONFIG.boomPnl ? 'boom' : r.total <= -CONFIG.boomPnl ? 'crash' : '';
  return `<section class="center report ${mood}">
    <h2>${tutorial ? '연습' : `${r.no}회차`} 정산 (${esc(r.week)})</h2>
    ${r.rows.length ? `<table>${r.rows.map((x) => `<tr><td><b>${esc(x.name)}</b> ${gr('e', x.slug, '↗')} ${rk(x.r0)}→${rk(x.r1)},
      점수 ${x.s0}→${x.s1 ?? '집계 밖'}${x.s1 != null ? ` (${signed(x.s1 - x.s0)})` : ''} → 주가 ${signed(x.p1 - x.p0)}
      × ${x.qty > 0 ? x.qty : `공매도 ${-x.qty}`}주</td><td class="${x.pnl >= 0 ? 'g' : 'r'}">${won(x.pnl)}</td></tr>`).join('')}</table>` : '<p class="dim">보유 종목이 없었다.</p>'}
    ${mood ? `<div class="react"><img src="${IMG.alien}" alt=""><span>${mood === 'boom' ? '꺄오! 지구 AI가 내 편이다!!' : '으아… 우주선 할부금이…'}</span></div>` : ''}
    <p>주식 손익 <b class="${r.total >= 0 ? 'g' : 'r'}" ${cnt(r.total)}>${won(r.total)}</b></p>
    ${(r.rows.length || r.news?.length) && gr('c', st.current) ? `<p class="dim">↗ = 해당 GenRank.com 페이지 ${SPOIL}</p>` : ''}
    ${r.news?.length ? `<div class="breaking"><h3>지구 AI 속보</h3>${r.news.map((n) => `<p class="news-${n.kind}">${NEWS[n.kind]} <b>${esc(n.name)}</b> ${gr('e', n.slug, '↗')} <span class="dim">${esc(n.market)}</span> ${rk(n.r0)} → <b>${rk(n.r1)}</b>${n.held ? ' <b class="g">· 내 종목!</b>' : ''}</p>`).join('')}</div>` : ''}
    ${r.quiz.length ? `<h3>예측 결과</h3><table class="quizres">${r.quiz.map((x) => {
      const name = (v) => x.choices.find(([c]) => c === v)?.[1] ?? '-';
      return `<tr><td>${esc(x.text)}</td><td>내 답: ${esc(name(x.pick))}</td><td>정답: ${esc(x.ans == null ? '없음' : name(x.ans))}</td>
        <td class="${x.ok ? 'g' : 'r'}">${x.ok ? '정답' : x.pick == null ? '미응답' : '오답'}${x.mul > 1 ? ` ×${x.mul}` : ''}</td></tr>`;
    }).join('')}</table>` : ''}
    ${r.quizCash ? `<p>예측 보상 +<b class="g" ${cnt(r.quizCash)}>${won(r.quizCash)}</b></p>` : ''}
    ${r.rows.filter((x) => !x.div && x.qty > 0 && x.risk === 'high' && CONFIG.dividend[x.r1 - 1]).map((x) => `<p class="dim"><i class="dot r"></i> ${esc(x.name)} ${x.r1}위지만 고위험(AI 의견 분열)이라 배당 없음</p>`).join('')}
    ${r.rows.filter((x) => x.div).map((x) => `<p>${ico('hud-coin')} 배당: ${esc(x.name)} ${x.r1}위 × ${x.qty}주 <b class="g">+${won(x.div)}</b></p>`).join('')}
    ${r.rent ? `<p>${ico('hud-earth')} 땅 임대료: 지구 ${st.land}% +<b class="g" ${cnt(r.rent)}>${won(r.rent)}</b></p>` : ''}
    ${r.vault ? `<div class="bubble">${ico('ufo')} 우주선 금고 발동! 파산 직전에 비상금이 나와 총자산이 ${won(CONFIG.vaultCash)}이 됐다. 다음은 없다…</div>` : ''}
    <div class="bubble">${boss} ${r.missionOk ? `임무 성공! 보너스 <b ${cnt(r.missionCash)}>${won(r.missionCash)}</b> 지급.` : '임무 실패. 본부가 실망하고 있다…'}</div>
    ${tutorial ? `<div class="bubble">${boss} 연습 끝! 이렇게 AI 순위가 바뀌면 주가가 따라 움직인다.<br>이제 진짜다. 연습에서 쓴 돈은 잊어라. 자금 ${won(CONFIG.startCash)}으로 새로 시작한다.</div>
    <button class="big" data-act="skip">실전 시작 ≫</button>`
    : `<button class="big" data-act="${st.ending ? 'toEnding' : 'toMarket'}">${st.ending ? '결과 보기' : '다음 회차 시작'}</button>`}
  </section>${footer(r.week, r.version)}`;
}

// 엔딩 화면 '다음 도전': 아직 못 본 좋은 엔딩 중 우선순위가 가장 높은 것의 힌트 (다시 그려도 같은 것)
const nextGoal = () => {
  const seen = loadDex(), k = CONFIG.endings.priority.find((x) => x !== st.ending && x !== 'recall' && !seen.includes(x));
  return k ? `<p class="goal">다음엔 <b>${k === 'cat' ? '???' : esc(ENDINGS[k].title)}</b>에 도전: ${esc(ENDINGS[k].hint)}</p>` : '';
};
// 엔딩 그림(assets/ending-*.webp) + 외계인 한마디 말풍선
const pic = (name, alt, say) => `<div class="end-pic"><img class="story-img" src="${IMG[name]}" alt="${alt}"><span class="end-say">${say}</span></div>`;
const ENDINGS = {
  conquer: { hint: '땅 100%를 사는 순간. 오를 종목에 몰고, 땅은 일찍 살수록 임대료가 쌓인다', title: '지구 정복 100%', art: `<img class="story-img" src="${conquerImg}" alt="연단 위에서 두 팔 벌린 외계인과 절하는 지구인들">`, text: '이제 치킨은 전부 내 것이다…' },
  partial: { hint: `시즌이 끝날 때 땅 ${CONFIG.seasonGoalLand}% 이상`, title: '부분 정복', art: pic('ending-partial', '깃발을 꽂고 반쯤 칠한 지도를 든 외계인', '절반은 내 거다!'), text: '다음 시즌에 마저 사주마.' },
  recall: { hint: `시즌이 끝날 때 땅 ${CONFIG.seasonGoalLand}% 미만 (특별 엔딩 조건도 없으면)`, title: '본국 소환', art: pic('ending-recall', '울상으로 상자를 우주선에 싣는 외계인', '짐 싸는 중…'), text: '사령관: 실망이다. 당장 돌아와라.' },
  bankrupt: { hint: '총자산이 0 아래로 떨어지면. 공매도는 크게 잃을 수 있다', title: '파산', art: pic('ending-bankrupt', '편의점 앞을 빗자루로 쓰는 외계인', '어서오세요~'), text: '외계인은 지구 편의점에서 알바를 시작했다.' },
  rival: { hint: '라이벌이 먼저 땅 100%를 사면', title: '라이벌의 승리', art: pic('ending-rival', '왕관 쓴 보라색 라이벌이 지구 위에서 웃고 외계인은 우는 장면', '내 지구…'), text: '라이벌 행성이 지구를 먼저 사버렸다.' },
  wolf: { hint: `주식으로 돈을 벌고, 그중 ${CONFIG.endings.wolfShare * 100}% 이상이 공매도 수익이면`, title: '월가의 늑대', art: pic('ending-wolf', '폭락 차트 앞에서 돈이 날리는 가운데 울부짖는 선글라스 외계인', '아우~ 공매도!'), text: '남들이 울 때 나는 웃었다. 떨어지는 것도 돈이 된다.' },
  aigod: { hint: `예측 문제를 ${CONFIG.endings.aigodMin}개 이상 풀고 ${CONFIG.endings.aigodRate * 100}% 이상 맞히면`, title: 'AI의 신', art: pic('ending-aigod', '빛나는 수정구를 들고 안테나 사이에 떠 있는 외계인', '다음 주 1위는…'), text: '지구 AI가 무슨 말을 할지 나는 이미 알고 있다.' },
  chicken: { hint: `시즌 내내 ${CONFIG.markets.find((m) => m.q === CONFIG.endings.chickenQ)?.label ?? '외식'} 종목만 거래하면`, title: '치킨 교주', art: pic('ending-chicken', '제단 위 빛나는 치킨 다리에 기도하는 외계인과 지구인들', '치킨은 진리다'), text: '외식만 판 결과, 나는 치킨 신의 대리인이 되었다.' },
  friend: { hint: `긴급 보고에서 지구인을 돕는 선택을 ${CONFIG.endings.friendHelps}번 하면`, title: '지구인 친구', art: pic('ending-friend', '한옥 마당에서 지구인 이웃들과 김장하는 외계인', '김장 도와줄게!'), text: '정복은 못 했지만… 지구인들이 김장하는 날 불러준다.' },
  cat: { hint: '지구 최강의 생명체에게 계속 잘 보이면…', title: '고양이 행성', art: pic('ending-cat', '왕좌에 앉은 고양이에게 생선 요리를 바치는 외계인', '…집사 1호입니다'), text: '츄르를 세 번 바쳤다. 이제 지구의 진짜 주인은 고양이다. 나는 집사가 되었다.' },
};

const endRet = () => pct(G.assets(st) + st.landSpent, CONFIG.startCash); // 수익률 (땅에 쓴 돈도 자산으로 침)

function viewEnding() {
  const e = ENDINGS[st.ending];
  const ret = endRet();
  const intro = !st.endingSeen; // 공유 토스트로 다시 그려도 연출은 한 번만
  st.endingSeen = true;
  const show = intro && st.ending === 'conquer'; // 진엔딩 등장 연출: 계약서 → 카메라 줌아웃 → 제목 → 동전 비 (클릭하면 건너뜀)
  const coins = show ? Array.from({ length: 28 }, () => `<i style="left:${Math.random() * 100}%;animation-delay:${4.4 + Math.random() * 2.5}s;animation-duration:${1.6 + Math.random()}s"></i>`).join('') : '';
  const art = st.ending === 'conquer' ? `<div class="stage"><div class="cam" style="--img:url(${conquerImg})">${e.art}<i class="crowd"></i><i class="glow"></i></div></div>` : e.art;
  return `<section class="center ending ${st.ending}${intro ? ' intro' : ''}"${show ? ' data-act="endSkip"' : ''}>
    ${show ? `<div class="contract"><p>지구 매입 계약서</p><b class="count" data-to="${st.land}">0%</b><span class="stamp">체결!</span></div><div class="coins" aria-hidden="true">${coins}</div>` : ''}
    <h1>${e.title}</h1>
    <div class="art">${art}</div>
    <p class="quote">"${e.text}"</p>
    ${st.lastReport?.autoLand ? `<p class="dim">${boss} 시즌 종료. 남은 주식·현금으로 본부가 땅 ${st.lastReport.autoLand}%를 자동으로 샀다.</p>` : ''}
    <p>지구 매입률 <b class="g">${st.land}%</b> · 수익률 <b>${ret.toFixed(1)}%</b> · 라이벌 ${st.rival.land}%</p>
    <button class="big" data-act="share">결과 공유하기</button>
    <button data-act="restart">다시 하기</button>
    ${nextGoal()}
    ${IS_MOCK ? '' : `<p class="dim">시즌 끝! 지금 실제 AI 추천 순위 보기: ${st.raw.map((m) => gr('c', m.key, `${esc(m.label)}↗`)).join(' · ')} (GenRank.com)</p>`}
  </section>${footer()}`;
}

// ── 공유 카드: 엔딩 그림 + 결과 + 출처(GenRank)를 1080×1350 PNG 한 장으로 ──
async function shareCard() {
  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), e = ENDINGS[st.ending], F = "'Galmuri11', monospace";
  await document.fonts.load(`bold 40px ${F}`).catch(() => {});
  const img = new Image(); img.src = st.ending === 'conquer' ? conquerImg : IMG['ending-' + st.ending]; await img.decode();
  const text = (t, y, size, color, { bold = true, outline = 0 } = {}) => {
    x.font = `${bold ? 'bold ' : ''}${size}px ${F}`; x.textAlign = 'center';
    if (outline) { x.lineWidth = outline; x.strokeStyle = '#000'; x.strokeText(t, W / 2, y); }
    x.fillStyle = color; x.fillText(t, W / 2, y);
  };
  const wrap = (t, max) => { const out = []; let line = ''; for (const ch of t) { if (x.measureText(line + ch).width > max) { out.push(line); line = ''; } line += ch; } return [...out, line]; };
  x.fillStyle = '#070d26'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#ffffff22'; for (let i = 0; i < 90; i++) x.fillRect((i * 397) % W, (i * 233) % H, 3, 3); // 별
  text('에일리언 주식회사', 88, 52, '#6be35a', { outline: 8 });
  const iw = 1000, ih = Math.min(640, Math.round(iw * img.height / img.width)), sh = img.width * ih / iw; // 너무 길면 가운데만
  x.fillStyle = '#000'; x.fillRect(34, 124, iw + 12, ih + 12);
  x.drawImage(img, 0, (img.height - sh) / 2, img.width, sh, 40, 130, iw, ih);
  let y = 130 + ih + 110;
  text(e.title, y, 76, '#ffd84d', { outline: 10 });
  x.font = `32px ${F}`; for (const l of wrap(`"${e.text}"`, 940).slice(0, 3)) { y += 58; text(l, y, 32, '#e8ecff', { bold: false }); }
  y += 90; text(`지구 매입률 ${st.land}%  ·  수익률 ${endRet().toFixed(1)}%`, y, 44, '#6be35a', { outline: 6 });
  text('▶ 너도 지구를 사볼래?', y + 110, 36, '#ffd84d', { bold: false });
  x.fillStyle = '#2f4f9a'; x.fillRect(0, H - 150, W, 4);
  text(`데이터: GenRank.com · 측정 주 ${week() ?? '-'} · ${weekTag(week())}${IS_MOCK ? ' · MOCK' : ''}`, H - 100, 26, '#8b95c9', { bold: false });
  text('각 상표는 해당 기업 소유이며 본 게임 및 GenRank.com과 제휴 관계가 없습니다.', H - 62, 22, '#8b95c9', { bold: false });
  text(location.host, H - 24, 24, '#e8ecff', { bold: false });
  return (await fetch(c.toDataURL('image/png'))).blob(); // toBlob 은 브라우저가 몇 초씩 미뤄서 그 사이 공유 창이 막힐 수 있음
}

// ── 그리기 ──
function render() {
  const views = { title: viewTitle, story: () => viewStory(), storyEnd: () => viewStory(true), briefing: viewBriefing, market: viewMarket, report: viewReport, reform: viewReform, reveal: viewReveal, ending: viewEnding };
  if (screen === 'loading') app.innerHTML = `<section class="center"><p>${error ? `데이터를 불러오지 못했어요: ${esc(error)}</p><button class="big" data-act="retry">다시 시도</button><p class="dim">계속 안 되면 잠시 뒤 다시 와 주세요.` : `${ico('hud-headset')} 지구 AI 도청 장치 연결 중...</p>${slow ? '<p>통신 상태 나쁨. 저장된 기록으로 먼저 시작할까?</p><button class="big" data-act="useSnap">저장된 기록으로 시작</button><p class="dim">GenRank 실제 응답을 저장해 둔 것(스냅샷)이에요. 기다리면 최신 데이터로 계속 연결돼요.</p>' : ''}<p>`}</p></section><footer>측정 주: 불러오는 중 · 출처: <a href="https://www.genrank.com" target="_blank" rel="noopener">GenRank.com</a></footer>`;
  app.className = tutorial ? 'tuto' : '';
  if (screen !== 'loading') app.innerHTML = views[screen]() + (tutorial || screen === 'briefing' ? '<button class="skip" data-act="skip">튜토리얼 건너뛰기 ✕</button>' : '')
    + `<button class="mute" data-act="mute" aria-label="효과음 켜기/끄기">${muted ? '♪ OFF' : '♪ ON'}</button>`
    + (toast ? `<div class="toast">${esc(toast)}</div>` : '')
    + (snapshot ? `<div class="snap-badge" title="GenRank API 에 닿지 않아 저장해 둔 실제 응답으로 진행 중">스냅샷 모드 · 측정 주 ${esc(snapshot.week)}</div>` : '');
  if (screen === 'market') fillRisk();
  if (screen === 'market' && st.selected && st.unlocked[`${st.current}:cite`]) fillNews();
  if (screen === 'market' && st.selected && (st.unlocked[`${st.selected}:ai`] || st.upg.decoder)) fillAiVotes();
  if (screen === 'market' && st.selected) slowPanels();
  if (screen === 'ending' && document.querySelector('.contract')) countUp();
}

// 숫자 카운트업: data-to 가 붙은 숫자를 0 → 실제 값까지 (엔딩 계약서 %, 정산 금액 data-won). 끝값은 처음부터 HTML 에 있어 실패해도 맞는 숫자
function countUp(ms = 1400) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of document.querySelectorAll('[data-to]')) {
    const to = Number(el.dataset.to), fmt = el.hasAttribute('data-won') ? won : (v) => v + '%', t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / ms); el.textContent = fmt(Math.round(to * k * (2 - k))); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}

// 도청 패널 실패 화면: 이유 + 다시 시도 (실패한 요청은 data.js 캐시에서 지워져서 다시 그리면 재요청)
const panelError = (what, e) => `<p class="r">${what}를 받아오지 못했어요 (${esc(e.message || '알 수 없는 오류')})</p><button data-act="retryPanel">다시 시도</button>`;
// 느린 응답: 도청 패널이 config.slowPanelMs 넘게 '...중' 이면 안내 한 줄 (다 받은 패널은 dim 클래스가 지워져 해당 없음)
function slowPanels() {
  setTimeout(() => document.querySelectorAll('#aivotes.dim, #cites.dim, #signal.dim').forEach((el) => {
    if (!el.dataset.slow) { el.dataset.slow = 1; el.insertAdjacentHTML('beforeend', '<br>응답이 늦어지고 있어요. GenRank 서버를 기다리는 중…'); }
  }), CONFIG.slowPanelMs);
}

// AI 이름은 텍스트만 (로고 X). 모르는 AI 는 id 끝부분
const AI_NAME = CONFIG.aiNames;
// 도청 종합 신호 칸을 '분석 중...' 대신 이유 한 줄로 끝낸다 (AI 데이터가 없거나 실패했을 때)
const signalOff = (msg) => { const el = document.getElementById('signal'); if (el) { el.className = ''; el.textContent = msg; } };
async function fillAiVotes() {
  const id = st.selected, wk = week();
  try {
    const qs = await loadAiAnswers(market());
    const box = document.getElementById('aivotes');
    if (!box || st.selected !== id) return;
    const votes = G.aiVotes(qs, id, wk);
    box.className = ''; // 로딩 중 흐린 글씨 해제
    if (!votes.length) { signalOff('AI 답변 기록이 없어 신호를 계산할 수 없어요'); box.textContent = '빈 결과: 이 회차에는 GenRank에 기록된 AI 답변이 없어서 AI별 추천을 보여 줄 수 없어요'; return; }
    if (box.hasAttribute('data-one')) { // 해독기: ChatGPT 한 곳만 무료로
      const v = votes.find((x) => x.model.startsWith('openai/')) || votes[0];
      box.innerHTML = `<p>해독기: <b>${esc(AI_NAME[v.model] || v.model.split('/').pop())}</b>는 질문 ${v.asked}개 중 <b class="${v.hit ? 'g' : 'r'}">${v.hit}개</b>에서 추천${v.avgRank ? ` (평균 ${v.avgRank.toFixed(1)}위)` : ''}</p>`;
      return;
    }
    const m = market(), pw = m.weeks[st.turn - 1]; // 지난 회차, 방법론 메이저 버전이 같을 때만 비교 (규칙 8)
    const prev = pw && G.major(m.versions?.[st.turn - 1]) === G.major(m.versions?.[st.turn]) ? G.aiVotes(qs, id, pw) : [];
    fillSignal(id, votes, prev).catch(() => signalOff('신호를 계산하지 못했어요'));
    const tr = G.aiTrend(prev, votes), nm = (x) => esc(AI_NAME[x] || x.split('/').pop());
    const trend = !prev.length ? '지난 회차 기록이 없어 동향은 다음 회차부터'
      : tr.up.length || tr.down.length ? [tr.up.length && `<b class="g">▲ ${tr.up.length}곳 더 추천</b> (${tr.up.map(nm).join(', ')})`, tr.down.length && `<b class="r">▼ ${tr.down.length}곳 덜 추천</b> (${tr.down.map(nm).join(', ')})`].filter(Boolean).join(' · ')
      : '지난 회차와 그대로';
    box.innerHTML = `<p>AI ${votes.length}개 중 <b class="g">${votes.filter((v) => v.hit).length}개</b>가 추천했다</p>`
      + `<p>AI 동향 (지난 회차 대비): ${trend}</p>`
      + `<p>${G.aiCalm(votes) ? '<i class="dot g"></i> 의견 일치: AI 대부분이 추천 → 잔잔한 편' : '<i class="dot y"></i> 의견 분분: 추천이 적거나 갈림 → 출렁일 수 있음'}</p>`
      + `<p class="dim">힌트일 뿐! AI가 마음을 바꿔도 점수는 반대로 갈 때가 있다</p>`
      + votes.map((v) => `<div class="bar"><span>${esc(AI_NAME[v.model] || v.model.split('/').pop())}</span><i style="width:${(v.hit / v.asked) * 100}%"></i><em>${v.avgRank ? `${v.avgRank.toFixed(1)}위` : '✕'}</em></div>`).join('')
      + `<p class="dim">막대 = 질문 ${qs.length}개 중 추천한 비율 · 숫자 = 추천할 때 평균 순위<br>도청한 질문: ${qs.map((q) => gr('q', q.slug, `"${esc(q.text)}"↗`) || `"${esc(q.text)}"`).join(', ')} · ${esc(wk)} 기준${gr('q', qs[0]?.slug) && ` ${SPOIL}`}</p>`;
  } catch (e) { signalOff('AI 데이터를 받아오지 못해 신호를 계산할 수 없어요'); const box = document.getElementById('aivotes'); if (box) { box.className = ''; box.innerHTML = panelError('AI 대화', e); } }
}

// 위험도 배지: 시장 탭을 처음 열 때 AI 데이터(하루 캐시)로 이번 회차 위험도를 계산. 실패하면 배지 없이 '보통' 취급
const RISK = { stable: '<i class="dot g"></i> 안정', normal: '<i class="dot y"></i> 보통', high: '<i class="dot r"></i> 고위험' };
const riskBadge = (key, id) => (st.risk[`${key}|${id}`] ? `<small class="risk risk-${G.riskAt(st, key, id)}">${RISK[G.riskAt(st, key, id)]}</small>` : '');
async function fillRisk() {
  const s = st, m = market(), k = `${m.key}:${s.chapter}:${s.turn}`;
  if ((s.riskDone ||= {})[k]) return;
  s.riskDone[k] = true;
  try {
    G.setRisk(s, m.key, await loadAiAnswers(m));
    if (st === s && screen === 'market' && s.turn === Number(k.split(':')[2])) render();
  } catch (e) { console.warn('위험도 계산 실패', e); }
}

// 도청 종합 신호: 순위 추세 + AI 동의 수 + (신문 해독을 열었으면) 출처 성격. 근거 숫자를 같이 보여준다
const SIGNAL = { strong: ['g', '상승 신호 강함'], weak: ['', '상승 신호 약함'], mixed: ['r', '신호 엇갈림'] };
async function fillSignal(id, votes, prev) {
  const m = market(), b = G.findBrand(st, st.current, id), wk = week();
  const articles = st.unlocked[`${st.current}:cite`] ? G.brandNews(await loadNews(m, wk).catch(() => []), id).articles : null;
  const box = document.getElementById('signal');
  if (!box || st.selected !== id) return;
  const s = G.signal({ trend: G.rankTrend(b, st.turn), agree: G.aiAgree(votes), agreePrev: prev.length ? G.aiAgree(prev) : null, articles });
  const [cls, label] = SIGNAL[s.level];
  box.className = '';
  box.innerHTML = `<p><b class="${cls}">${label}</b></p>`
    + s.parts.map((p) => `<p>${p.v > 0 ? '<i class="dot g"></i>' : p.v < 0 ? '<i class="dot r"></i>' : '<i class="dot n"></i>'} ${esc(p.text)}</p>`).join('')
    + '<p class="dim">실제 데이터로 만든 힌트일 뿐, 다음 회차를 보장하지 않는다</p>';
}

const CITE_TYPE = { portal: '블로그·포털', social: 'SNS·영상', community: '커뮤니티', directory: '디렉터리', shopping: '쇼핑', media: '언론', reference: '백과', public: '공공', other: '기타' };
async function fillNews() {
  const id = st.selected, wk = week(), m = market();
  try {
    const answers = await loadNews(m, wk);
    const box = document.getElementById('cites');
    if (!box || st.selected !== id) return;
    box.className = '';
    if (!answers.length) { box.textContent = '빈 결과: 이 회차에는 GenRank에 기록된 AI 답변이 없어서 해독할 기사가 없어요'; return; }
    const b = G.findBrand(st, st.current, id), news = G.brandNews(answers, id);
    const quotes = news.answers.map((a) => [a.model, G.quote(a.text, a.entities.find((e) => e.id === id).name, a.entities.filter((e) => e.id !== id).map((e) => e.name))]).filter(([, q]) => q).sort((x, y) => y[1].length - x[1].length).slice(0, 2); // 긴 설명 문장 먼저
    box.innerHTML = `<p>이번 주 AI 답변 ${news.total}개 중 <b class="${news.answers.length ? 'g' : 'r'}">${news.answers.length}개</b>가 ${esc(b.name)}을(를) 추천</p>`
      + quotes.map(([model, q]) => `<p class="quote-ai">"${esc(q)}" <span class="dim">— ${esc(AI_NAME[model] || model.split('/').pop())}</span></p>`).join('')
      + (news.articles.length ? '<p class="dim">이 추천의 근거로 인용된 기사</p>' + news.articles.slice(0, 3).map((c) => `<p><span class="dim">[${CITE_TYPE[c.type] || '기타'}]</span> ${esc(c.title)} <a href="${esc(c.url)}" target="_blank" rel="noopener" class="dim">원문↗</a>${c.n > 1 ? ` <span class="dim">· AI ${c.n}곳 인용</span>` : ''}</p>`).join('')
        : news.answers.length ? '<p class="dim">추천은 했지만 인용한 기사는 없다</p>' : '<p class="dim">이번 주 AI들은 이 브랜드를 추천하지 않았다</p>')
      + `<p class="dim">${esc(m.name)} · ${esc(wk)} 기준 · 출처: GenRank.com ${grLive('e', b.slug, `${esc(b.name)} 보기↗`)}</p>`;
  } catch (e) { const box = document.getElementById('cites'); if (box) { box.className = ''; box.innerHTML = panelError('AI 답변', e); } }
}

// ── 긴급 보고 타이밍: 제한 시간은 없고, 거래소에 들어온 뒤 랜덤 몇 초 뒤에 팝업 ──
function startClock() {
  const [lo, hi] = CONFIG.eventWindow;
  clock = { elapsed: 0, eventAt: lo + Math.floor(Math.random() * (hi - lo + 1)) };
  showEvent = false;
}
function goNext() {
  showEvent = false; G.nextTurn(st); st.selected = null;
  screen = st.lastReport.rows.length && !tutorial ? 'reveal' : 'report'; // 연습 턴은 바로 정산
  reveal = 0; render();
  if (screen === 'reveal') stepReveal();
}
function tick() {
  if (screen !== 'market' || tutorial || showEvent || st?.ending || document.hidden) return;
  clock.elapsed += 1;
  if (st.event && clock.elapsed === clock.eventAt) { eventFromNext = false; showEvent = true; render(); sfx('alarm'); }
}
setInterval(tick, 1000);

function say(msg, ms = 1800) { toast = msg || ''; render(); if (msg) setTimeout(() => { toast = ''; if (screen === 'ending') document.querySelector('.toast')?.remove(); else render(); }, ms); } // 엔딩은 다시 그리면 등장 연출이 끊김

app.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); } });
app.addEventListener('input', (e) => { if (e.target.id === 'qty') qty = Math.max(1, Number(e.target.value) || 1); });
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, prev = screen;
  if (!['buy', 'sell', 'unlock', 'land', 'endSkip', 'upg'].includes(act)) sfx('click'); // 이 다섯은 아래에서 결과에 맞는 소리
  if (act === 'mute') { const off = toggleMute(); el.textContent = off ? '♪ OFF' : '♪ ON'; bgm(!off && screen !== 'ending'); return; } // 다시 그리지 않음 (엔딩 연출 보호)
  if (act === 'toTrade') return document.querySelector('.trade')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (act === 'retry') return boot();
  if (act === 'useSnap') { useSnapshot(); return boot(); }
  if (act === 'opSnap') { useSnapshot(); return loadOp(); }
  if (act === 'retryPanel') return render();
  bgm(prev !== 'ending'); // 첫 클릭에 음악 시작 (브라우저가 그 전엔 소리를 막음), 엔딩에선 팡파르만
  if (act === 'start') screen = 'story';
  else if (act === 'storyEnd') screen = 'storyEnd';
  else if (act === 'toBriefing') screen = 'briefing';
  else if (act === 'practice') { st = G.newPractice(st.raw); tutorial = true; screen = 'market'; }
  else if (act === 'skip') { st = G.newGame(st.raw); tutorial = false; screen = 'market'; startClock(); // 실전은 항상 새 게임
    const o = loadOpSave(); if (o && op && o.week === op.week) { st.cash += o.reward; toast = `3분 작전 상금 ${won(o.reward)} 지급!`; setTimeout(() => { toast = ''; render(); }, 2500); } }
  else if (act === 'opRetry') { loadOp(); }
  else if (act === 'opAns') { const p = op.probs[opRun.i], c = p.choices[Number(el.dataset.i)]; opRun.picks[opRun.i] = Number(el.dataset.i); opRun.shown = true; sfx((p.type === 'tap' ? c.id === p.answer : c.url === p.top.url) ? 'mission' : 'error'); }
  else if (act === 'opNext') { opRun.i++; opRun.shown = false; }
  else if (act === 'opBet') {
    const ok = op.probs.map((p, i) => { const c = p.choices[opRun.picks[i]]; return p.type === 'tap' ? c.id === p.answer : c.url === p.top.url; });
    saveOp({ week: op.week, picks: opRun.picks, ok, bet: { ...op.bet, dir: el.dataset.v }, reward: ok.filter(Boolean).length * CONFIG.op.reward });
    opRun = { i: 0, picks: [], shown: false }; sfx('land');
  }
  else if (act === 'opCal') { const o = loadOpSave(); if (o) opIcs(o); return; }
  else if (act === 'opPlay') screen = 'briefing';
  else if (act === 'opShare') {
    const o = loadOpSave(), n = op.probs.length, score = o.ok.filter(Boolean).length;
    const url = `${location.origin}/?vs=${G.vsParam(o.week, score, o.bet.dir)}`;
    const text = `에일리언 주식회사 3분 작전 (${o.week}): 나는 ${score}/${n} 맞히고 ${o.bet.name} ${DIR[o.bet.dir]}에 걸었다. 같은 문제로 붙자, 지는 사람이 커피 사기`;
    if (navigator.share) navigator.share({ text, url }).catch(() => {});
    else { navigator.clipboard?.writeText(`${text} ${url}`).catch(() => {}); return say('내기 링크 복사 완료!'); }
    return;
  }
  else if (act === 'toMarket') { screen = screen === 'report' && st.lastReport.reform ? 'reform' : 'market'; if (screen === 'market') startClock(); }
  else if (act === 'card') { const err = G.chooseEvent(st, Number(el.dataset.i)); if (err) { sfx('error'); return say(err); } showEvent = false; if (st.eventMsg) return say(st.eventMsg, 3000); }
  else if (act === 'cardLater') showEvent = false; // 카드는 st.event 에 남아서 '다음 회차' 누를 때 다시 뜬다
  else if (act === 'tab') { st.current = el.dataset.key; st.selected = null; }
  else if (act === 'select') st.selected = el.dataset.id;
  else if (act === 'unlock') { const err = G.unlock(st, el.dataset.kind === 'cite' ? st.current : st.selected, el.dataset.kind); sfx(err ? 'error' : 'scan'); return say(err); }
  else if (act === 'buy' || act === 'sell') {
    if (!st.selected) { sfx('error'); return say('먼저 종목을 골라'); }
    const err = G[act](st, st.current, st.selected, qty);
    sfx(err ? 'error' : act);
    return say(err || (act === 'buy' ? '매수 완료' : '매도 완료'));
  }
  else if (act === 'pick') G.pick(st, Number(el.dataset.i), el.dataset.v);
  else if (act === 'chPick' || act === 'chPickId') {
    const [key, id] = act === 'chPickId' ? [el.dataset.key, el.dataset.id] : document.getElementById('chsel').value.split('|'), wk = G.challengeWeek(st.raw);
    const m = st.raw.find((x) => x.key === key), b = m.brands.find((x) => String(x.id) === id);
    saveCh({ market: key, id, name: b.name, week: wk, s0: b.scores[m.weeks.indexOf(wk)] });
  }
  else if (act === 'chNew') saveCh(null);
  else if (act === 'chCal') { const c = loadCh(); if (c) challengeIcs(c); return; }
  else if (act === 'upg') { const err = G.buyUpgrade(st, el.dataset.k); sfx(err ? 'error' : 'land'); return say(err || `${CONFIG.upgrades[el.dataset.k].name} 장착!`); }
  else if (act === 'land') {
    const msg = G.buyLand(st);
    if (st.ending !== 'conquer') { sfx(msg ? 'error' : 'land'); return say(msg || '지구 1% 매입!'); }
    screen = 'ending'; // 100% 매입 즉시 진엔딩 (토스트는 연출을 다시 그려 끊으므로 생략)
  }
  else if (act === 'next') {
    if (st.event && !tutorial) { eventFromNext = true; showEvent = true; sfx('alarm'); return render(); } // 긴급 보고는 회차마다 꼭 한 번 (고른 뒤 효과를 쓸 수 있게 거래소에 남음)
    return goNext();
  }
  else if (act === 'toEnding') screen = 'ending';
  else if (act === 'endSkip') { el.classList.add('skip'); el.removeAttribute('data-act'); return; } // 연출 건너뛰기 (다시 그리지 않음)
  else if (act === 'toReport') { clearTimeout(revealTimer); screen = 'report'; }
  else if (act === 'share') {
    const text = `에일리언 주식회사에서 지구의 ${st.land}%를 샀다! (${ENDINGS[st.ending].title})`;
    shareCard().then((blob) => {
      const file = new File([blob], 'alien-inc.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], text, url: location.href }).catch(() => {});
      // 파일 공유가 안 되는 브라우저(PC 등): 카드는 내려받고, 글+링크는 복사
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      navigator.clipboard?.writeText(`${text} ${location.href}`).catch(() => {});
      say('결과 카드 저장 + 링크 복사 완료!');
    }).catch(() => say('카드를 못 만들었어. 다시 눌러줘'));
    return;
  }
  else if (act === 'restart') { st = G.newGame(st.raw); screen = 'title'; }
  if (st?.ending === 'conquer' && screen === 'market') screen = 'ending';
  if (screen === 'ending' && prev !== 'ending') { saveDex(st.ending); bgm(false); sfx(st.ending === 'conquer' ? 'fanfare' : st.ending === 'bankrupt' ? 'bankrupt' : ['recall', 'rival'].includes(st.ending) ? 'down' : 'mission'); }
  render();
  if (act === 'select' && !tutorial && matchMedia('(max-width: 900px)').matches) document.getElementById('intel')?.scrollIntoView({ behavior: 'smooth' }); // 폰은 도청 장치(차트)가 매수·예측 아래라 바로 보여 줌 (튜토리얼은 맨 위 사령관 안내를 봐야 해서 제외)
  if (screen === 'report' && prev !== 'report') { // 정산: 카운트업 + 소리 (금전등록기 → 폭등/폭락 → 임무 결과)
    const r = st.lastReport;
    countUp(900); sfx('settle');
    if (Math.abs(r.total) >= CONFIG.boomPnl) setTimeout(() => sfx(r.total > 0 ? 'up' : 'down'), 500);
    setTimeout(() => sfx(r.missionOk ? 'mission' : 'fail'), 1100);
  }
});

// ── 시작 ──
// 처음 데이터 불러오기: 실패하면 다시 시도 버튼, config.slowMs 넘게 걸리면 '저장된 기록으로 시작' 버튼 (빈 데이터로 게임을 못 만들어도 같은 화면)
let bootId = 0; // 저장된 기록으로 다시 시작하면 늦게 끝난 예전 불러오기는 버린다
function boot() {
  const my = ++bootId;
  error = ''; slow = false; screen = 'loading'; render();
  const t = setTimeout(() => { slow = true; if (screen === 'loading' && !error && my === bootId) render(); }, CONFIG.slowMs);
  loadMarkets()
    .then((markets) => {
      if (my !== bootId) return;
      st = G.newGame(markets); screen = 'title'; loadOp();
      // 테스트용 (mock 전용): ?ending=wolf 처럼 주소에 붙이면 그 엔딩 화면으로 바로 간다. 실제 데이터에선 무시
      const end = IS_MOCK && new URLSearchParams(location.search).get('ending');
      if (end && ENDINGS[end]) { st.ending = end; if (end === 'conquer') st.land = 100; saveDex(end); screen = 'ending'; }
    })
    .catch((e) => { if (my !== bootId) return; console.error(e); error = e.message || '알 수 없는 오류'; })
    .finally(() => { clearTimeout(t); if (my === bootId) render(); });
}
boot();
