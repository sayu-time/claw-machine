// ===================== 강동 청년회 럭키박스 · 단체 이벤트 (행사장 화면) =====================
// - 폰(event-play.html)은 닉네임으로 입장 → 자기 폰에서 뽑기 1회
// - 당첨/꽝은 여기서 결정: "남은 당첨 자리 ÷ 아직 안 뽑은 인원" 확률로 뽑아서 목표 비율에 맞춤
// - 모든 상태는 이 브라우저에 저장 (새로고침해도 유지)
// - 설정은 같은 브라우저의 관리 창(event-admin.html)에서 BroadcastChannel로 받음
(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const { esc, pid, mergePrizes } = LBCore;
const KEY = 'lb.event.v1';
const newRoom = () => 'E' + Array.from({ length: 7 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

const DEFAULT = () => ({
  room: newRoom(), open: true, expected: 400, autoExp: true, ratio: 40,
  prizes: [
    { id: pid(), name: '음료 쿠폰', emoji: '🥤', img: '', desc: '', total: 5, left: 5 },
    { id: pid(), name: '스티커 세트', emoji: '⭐', img: '', desc: '', total: 4, left: 4 },
    { id: pid(), name: '곰돌이 키링', emoji: '🧸', img: '', desc: '', total: 2, left: 2 },
    { id: pid(), name: '1등 선물', emoji: '🎁', img: '', desc: '', total: 1, left: 1 },
  ],
  players: {},     // id → { nick, at, result: { win, pid, name, emoji, at } }
});
let S;
try { S = JSON.parse(localStorage.getItem(KEY)); } catch {}
if (!S || !S.room) S = DEFAULT();
// 사진은 크기가 커서 따로 저장 (한 명 뽑을 때마다 사진까지 다시 쓰지 않게)
try { const im = JSON.parse(localStorage.getItem(KEY + '.img')) || {}; S.prizes.forEach(p => { p.img = p.img || im[p.id] || ''; }); } catch {}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify({ ...S, prizes: S.prizes.map(p => ({ ...p, img: '' })) })); }
  catch { warn('⚠ 저장 공간이 부족해요'); }
}
function persistImages() {
  try { localStorage.setItem(KEY + '.img', JSON.stringify(Object.fromEntries(S.prizes.filter(p => p.img).map(p => [p.id, p.img])))); return true; }
  catch { warn('⚠ 저장 공간이 부족해요 (사진 크기를 줄여주세요)'); return false; }
}
// 폰으로 보낼 작은 사진 (약 30KB). 화면 표시용은 주소만 돌려쓰는 blob URL
const thumbs = {}, urls = {};
function makeThumbs() {
  for (const p of S.prizes) {
    if (!p.img || (thumbs[p.id] && thumbs[p.id].src === p.img)) continue;
    const src = p.img, im = new Image();
    im.onload = () => {
      const k = Math.min(1, 480 / Math.max(im.width, im.height));
      const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
      thumbs[p.id] = { src, data: c.toDataURL('image/jpeg', 0.78) };
      c.toBlob(b => { if (b) { urls[p.id] = URL.createObjectURL(b); render(); } }, 'image/jpeg', 0.85);
    };
    im.src = src;
  }
}
const phoneImg = (p) => { const t = p.img && thumbs[p.id]; return t && t.src === p.img ? t.data : ''; };
const showImg = (p) => p.img ? (urls[p.id] || p.img) : '';
if (S.prizes.some(p => p.img)) persistImages();
persist();

// ------------------------------------------------------------------
// 계산
// ------------------------------------------------------------------
const players = () => Object.entries(S.players).map(([id, p]) => ({ id, ...p }));
const stats = () => LBCore.stats(S);

// 다음 사람의 결과 결정
function decide() {
  const st = stats();
  if (st.slots > 0 && Math.random() < st.p) {
    // 남은 수량에 비례해서 선물 고르기
    const pool = S.prizes.filter(p => p.left > 0);
    let r = Math.random() * pool.reduce((n, p) => n + p.left, 0);
    for (const p of pool) { r -= p.left; if (r < 0) return p; }
    return pool[pool.length - 1];
  }
  return null;
}

