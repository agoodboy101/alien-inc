// 로컬 개발용: vercel dev 없이도 /api/genrank 가 동작하게 한다.
// (배포는 Vercel이 api/genrank.js 를 그대로 서버 함수로 실행)
// 개발 중 새로고침할 때마다 GenRank 호출이 나가지 않도록, 성공한 응답은 디스크에 저장해 재사용한다.
import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import handler from './api/genrank.js';

const CACHE_DIR = path.resolve('node_modules/.cache/genrank'); // git에 안 올라감
const CACHE_TTL = 24 * 60 * 60 * 1000; // 개발 중엔 하루 동안 재사용

function localApi(env) {
  return {
    name: 'local-genrank-api',
    configureServer(server) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      server.middlewares.use('/api/genrank', async (req, res) => {
        if (env.GENRANK_API_KEY) process.env.GENRANK_API_KEY = env.GENRANK_API_KEY;
        const url = new URL(req.url, 'http://localhost');
        req.query = Object.fromEntries(url.searchParams);
        const file = path.join(CACHE_DIR, crypto.createHash('md5').update(url.search).digest('hex') + '.json');

        // 저장된 응답이 있으면 GenRank에 안 묻고 바로 돌려준다
        if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < CACHE_TTL) {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('X-Cache', 'DISK');
          return res.end(fs.readFileSync(file));
        }

        // Vercel 서버 함수와 같은 모양으로 res 를 맞춰준다
        res.status = (code) => { res.statusCode = code; return res; };
        res.json = (obj) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); return res; };
        res.send = (body) => {
          if (res.statusCode === 200) fs.writeFileSync(file, body);
          res.end(body); return res;
        };
        try { await handler(req, res); }
        catch (e) { res.status(500).json({ error: '로컬 API 오류: ' + e.message }); }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ''); // .env 읽기 (GENRANK_API_KEY)
  return { plugins: [localApi(env)] };
});
