// Vercel 서버 함수: API 키는 여기서만 쓴다. (브라우저에 절대 노출 X)
// 게임 → /api/genrank?path=/categories/xxx/history&language=ko → GenRank API
// GenRank 제한: 공모전 참가 키는 분당 30·하루 1,000·월 10,000 (2027-01-19까지. 일요일과 1/20 이후는 기본 분당 10·하루 100·월 1,000, docs/contest-rules.md 6장)
// → 같은 요청은 6시간 동안 다시 보내지 않는다 (메모리 캐시 + CDN 캐시)

const BASE = 'https://www.genrank.com/api/v2';
const TTL = 6 * 60 * 60 * 1000;
const memo = new Map(); // url -> { time, status, body }

// 게임에서 쓰는 경로만 허용
const ALLOWED = [
  /^\/categories$/,
  /^\/categories\/[^/?#]+\/(history|questions)$/, // 주가·차트(history), 질문 목록(questions)
  /^\/questions\/[^/?#]+\/(history|results)$/, // 질문별 주간 AI별 언급·순위(history), 그 주 AI 답변·인용 기사(results)
];

// 남은 호출 수 확인용 헤더를 게임까지 전달
const PASS = ['x-ratelimit-remaining', 'x-quota-remaining', 'x-quota-month-remaining', 'retry-after'];

export default async function handler(req, res) {
  const { path, ...params } = req.query;

  if (!path || !ALLOWED.some((re) => re.test(path))) {
    return res.status(400).json({ error: '허용되지 않은 경로' });
  }
  if (!process.env.GENRANK_API_KEY) {
    return res.status(500).json({ error: 'GENRANK_API_KEY 가 설정되지 않음 (.env 또는 Vercel 환경변수 확인)' });
  }

  const url = `${BASE}${path}?${new URLSearchParams(params)}`;
  const hit = memo.get(url);
  if (hit && Date.now() - hit.time < TTL) {
    res.setHeader('X-Cache', 'HIT');
    return res.status(hit.status).setHeader('Content-Type', 'application/json').send(hit.body);
  }

  const r = await fetch(url, { headers: { Authorization: `Bearer ${process.env.GENRANK_API_KEY}` } });
  const body = await r.text();
  for (const h of PASS) if (r.headers.get(h)) res.setHeader(h, r.headers.get(h));

  if (r.ok) {
    memo.set(url, { time: Date.now(), status: r.status, body });
    // 데이터는 주 1회 갱신 → CDN에도 6시간 캐시
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
  }
  res.status(r.status).setHeader('Content-Type', 'application/json').send(body);
}