// ------------------------------------------------------------------
// 네트워크
// ------------------------------------------------------------------
let net;
function resultMsg(id) {
  const pl = S.players[id], r = pl.result;
  const pr = r.win ? (S.prizes.find(p => p.id === r.pid) || { name: r.name, emoji: r.emoji, img: '', desc: '' }) : null;
  return {
    win: r.win, nick: pl.nick, at: r.at,
    prize: pr ? { name: pr.name, emoji: pr.emoji, img: phoneImg(pr), desc: pr.desc || '' } : null,
  };
}
function cleanNick(n) { return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 12); }
function uniqueNick(nick, selfId) {
  const taken = new Set(players().filter(p => p.id !== selfId).map(p => p.nick));
  if (!taken.has(nick)) return nick;
  for (let i = 2; ; i++) if (!taken.has(`${nick}${i}`)) return `${nick}${i}`;
}

function register(id, nick) {
  nick = uniqueNick(cleanNick(nick) || '참가자', id);
  S.players[id] = { nick, at: Date.now(), result: null };
  persist(); render();
  if (!S.players[id].result) toast(`👋 ${nick} 님 입장`);
  return S.players[id];
}

function onMessage(m, reply) {
  if (!m || typeof m.id !== 'string' || !/^[\w-]{1,40}$/.test(m.id)) return;
  const id = m.id;
  const send = (o) => reply(id, o);
  if (m.type === 'hi') { send({ type: 'here', open: S.open }); return; }
  if (m.type === 'hello') {
    let pl = S.players[id];
    if (pl) {
      if (pl.result) send({ type: 'welcome', nick: pl.nick, status: 'done', result: resultMsg(id) });
      else send({ type: 'welcome', nick: pl.nick, status: S.open ? 'ready' : 'closed' });
      return;
    }
    if (!S.open) { send({ type: 'welcome', status: 'closed' }); return; }
    if (stats().stockLeft <= 0) { send({ type: 'welcome', status: 'full' }); return; }
    pl = register(id, m.nick);
    send({ type: 'welcome', nick: pl.nick, status: 'ready' });
    return;
  }
  if (m.type === 'draw') {
    let pl = S.players[id];
    if (!pl) { if (!S.open) return; pl = register(id, m.nick); }
    if (!pl.result) {
      const prize = decide();
      if (prize) prize.left = Math.max(0, prize.left - 1);
      pl.result = prize ? { win: true, pid: prize.id, name: prize.name, emoji: prize.emoji, at: Date.now() } : { win: false, at: Date.now() };
      persist();
      render(id);
      if (prize) announce(pl.nick, prize); else toast(`🍀 ${pl.nick} 님 꽝!`);
    }
    send({ type: 'result', ...resultMsg(id) });
  }
}

let linkN = 0, linkAll = 0;
function connect() {
  net = ClawNet.open(S.room, 'host', {
    onLinks: (n, all) => { linkN = n; linkAll = all; renderBadge(); pushState(); },
    onMessage,
  });
}
function renderBadge() {
  const badge = $('stateBadge'), off = linkAll > 0 && linkN === 0;
  badge.className = 'state ' + (S.open && !off ? 'open' : 'closed');
  badge.textContent = off ? '⚠ 인터넷 끊김 · 다시 연결 중' : S.open ? '참여 가능' : '참여 마감';
  badge.title = `중계 서버 ${linkN}/${linkAll} 연결`;
}

function setupQR() {
  const box = $('qrBox');
  const base = ClawNet.phoneBase();
  const link = `${base}event-play.html?room=${S.room}${S.theme === 'xmas' ? '&t=xmas' : ''}`;
  box.innerHTML = '';
  if (window.QRCode) new QRCode(box, { text: link, width: 420, height: 420, correctLevel: QRCode.CorrectLevel.M });
  else box.textContent = link;
  box.title = link;
}

