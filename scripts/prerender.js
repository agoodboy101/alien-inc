// 검색 노출용 정적 페이지: npm run build 끝에 자동 실행 (vite build 다음)
// public/snapshot/ 의 GenRank 응답 원문으로 시장·브랜드·질문 페이지를 dist/ 에 HTML 로 굽는다. 새 API 호출 없음.
// 점수·순위는 응답 값 그대로 (게임과 같게 소수 1자리 반올림만), 방법론 메이저 버전이 다른 회차끼리는 비교하지 않는다 (규칙 8).
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../src/config.js';
import { normalizeHistory, normalizeResults, normalizeQuestionHistory, genrankUrl } from '../src/data.js';
import { rankGap, rankGapNote, labReport } from '../src/game.js';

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
      title: `${b.name} AI 추천 점수·순위 (${m.week}) | 에일리언 주식회사`,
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
const facts = labReport(markets.map((m) => ({
  label: m.label,
  h: { ...m.h, brands: m.h.brands.filter((b) => !(m.hide || []).includes(b.name)) },
  aq: m.qs.map((q) => ({ slug: q.slug, text: q.text, points: normalizeQuestionHistory(raw(`/questions/${q.slug}/history`, { weeks: 26 }) || {}) })),
  answers: m.qs.flatMap((q) => q.answers),
})));
const brandUrl = Object.fromEntries(markets.flatMap((m) => m.brands.map((b) => [b.id, b.url])));
for (const f of facts) if (brandUrl[f.id]) f.url = brandUrl[f.id];
fs.writeFileSync(`${DIST}/report.json`, JSON.stringify({ week: labWeek, facts }));
const factHtml = facts.map((f) => `<li>${esc(f.text)}<br><small class="dim">근거: ${esc(f.why)}${f.url ? ` · <a href="${f.url}">브랜드 기록</a>` : ''} ${gr('e', f.slug)}</small></li>`).join('');
page('/report/', {
  title: `외계인 연구소 보고서 (${labWeek}) — AI 추천 데이터에서 찾은 사실 | 에일리언 주식회사`,
  desc: facts.map((f) => f.text).join(' / ').slice(0, 150),
  week: labWeek,
  body: `<h1>외계인 연구소 보고서</h1>
  <p>GenRank API의 카테고리 점수 기록, 질문별 AI 추천 기록, AI 답변 속 인용 출처를 엮어야 보이는 사실입니다. 숫자는 저장해 둔 실제 API 응답으로 빌드할 때 계산합니다 (${esc(labWeek)} 측정까지).</p>
  <ol>${factHtml}</ol>
  <p class="dim">사실을 보여 줄 뿐 미래를 보장하지 않습니다. 표본이 작아(같은 방법론 버전 회차만) 데이터가 쌓이면 숫자가 바뀔 수 있습니다.</p>`,
});

// 첫 화면(index.html): 메타 태그 + 게임이 뜨기 전에 보이는 본문 (main.js 가 #app 을 덮어씀)
const week = markets.map((m) => m.week).sort().at(-1);
const desc = '지구 AI들의 실제 브랜드 추천 순위(GenRank)로 하는 픽셀 주식 게임. 외계인이 되어 AI 추천 점수로 주식을 사고팔아 지구 땅을 사들인다.';
const intro = `<main class="seo">
  <h1><img class="ico" src="/favicon.png" alt=""> 에일리언 주식회사</h1>
  <p>${desc}</p>
  <h2><a href="/report/">외계인 연구소 보고서</a>: AI 추천 데이터를 엮어서 찾은 사실</h2>
  <ol>${factHtml}</ol>
  <p>누가, 언제: 매주 GenRank 새 순위가 나오는 날, 출근길 5분 동안 "이번 주엔 어느 브랜드가 AI 추천을 더 받을까?" 찍어 보는 직장인</p>
  ${markets.map((m) => `<h2><a href="${m.url}">${esc(m.label)} AI 추천 순위</a></h2><p>${esc(m.week)} 측정: ${esc(top3(m))} ${gr('c', m.key)}</p>
  <p>브랜드별 기록: ${m.brands.map((b) => `<a href="${b.url}">${b.ranks[m.n]}위 ${esc(b.name)} (점수 ${b.scores[m.n]})</a>`).join(', ')}</p>
  <p>AI에게 물어본 질문: ${m.qs.map((q) => `<a href="${q.url}">${esc(q.text)}</a>`).join(', ')}</p>`).join('\n  ')}
  <p class="dim">${NOTE}</p>
</main>
${foot(week)}`;
fs.writeFileSync(`${DIST}/index.html`, shell
  .replace(/<title>.*<\/title>/, head({ title: '에일리언 주식회사 — AI 추천 순위로 하는 주식 게임', desc, url: '/' }))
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
