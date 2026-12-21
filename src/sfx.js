// 효과음: 소리 파일 없이 브라우저가 직접 합성 (Web Audio, 8비트 느낌, 저작권 걱정 없음)
let ctx = null;
export let muted = localStorage.getItem('mute') === '1';
export function toggleMute() { muted = !muted; localStorage.setItem('mute', muted ? '1' : '0'); return muted; }

// 음 하나: freq 는 Hz (배열 [시작, 끝]이면 미끄러짐), dur 길이(초), at 몇 초 뒤
function tone(freq, dur, at = 0, type = 'square', vol = 0.08) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  const [f0, f1] = [].concat(freq);
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + dur);
}
// 음 여러 개를 차례로 (0 은 쉼표)
const seq = (notes, step, type, vol) => notes.forEach((f, i) => f && tone(f, step * 1.1, i * step, type, vol));

const SOUNDS = {
  click: () => tone(660, 0.04, 0, 'square', 0.04),
  buy: () => { tone(988, 0.08); tone(1319, 0.25, 0.08); }, // 동전 짤랑
  sell: () => seq([1319, 988, 784], 0.06),
  scan: () => tone([300, 1800], 0.3, 0, 'sawtooth', 0.05), // 도청
  land: () => seq([523, 659, 784, 1047], 0.08),
  error: () => tone([180, 120], 0.25, 0, 'square', 0.07),
  alarm: () => [0, 0.18, 0.36].forEach((at) => tone([880, 660], 0.15, at, 'square', 0.06)), // 긴급 보고
  tick: () => tone(220, 0.05, 0, 'triangle', 0.08),
  up: () => seq([523, 784, 1047], 0.07),
  down: () => seq([392, 311, 233], 0.09, 'triangle', 0.1),
  settle: () => { seq([784, 988, 1175, 1568], 0.05); tone(2093, 0.3, 0.2, 'square', 0.05); }, // 정산 (금전등록기)
  mission: () => seq([659, 784, 1047, 1319], 0.09), // 임무 성공
  fail: () => { [0, 0.25, 0.5].forEach((at, i) => tone([392 - i * 40, 370 - i * 40], 0.22, at, 'triangle', 0.1)); tone([260, 160], 0.6, 0.75, 'triangle', 0.1); }, // 임무 실패 (뿌-뿌-뿌-뿌우)
  bankrupt: () => { tone([700, 50], 1.4, 0, 'sawtooth', 0.06); seq([196, 0, 185, 0, 175], 0.2, 'triangle', 0.1); }, // 파산
  fanfare: () => seq([523, 523, 523, 659, 0, 784, 0, 1047, 1047], 0.12, 'square', 0.07),
};

function wake() {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume(); // 브라우저는 첫 클릭 전엔 소리를 막아 둔다
}

export function sfx(name) {
  if (muted) return;
  try { wake(); SOUNDS[name](); } catch { /* 소리를 못 내는 환경이면 조용히 넘어감 */ }
}

// ── 배경음악: 4마디(Am-F-G-E) 반복, 8분음표마다 0.5초 앞서 예약 ──
const N = (m) => 440 * 2 ** ((m - 69) / 12); // 음 번호(69 = 라) → Hz
const BASS = [45, 41, 43, 40]; // 마디마다 베이스 뿌리음
const MELODY = [ // 0 = 쉼표, 한 줄 = 한 마디
  69, 0, 72, 0, 76, 0, 74, 72,
  0, 72, 69, 0, 65, 0, 69, 0,
  67, 0, 71, 0, 74, 0, 72, 71,
  68, 0, 71, 0, 76, 0, 0, 0,
];
const STEP = 60 / 132 / 2; // 빠르기 132
let bgmTimer = null, step = 0, nextAt = 0;
function schedule() {
  if (nextAt < ctx.currentTime) nextAt = ctx.currentTime; // 탭을 숨겼다 돌아오면 밀린 음을 몰아 치지 않게
  while (nextAt < ctx.currentTime + 0.5) {
    const i = step % 32, at = nextAt - ctx.currentTime;
    tone(N(BASS[i >> 3] + (i % 2 ? 12 : 0)), STEP * 0.9, at, 'triangle', 0.05);
    if (MELODY[i]) tone(N(MELODY[i]), STEP * 1.6, at, 'square', 0.02);
    step += 1; nextAt += STEP;
  }
}
export function bgm(on) {
  if (on && !muted && bgmTimer) return; // 이미 나오는 중
  clearInterval(bgmTimer); bgmTimer = null;
  if (!on || muted) return;
  try { wake(); step = 0; nextAt = ctx.currentTime + 0.1; bgmTimer = setInterval(schedule, 200); } catch { /* 위와 같음 */ }
}