// ------------------------------------------------------------------
// 화면
// ------------------------------------------------------------------
// 한꺼번에 몰려도 1초에 4번까지만 다시 그림
const fresh = new Set();
let renderT = null, lastRender = 0;
function render(newId) {
  if (newId) fresh.add(newId);
  if (renderT) return;
  renderT = setTimeout(() => { renderT = null; lastRender = performance.now(); paint(); fresh.clear(); }, Math.max(0, 250 - (performance.now() - lastRender)));
}
const MAX_WIN = 60, MAX_LOSE = 150;   // 화면에는 최근 사람만 (전체는 CSV로)
function paint() {
  pushState();
  const st = stats();
  $('sJoined').textContent = st.joined;
  $('sPlayed').textContent = st.played;
  $('sWin').textContent = st.wins;
  $('sLeft').textContent = st.stockLeft;
  if ($('giftSum')) $('giftSum').textContent = `남은 ${st.stockLeft} / 전체 ${st.totalStock}`;
  renderBadge();

  if ($('prizes')) $('prizes').innerHTML = S.prizes.map(p => `
    <div class="gift ${p.left <= 0 ? 'out' : ''}" data-id="${p.id}">
      <div class="ph">${p.img ? `<img src="${showImg(p)}">` : esc(p.emoji || '🎁')}</div>
      <div class="nm">${esc(p.name)}</div>
      <div class="left"><span>남은 수량</span><span><b>${p.left}</b> / ${p.total}</span></div>
      <div class="bar"><i style="width:${p.total ? (p.left / p.total * 100) : 0}%"></i></div>
    </div>`).join('');

  const done = players().filter(p => p.result).sort((a, b) => b.result.at - a.result.at);
  const wins = done.filter(p => p.result.win), loses = done.filter(p => !p.result.win);
  $('winCount').textContent = `${wins.length}명`;
  $('loseCount').textContent = `${loses.length}명`;
  $('winners').innerHTML = wins.length ? wins.slice(0, MAX_WIN).map(p => {
    const pr = S.prizes.find(x => x.id === p.result.pid);
    const th = pr && pr.img ? `<img src="${showImg(pr)}">` : esc(p.result.emoji || '🎁');
    return `<li class="${fresh.has(p.id) ? 'new' : ''}"><span class="th">${th}</span><span class="who">${esc(p.nick)}</span><span class="what">${esc(pr ? pr.name : p.result.name)}</span></li>`;
  }).join('') + more(wins.length - MAX_WIN) : '<div class="empty">아직 당첨자가 없어요</div>';
  $('losers').innerHTML = loses.length ? loses.slice(0, MAX_LOSE).map(p => `<span class="${fresh.has(p.id) ? 'new' : ''}">${esc(p.nick)}</span>`).join('') + more(loses.length - MAX_LOSE) : '<div class="empty">아직 없어요</div>';
}

const more = (n) => n > 0 ? `<div class="empty">… 외 ${n}명</div>` : '';

