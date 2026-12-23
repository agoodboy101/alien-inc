// 검색 노출용 정적 페이지: npm run build 끝에 자동 실행 (vite build 다음)
// public/snapshot/ 의 GenRank 응답 원문으로 시장·브랜드·질문 페이지를 dist/ 에 HTML 로 굽는다. 새 API 호출 없음.
// 점수·순위는 응답 값 그대로 (게임과 같게 소수 1자리 반올림만), 방법론 메이저 버전이 다른 회차끼리는 비교하지 않는다 (규칙 8).
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../src/config.js';
import { normalizeHistory, normalizeResults, genrankUrl } from '../src/data.js';
import { rankGap, rankGapNote, labReport, makeOp } from '../src/game.js';

const SITE = 'https://alien-inc-game.vercel.app', DIST = 'dist', SNAP = 'public/snapshot';
const ix = JSON.parse(fs.readFileSync(`${SNAP}/index.json`, 'utf8'));
const raw = (p, params = {}) => {
  const f = ix.files[new URLSearchParams({ path: p, language: 'ko', ...params }).toString()];
  return f ? JSON.parse(fs.readFileSync(`${SNAP}/${f}.json`, 'utf8')) : null;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const major = (v) => String(v ?? '').split('.')[0];
const gr = (kind, id, text = 'GenRank↗') => { const u = genrankUrl(kind, id); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${text}</a>` : ''; }; // 해당 GenRank.com 페이지
const aiName = (m) => CONFIG.aiNames[m] || m.split('/').pop();
const shell = fs.readFileSync(`${DIST}/index.html`, 'utf8');
const styles = shell.match(/<link rel="stylesheet"[^>]*>/g).join('\n  '); // 빌드된 CSS (해시 파일명) 그대로
const NOTE = 'AI 추천 점수 = 지구 AI들이 질문에 답할 때 이 브랜드를 얼마나 자주·앞에 추천했는지 GenRank 가 잰 값입니다. 맛·품질·판매 순위가 아닙니다.';
const urls = [];
const ogName = (url) => url.replace(/^\/|\/$/g, '').replace(/\//g, '-') + '.jpg'; // scripts/og.js 가 찍은 페이지별 공유 그림 (og.js 와 같은 규칙)
const ogImage = (url) => (url !== '/' && fs.existsSync(`${DIST}/og/${ogName(url)}`) ? `${SITE}/og/${ogName(url)}` : `${SITE}/og.png`);

function head({ title, desc, url }) {
  return `<title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}" />
  <link rel="canonical" href="${SITE}${url}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="에일리언 주식회사" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(desc)}" />
  <meta property="og:url" content="${SITE}${url}" />
  <meta property="og:image" content="${ogImage(url)}" />
  <meta name="twitter:card" content="summary_large_image" />`;
}
const foot = (week) => `<footer>측정 주: ${esc(week)} | 출처: <a href="https://www.genrank.com" target="_blank" rel="noopener">GenRank.com</a> (Source)
  | 각 상표는 해당 기업 소유이며 본 게임 및 GenRank.com과 제휴 관계가 없습니다.</footer>`;

function page(url, { title, desc, week, body }) {
  urls.push(url);
  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${head({ title, desc, url })}
  <link rel="icon" type="image/png" href="/favicon.png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  ${styles}
</head>
<body>
<main class="seo">
  <nav><a href="/"><img class="ico" src="/favicon.png" alt=""> 에일리언 주식회사</a> · <a href="/">게임 하러 가기 ▶</a></nav>
  ${body}
  <p class="dim">${NOTE}</p>
</main>
${foot(week)}
</body>
</html>
`;
  fs.mkdirSync(path.join(DIST, url), { recursive: true });
  fs.writeFileSync(path.join(DIST, url, 'index.html'), html);
}

