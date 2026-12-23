// 페이지별 메타 검사 (npm run build 마지막에 실행): dist 의 모든 index.html 에서
// title·description·og:image·og:url 이 비어 있지 않고 페이지끼리 서로 다른지, og:image 파일이 실제로 있는지 본다. 하나라도 틀리면 빌드 실패
import fs from 'node:fs';
import path from 'node:path';

const DIST = 'dist', SITE = 'https://alien-inc-game.vercel.app';
const pages = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (f.name === 'index.html') pages.push(p);
  }
})(DIST);

const pick = (html, re) => (re.exec(html)?.[1] ?? '').trim();
const meta = pages.map((file) => {
  const html = fs.readFileSync(file, 'utf8');
  return {
    file: file.replace(/\\/g, '/'),
    title: pick(html, /<title>([^<]*)<\/title>/),
    desc: pick(html, /<meta name="description" content="([^"]*)"/),
    image: pick(html, /<meta property="og:image" content="([^"]*)"/),
    url: pick(html, /<meta property="og:url" content="([^"]*)"/),
  };
});

const errors = [];
for (const key of ['title', 'desc', 'image', 'url']) {
  const seen = {};
  for (const m of meta) {
    if (!m[key]) { errors.push(`${m.file}: ${key} 없음`); continue; }
    (seen[m[key]] ||= []).push(m.file);
  }
  for (const [v, files] of Object.entries(seen)) if (files.length > 1) errors.push(`${key} 중복 (${files.length}개): "${v.slice(0, 60)}" ← ${files.join(', ')}`);
}
for (const m of meta) {
  if (m.image && !(m.image.startsWith(SITE) && fs.existsSync(path.join(DIST, m.image.slice(SITE.length))))) errors.push(`${m.file}: og:image 파일 없음 (${m.image})`);
}

if (errors.length) {
  console.error(`메타 검사 실패 ${errors.length}건:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`메타 검사 통과: 페이지 ${meta.length}개, title·description·og:image·og:url 모두 서로 다름`);