// 당첨 발표 (여러 명이 동시에 당첨되면 순서대로)
const annQueue = [];
let annBusy = false;
function announce(nick, prize) {
  annQueue.push({ nick, prize });
  const el = document.querySelector(`.gift[data-id="${prize.id}"]`);
  if (el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  if (!annBusy) nextAnn();
}
function nextAnn() {
  if (!annQueue.length) { annBusy = false; return; }
  annBusy = true;
  // 3명 이상 밀리면 한 화면에 묶어서 발표 (최대 12명)
  const many = annQueue.length >= 3;
  const list = annQueue.splice(0, many ? (annQueue.length > 12 ? 12 : 6) : 1);
  const pic = (p) => p.img ? `<img src="${showImg(p)}">` : esc(p.emoji || '🎁');
  const el = $('announce');
  el.classList.toggle('many', many);
  if (many) {
    $('annMany').className = list.length > 6 ? 'dense' : '';
    $('annMany').innerHTML = list.map(a => `<div class="one"><span class="p">${pic(a.prize)}</span><span class="t"><b>${esc(a.nick)}</b><i>${esc(a.prize.name)}</i></span></div>`).join('');
  } else {
    const a = list[0];
    $('annPh').innerHTML = pic(a.prize);
    $('annWho').textContent = `🎉 ${a.nick} 님`;
    $('annWhat').textContent = `${a.prize.name} 당첨!`;
  }
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  sound();
  let n = 0;
  const iv = setInterval(() => { for (let k = 0; k < (many ? 4 : 8); k++) confetti(); if (++n > 22) clearInterval(iv); }, 120);
  // 발표가 밀려 있으면 짧게 (평소 4.5초)
  setTimeout(() => { el.classList.remove('show'); setTimeout(nextAnn, 300); }, many ? 3800 : annQueue.length ? 2200 : 4500);
}
// ---------- 테마 ('' 기본 양양이 / 'xmas' 크리스마스) ----------
function applyTheme() {
  const x = S.theme === 'xmas';
  document.body.classList.toggle('xmas', x);
  $('subTitle').textContent = x ? '🎂 양양이의 생일파티' : '단체 이벤트';
  if (x && !$('snow').firstChild) $('snow').innerHTML = Array.from({ length: 36 }, () => { const w = (0.3 + Math.random() * 0.6).toFixed(2), t = (9 + Math.random() * 12).toFixed(1); return `<i style="left:${(Math.random() * 104 - 6).toFixed(1)}%;width:${w}vmin;height:${w}vmin;opacity:${(0.35 + Math.random() * 0.5).toFixed(2)};animation-duration:${t}s;animation-delay:-${(Math.random() * t).toFixed(1)}s"></i>`; }).join('');
}
const FX_XMAS = ['#d42c3a', '#2f8a4a', '#ffd447', '#ffffff', '#ff8a80', '#7cc48a', '#e9b75c'];
const FX = ['#97b884', '#f3bcc4', '#ffd447', '#ffffff', '#5f8f56', '#f6d9a8', '#ff9fb0'];
function confetti() {
  const p = document.createElement('div');
  p.className = 'confetti';
  const m = Math.min(innerWidth, innerHeight), w = m * (0.01 + Math.random() * 0.012);
  p.style.width = w + 'px'; p.style.height = w * 1.6 + 'px';
  const ar = document.getElementById('announce').getBoundingClientRect(); // QR 쪽은 피해서
  p.style.left = (ar.width ? ar.left + Math.random() * ar.width : Math.random() * innerWidth) + 'px';
  const fx = S.theme === 'xmas' ? FX_XMAS : FX;
  p.style.background = fx[Math.floor(Math.random() * fx.length)];
  document.body.appendChild(p);
  const rot = (Math.random() - 0.5) * 1440;
  p.animate([{ transform: 'translateY(-5vh) rotate(0)' }, { transform: `translate(${(Math.random() - 0.5) * m * 0.3}px, 108vh) rotate(${rot}deg)` }],
    { duration: 2600 + Math.random() * 1600, easing: 'cubic-bezier(.3,.1,.6,1)', fill: 'forwards' }).onfinish = () => p.remove();
}
let actx;
addEventListener('pointerdown', () => { try { actx = actx || new AudioContext(); actx.resume(); } catch {} });
function sound() {
  if (!actx || actx.state !== 'running') return;
  let t = actx.currentTime;
  for (const [f, d] of [[523, .12], [659, .12], [784, .12], [1047, .2], [784, .1], [1047, .5]]) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0008, t + d);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + d + .02); t += d * .9;
  }
}
let toastT;
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600); }