// 시장마다: 최신 회차 순위 + 같은 메이저 버전 회차들의 기록 + 그 주 AI 답변
const markets = CONFIG.markets.map((m) => {
  const h = normalizeHistory(raw(`/categories/${m.key}/history`, { weeks: 26, top: 12 }));
  const n = h.weeks.length - 1, week = h.weeks[n];
  const block = h.weeks.map((_, i) => i).filter((i) => major(h.versions[i]) === major(h.versions[n])); // 규칙 8
  const brands = h.brands.filter((b) => !(m.hide || []).includes(b.name) && b.ranks[n] != null).sort((a, b) => a.ranks[n] - b.ranks[n]);
  const hidden = h.brands.some((b) => (m.hide || []).includes(b.name) && b.ranks[n] != null); // 이번 회차에 숨긴 중복 항목이 있었는지
  for (const b of brands) b.url = `/brand/${m.key}/${b.id.slice(0, 8)}/`;
  const qs = (raw(`/categories/${m.key}/questions`, { limit: 20 })?.questions || [])
    .filter((q) => q.status === 'active').slice(0, CONFIG.aiQuestions) // 게임(data.js loadQuestions)과 같은 질문
    .map((q) => ({ ...q, url: `/question/${q.slug}/`, answers: normalizeResults(raw(`/questions/${q.slug}/results`, { week }) || {}, week) }))
    .filter((q) => q.answers.length);
  return { ...m, h, n, week, block, brands, hidden, qs, url: `/market/${m.key}/` };
});

const delta = (m, b) => {
  const p = m.n - 1;
  if (p < 0 || major(m.h.versions[p]) !== major(m.h.versions[m.n]) || b.scores[p] == null) return '-';
  const d = Math.round((b.scores[m.n] - b.scores[p]) * 10) / 10;
  return d > 0 ? `<span class="g">▲${d}</span>` : d < 0 ? `<span class="r">▼${-d}</span>` : '0';
};
const top3 = (m) => m.brands.slice(0, 3).map((b) => `${b.ranks[m.n]}위 ${b.name}`).join(', ');

