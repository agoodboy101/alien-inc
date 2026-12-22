// 스냅샷 만들기: npm run snapshot
// 게임이 쓰는 GenRank 응답을 public/snapshot/ 에 "받은 그대로" 저장한다 (수정 금지 — 파일 내용은 API 응답 원문).
// API 가 에러·호출 한도 초과(429)일 때 게임이 이 파일로 자동 전환한다 (src/data.js).
// 순서: npm start 의 디스크 캐시(node_modules/.cache/genrank, 하루 이내)에 있으면 그걸 쓰고, 없으면 GenRank 에 직접 요청 (.env 의 키, 분당 제한 → 7초 간격, 기본 한도 분당 10회에도 안전)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG } from '../src/config.js';

const OUT = 'public/snapshot', CACHE = 'node_modules/.cache/genrank', BASE = 'https://www.genrank.com/api/v2';
const key = (fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '').match(/^GENRANK_API_KEY=(.+)$/m)?.[1]?.trim();
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;

// 게임(src/data.js call)과 똑같은 순서로 만든 쿼리 문자열이 열쇠
async function get(p, params = {}) {
  const qs = new URLSearchParams({ path: p, language: 'ko', ...params }).toString();
  const fresh = (f) => fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < 24 * 3600e3;
  const cached = [path.join(CACHE, md5('?' + qs) + '.json'), path.join(OUT, md5(qs) + '.json')].find(fresh); // npm start 캐시 또는 지난번 스냅샷 (하루 이내)
  let body;
  if (cached) body = fs.readFileSync(cached, 'utf8');
  else {
    if (!key) throw new Error('.env 에 GENRANK_API_KEY 가 없고 캐시도 없음: ' + qs);
    if (calls++) await sleep(7000);
    const { path: _, ...rest } = Object.fromEntries(new URLSearchParams(qs));
    const r = await fetch(`${BASE}${p}?${new URLSearchParams(rest)}`, { headers: { Authorization: `Bearer ${key}` } });
    body = await r.text();
    if (r.status === 404 && /WEEK_NOT_MEASURED/.test(body)) { console.log('측정 없음(건너뜀)', qs.slice(0, 100)); return null; } // 그 주에 측정 안 한 질문: 게임도 같은 404 를 받음
    if (!r.ok) throw new Error(`GenRank ${r.status}: ${qs} ${body.slice(0, 200)}`);
  }
  files[qs] = md5(qs);
  fs.writeFileSync(path.join(OUT, files[qs] + '.json'), body); // 원문 그대로
  console.log(cached ? '캐시' : 'API ', qs.slice(0, 100));
  return JSON.parse(body);
}

const files = {};
fs.mkdirSync(OUT, { recursive: true });
let latest = '';
for (const m of CONFIG.markets) {
  const hist = await get(`/categories/${m.key}/history`, { weeks: 26, top: 12 });
  const weeks = (hist.weeks || []).map((w) => w.week_start).sort();
  if (weeks.at(-1) > latest) latest = weeks.at(-1);
  const qs = ((await get(`/categories/${m.key}/questions`, { limit: 20 })).questions || []).filter((q) => q.status === 'active').slice(0, CONFIG.aiQuestions);
  for (const q of qs) {
    await get(`/questions/${q.slug}/history`, { weeks: 26 });
    for (const week of weeks) await get(`/questions/${q.slug}/results`, { week }); // 신문 해독은 회차마다
  }
}
for (const f of fs.readdirSync(OUT)) if (f !== 'index.json' && !Object.values(files).includes(f.replace('.json', ''))) fs.rmSync(path.join(OUT, f)); // 이번에 안 쓴 옛 파일 정리
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ created: new Date().toISOString(), latestWeek: latest, files }, null, 1));
console.log(`\n완료: 응답 ${Object.keys(files).length}개 (GenRank 새 호출 ${calls}번), 최신 측정 주 ${latest} → ${OUT}/`);