// ------------------------------------------------------------------
// 관리 창과 연결 (같은 PC·같은 브라우저 안에서만 오감, 인터넷을 거치지 않음)
// ------------------------------------------------------------------
let ctl = null;
function warn(t) { toast(t); if (ctl) ctl.postMessage({ t: 'note', msg: t }); }
function pushState() {
  if (ctl) ctl.postMessage({ t: 'state', S: { ...S, prizes: S.prizes.map(p => ({ ...p, img: '' })) }, link: [linkN, linkAll] });
}
function pushImages() { if (ctl) ctl.postMessage({ t: 'img', img: Object.fromEntries(S.prizes.filter(p => p.img).map(p => [p.id, p.img])) }); }
const COMMANDS = {
  hello() { pushImages(); pushState(); },
  ping() {},
  open(m) { S.open = !!m.on; persist(); render(); return S.open ? '참여를 다시 받아요' : '참여를 잠시 멈췄어요'; },
  give(m) {
    const r = S.players[m.id] && S.players[m.id].result;
    if (!r || !r.win) return;
    if (m.on) r.given = Date.now(); else delete r.given;
    persist(); pushState();
  },
  save(m) {
    const c = m.cfg;
    S.expected = Math.max(1, Math.min(9999, Math.floor(Number(c.expected)) || 1));
    S.autoExp = !!c.autoExp;
    S.ratio = Math.max(0, Math.min(100, Number(c.ratio) || 0));
    S.theme = c.theme === 'xmas' ? 'xmas' : '';
    S.prizes = mergePrizes(S.prizes, c.prizes);
    applyTheme(); setupQR();
    persist(); const ok = persistImages();
    makeThumbs(); render(); pushImages(); pushState();
    return ok ? '저장했어요 · 행사장 화면에 반영됐어요' : '저장했지만 사진은 용량이 커서 새로고침하면 사라져요';
  },
  reset() {
    S.players = {};
    S.room = newRoom();
    S.prizes.forEach(p => { p.left = p.total; });
    persist();
    setTimeout(() => location.reload(), 150);
    return '새 행사를 시작했어요 · QR이 바뀌었어요';
  },
};
function openControl() {
  if (!window.BroadcastChannel) return;
  ctl = new BroadcastChannel(LBCore.CHANNEL);
  ctl.onmessage = ({ data: m }) => {
    if (!m || !m.rid || !Object.hasOwn(COMMANDS, m.t)) return;
    let msg, ok = true;
    try { msg = COMMANDS[m.t](m); } catch (e) { ok = false; msg = '처리하지 못했어요: ' + e.message; }
    ctl.postMessage({ t: 'ack', rid: m.rid, ok, msg });
  };
  COMMANDS.hello();
}

// 마우스를 움직일 때만 잠깐 보이는 버튼 (평소에는 손님에게 안 보임)
let idleT;
function wake() { document.body.classList.add('awake'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.remove('awake'), 3000); }
addEventListener('mousemove', wake); addEventListener('pointerdown', wake);
$('openAdmin').onclick = () => window.open('event-admin.html', 'lbEventAdmin');
$('fullBtn').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); };
document.addEventListener('fullscreenchange', () => { $('fullBtn').textContent = document.fullscreenElement ? '⛶ 전체 화면 끝내기' : '⛶ 전체 화면'; });

// ------------------------------------------------------------------
applyTheme();
paint();
makeThumbs();
setupQR();

// 같은 PC에서 메인 화면을 두 개 열면 결과가 따로 놀기 때문에 하나만 동작시킴
if (navigator.locks) {
  let waited = false;
  const t = setTimeout(() => { waited = true; $('dupTab').style.display = 'flex'; }, 1500);
  navigator.locks.request('lb.event.host', () => {
    clearTimeout(t);
    if (waited) { location.reload(); return; }
    openControl(); connect();
    return new Promise(() => {});
  });
} else { openControl(); connect(); }

// 행사 중에 PC 화면이 꺼지지 않게
async function keepAwake() { try { if (navigator.wakeLock && document.visibilityState === 'visible') await navigator.wakeLock.request('screen'); } catch {} }
keepAwake();
document.addEventListener('visibilitychange', keepAwake);

window.__event = { S, stats, decide, onMessage };
})();