for (const m of markets) {
  page(m.url, {
    title: `${m.label} AI 추천 순위 (${m.week}) | 에일리언 주식회사`,
    desc: `${m.week} 기준 지구 AI들이 ${m.label} 질문에 가장 많이 추천한 브랜드: ${top3(m)}. GenRank AI 추천 점수로 하는 주식 게임.`,
    week: m.week,
    body: `<h1>${esc(m.label)} — AI 추천 순위</h1>
  <p>${esc(m.week)} 측정 · 방법론 v${esc(m.h.versions[m.n])} · 게임 속 주가 = AI 추천 점수 × ${CONFIG.priceScale} · ${gr('c', m.key, 'GenRank.com 에서 보기↗')}</p>
  <table><tr><th>순위</th><th>브랜드</th><th>AI 추천 점수</th><th>지난 회차 대비</th></tr>
  ${m.brands.map((b) => `<tr><td>${b.ranks[m.n]}</td><td><a href="${b.url}">${esc(b.name)}</a> <small>${gr('e', b.slug)}</small></td><td>${b.scores[m.n]}</td><td>${delta(m, b)}</td></tr>`).join('\n  ')}
  </table>
  ${rankGap(m.brands.map((b) => b.ranks[m.n])) ? `<p class="dim">${rankGapNote(m.hidden)}</p>` : ''}
  <h2>이번 주 AI에게 물어본 질문</h2>
  <ul>${m.qs.map((q) => `<li><a href="${q.url}">${esc(q.text)}</a> (AI 답변 ${q.answers.length}개) <small>${gr('q', q.slug)}</small></li>`).join('')}</ul>`,
  });

  for (const b of m.brands) {
    const seen = m.qs.map((q) => ({ q, hits: q.answers.map((a) => [a.model, a.entities.find((e) => e.id === b.id)?.rank]).filter(([, r]) => r != null) }));
    page(b.url, {
      title: `${b.name} ${m.label} AI 추천 점수·순위 (${m.week}) | 에일리언 주식회사`,
      desc: `${m.week} 기준 ${b.name}: ${m.label} 시장 AI 추천 ${b.ranks[m.n]}위, 점수 ${b.scores[m.n]}. 회차별 기록과 AI별 추천 여부 (GenRank 데이터).`,
      week: m.week,
      body: `<h1>${esc(b.name)}</h1>
  <p><a href="${m.url}">${esc(m.label)}</a> 시장 · ${esc(m.week)} 측정 AI 추천 <b>${b.ranks[m.n]}위</b> · 점수 <b>${b.scores[m.n]}</b> (게임 주가 ${Math.round(b.scores[m.n] * CONFIG.priceScale)}) · ${gr('e', b.slug, 'GenRank.com 에서 보기↗')}</p>
  <h2>회차별 기록 (방법론 v${esc(major(m.h.versions[m.n]))}.x 회차만)</h2>
  <table><tr><th>측정 주</th><th>방법론</th><th>순위</th><th>AI 추천 점수</th></tr>
  ${m.block.map((i) => `<tr><td>${m.h.weeks[i]}</td><td>v${esc(m.h.versions[i])}</td><td>${b.ranks[i] ?? '-'}</td><td>${b.scores[i] ?? '-'}</td></tr>`).join('\n  ')}
  </table>
  <h2>${esc(m.week)} AI 답변에서 추천한 AI</h2>
  <ul>${seen.map(({ q, hits }) => `<li><a href="${q.url}">${esc(q.text)}</a> <small>${gr('q', q.slug)}</small>: ${hits.length ? hits.map(([mo, r]) => `${esc(aiName(mo))} ${r}위`).join(', ') : '추천한 AI 없음'} (답변 ${q.answers.length}개 중 ${hits.length}개)</li>`).join('')}</ul>`,
    });
  }

  for (const q of m.qs) {
    page(q.url, {
      title: `"${q.text}" 지구 AI들의 답 (${m.week}) | 에일리언 주식회사`,
      desc: `${m.week}에 AI ${q.answers.length}곳에 "${q.text}"라고 물었을 때 추천한 브랜드와 인용한 출처 (GenRank 데이터).`,
      week: m.week,
      body: `<h1>"${esc(q.text)}"</h1>
  <p><a href="${m.url}">${esc(m.label)}</a> 시장 · ${esc(m.week)} 측정 · AI 답변 ${q.answers.length}개 · ${gr('q', q.slug, 'GenRank.com 에서 보기↗')}</p>
  ${q.answers.map((a) => `<h2>${esc(aiName(a.model))}</h2>
  <p>추천 순서: ${[...a.entities].sort((x, y) => x.rank - y.rank).map((e) => esc(e.name)).join(' → ') || '추천 브랜드 없음'}</p>
  ${a.citations.length ? `<p class="dim">인용 출처: ${a.citations.slice(0, 5).map((c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener nofollow">${esc(c.domain)}</a>`).join(', ')}</p>` : ''}`).join('\n  ')}`,
    });
  }
}

// 외계인 연구소 보고서: /report/ 페이지 + 게임 표지가 읽는 report.json (새 API 호출 없음, 스냅샷 그대로)
const labWeek = markets.map((m) => m.week).sort().at(-1);
const facts = labReport(markets.map((m) => ({ label: m.label, week: m.week, qs: m.qs })));
fs.writeFileSync(`${DIST}/report.json`, JSON.stringify({ week: labWeek, facts }));
const factHtml = facts.map((f) => `<li>${esc(f.text)}<br><small class="dim">근거: ${esc(f.why)}${f.url ? ` · <a href="${esc(f.url)}" target="_blank" rel="noopener nofollow">인용된 페이지↗</a>` : ''}${f.q ? ` · <a href="/question/${esc(f.q)}/">AI 답변 전체</a> ${gr('q', f.q)}` : ''}</small></li>`).join('');
page('/report/', {
  title: `외계인 연구소 보고서 (${labWeek}) — AI 추천 데이터에서 찾은 사실 | 에일리언 주식회사`,
  desc: facts.map((f) => f.text).join(' / ').slice(0, 150),
  week: labWeek,
  body: `<h1>외계인 연구소 보고서</h1>
  <p>GenRank API의 질문별 AI 답변과 답변 속 인용 페이지를 겹쳐 봐야 보이는 사실입니다. 숫자는 저장해 둔 실제 API 응답으로 빌드할 때 계산합니다 (${esc(labWeek)} 측정까지).</p>
  <ol>${factHtml}</ol>
  <p class="dim">사실을 보여 줄 뿐 미래를 보장하지 않습니다. 인용이 순위를 바꿨다는 뜻이 아니라, 함께 인용됐다는 사실만 셉니다.</p>`,
});

// 첫 화면(index.html): 메타 태그 + 게임이 뜨기 전에 보이는 본문 (main.js 가 #app 을 덮어씀)
const week = markets.map((m) => m.week).sort().at(-1);
const desc = CONFIG.tagline;
// 3분 작전 문제: 게임(main.js loadOp)과 같은 입력으로 만든다 → JS 가 켜지면 같은 1번 문제가 그대로 버튼으로 뜸
const opAt = (wk) => makeOp(markets.filter((m) => CONFIG.op.markets.includes(m.q) && m.h.weeks.includes(wk)).map((m) => {
  const i = m.h.weeks.indexOf(wk), qs = (raw(`/categories/${m.key}/questions`, { limit: 20 })?.questions || []).filter((q) => q.status === 'active').slice(0, CONFIG.aiQuestions);
  return { key: m.key, label: m.label, week: wk,
    brands: m.h.brands.filter((b) => !(m.hide || []).includes(b.name) && b.scores[i] != null).map((b) => ({ id: b.id, name: b.name, score: b.scores[i], rank: b.ranks[i] })),
    qs: qs.map((q) => ({ slug: q.slug, text: q.text, answers: normalizeResults(raw(`/questions/${q.slug}/results`, { week: wk }) || {}, wk) })).filter((q) => q.answers.length) };
}));
const opNow = opAt(week), q1 = opNow?.probs[0];
const redact = (t) => esc(t).replaceAll('■■■', '<span class="redact">■■■</span>');
const q1Html = q1 ? `<h2>이번 주 1번 문제 (${esc(q1.week)} 측정, ${esc(q1.label)})</h2>
  <p>지구인이 AI에게 "${esc(q1.qText)}"라고 묻자 나온 ${esc(aiName(q1.model))}의 답:</p>
  <blockquote class="op-quote">${redact(q1.masked)}</blockquote>
  <p>가려진 브랜드는? ${q1.choices.map((c, k) => `${k + 1}) ${esc(c.name)}`).join(' · ')} <small class="dim">(게임이 뜨면 바로 눌러서 답할 수 있어요)</small></p>` : '';
// 지난주 실제 작전 예시: 지난 회차 문제 + 정답 + 추적한 출처 + 그다음 회차 실제 점수 (같은 방법론 메이저 버전일 때만, 규칙 8)
const pm = markets.find((m) => m.q === CONFIG.op.markets[0]), pw = pm.h.weeks[pm.n - 1];
const opPrev = pw && major(pm.h.versions[pm.n - 1]) === major(pm.h.versions[pm.n]) ? opAt(pw) : null;
let exHtml = '';
if (opPrev?.bet) {
  const t = opPrev.probs.find((p) => p.type === 'tap'), tr = opPrev.probs.find((p) => p.type === 'track');
  const bm = markets.find((m) => m.key === opPrev.bet.market), bb = bm.h.brands.find((b) => b.id === opPrev.bet.id), bi = bm.h.weeks.indexOf(pw);
  const s0 = bb?.scores[bi], s1 = bb?.scores[bi + 1], up = s1 > s0;
  exHtml = `<h2>지난주(${esc(pw)}) 실제 작전 결과 예시</h2>
  <ol>
    <li>도청: "${esc(t.qText)}"에 나온 ${esc(aiName(t.model))}의 답 "${redact(t.masked)}" → 정답 <b>${esc(t.name)}</b></li>
    ${tr ? `<li>출처 추적: "${esc(tr.qText)}"에 답한 AI ${tr.answers}곳 중 ${tr.top.ais.length}곳이 같은 페이지(${esc(tr.top.domain)})를 인용</li>` : ''}
    ${s0 != null && s1 != null ? `<li>베팅: ${esc(opPrev.bet.name)}의 AI 추천 점수 ${s0} → ${s1} (${esc(bm.h.weeks[bi + 1])} 측정). <b>${up ? '상승' : s1 < s0 ? '하락' : '그대로'}</b>이라 ${up ? '"오른다"에 건 사람이 이겼다' : s1 < s0 ? '"내린다"에 건 사람이 이겼다' : '둘 다 빗나갔다'}</li>` : ''}
  </ol>`;
}
const endImg = fs.readdirSync(`${DIST}/assets`).find((f) => /^ending-conquer-.*\.webp$/.test(f));
const intro = `<main class="seo">
  <h1><img class="ico" src="/favicon.png" alt=""> 에일리언 주식회사</h1>
  <p><b>${esc(CONFIG.tagline)}</b></p>
  <p>${esc(CONFIG.who)}</p>
  ${q1Html}
  ${exHtml}
  <h2><a href="/report/">이번 주 새 사실</a></h2>
  <ol>${factHtml.split('</li>')[0]}</li></ol>
  <h2>본편: 작전 상금으로 주식을 굴려 지구 땅을 사라</h2>
  ${endImg ? `<p><img src="/assets/${endImg}" alt="지구를 산 외계인 앞에 지구인들이 절하는 정복 엔딩 장면" width="320" loading="lazy"></p>` : ''}
  <p>지구 AI들의 실제 브랜드 추천 점수(GenRank)가 주가. 오를 브랜드를 사고, 번 돈으로 지구 땅을 1%씩 산다. 엔딩 10개.</p>
  ${markets.map((m) => `<h2><a href="${m.url}">${esc(m.label)} AI 추천 순위</a></h2><p>${esc(m.week)} 측정: ${esc(top3(m))} ${gr('c', m.key)}</p>
  <p>브랜드별 기록: ${m.brands.map((b) => `<a href="${b.url}">${b.ranks[m.n]}위 ${esc(b.name)} (점수 ${b.scores[m.n]})</a>`).join(', ')}</p>
  <p>AI에게 물어본 질문: ${m.qs.map((q) => `<a href="${q.url}">${esc(q.text)}</a>`).join(', ')}</p>`).join('\n  ')}
  <p class="dim">${NOTE}</p>
</main>
${foot(week)}`;
fs.writeFileSync(`${DIST}/index.html`, shell
  .replace(/<title>.*<\/title>/, head({ title: '에일리언 주식회사 — 커피 내기 3분 도청 게임 (GenRank AI 추천 데이터)', desc, url: '/' }))
  .replace('<div id="app"></div>', `<div id="app">${intro}</div>`));
urls.unshift('/');

fs.copyFileSync('docs/screenshot.png', `${DIST}/og.png`);
fs.writeFileSync(`${DIST}/robots.txt`, `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
fs.writeFileSync(`${DIST}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE}${u}</loc><lastmod>${week}</lastmod></url>`).join('\n')}
</urlset>
`);
console.log(`정적 페이지 ${urls.length}개 (측정 주 ${week}) + robots.txt + sitemap.xml`);
