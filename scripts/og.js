// 공유 그림(og:image) 만들기: 정적 페이지마다 1200×630 화면을 찍어 public/og/ 에 저장 (로컬 크롬 필요, Vercel 에선 안 돌림)
// 순서: npm run build → npx vite preview (localhost:4173) → npm run og → npm run build (prerender 가 그림을 og:image 로 연결)
// 스냅샷(npm run snapshot)을 새로 받으면 같이 다시 돌린다. 크롬 위치가 다르면 CHROME 환경변수로 지정
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BASE = process.argv[2] || 'http://localhost:4173', OUT = 'public/og', PORT = 9340;
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ogName = (url) => url.replace(/^\/|\/$/g, '').replace(/\//g, '-') + '.jpg'; // /brand/x/y/ → brand-x-y.jpg (prerender.js 와 같은 규칙)

const urls = [...fs.readFileSync('dist/sitemap.xml', 'utf8').matchAll(/<loc>https?:\/\/[^/]+(\/[^<]*)<\/loc>/g)].map((m) => m[1]).filter((u) => u !== '/');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'og-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank']);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let tabs = [];
for (let i = 0; i < 40 && !tabs.find((t) => t.type === 'page'); i++) { await wait(300); tabs = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => []); }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = {};
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (pend[m.id]) { pend[m.id](m); delete pend[m.id]; } };
const send = (method, params = {}) => new Promise((r) => { pend[++id] = r; ws.send(JSON.stringify({ id, method, params })); });

await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
fs.mkdirSync(OUT, { recursive: true });
for (const u of urls) {
  await send('Page.navigate', { url: BASE + u });
  await wait(900); // 글꼴(CDN) 로딩
  const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
  if (!s.result?.data) throw new Error('찍기 실패: ' + u);
  fs.writeFileSync(path.join(OUT, ogName(u)), Buffer.from(s.result.data, 'base64'));
}
console.log(`공유 그림 ${urls.length}개 → ${OUT}/`);
ws.close(); chrome.kill();
await new Promise((r) => chrome.once('exit', r)); // 크롬이 파일을 놓은 뒤에 임시 폴더 삭제
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
