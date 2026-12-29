// 행사장 화면(event-host.js)과 관리 창(event-admin.js)이 함께 쓰는 계산
window.LBCore = (() => {
'use strict';
const CHANNEL = 'lb.event.ctl';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pid = () => 'p' + Math.random().toString(36).slice(2, 9);
function stats(S) {
  const ps = Object.values(S.players);
  const joined = ps.length;
  const done = ps.filter(p => p.result);
  const wins = done.filter(p => p.result.win).length;
  const totalStock = S.prizes.reduce((n, p) => n + p.total, 0);
  const stockLeft = S.prizes.reduce((n, p) => n + p.left, 0);
  const base = S.autoExp ? Math.max(S.expected, joined) : Math.max(S.expected, done.length + 1);
  // 당첨률은 자동: 남은 선물을 아직 안 뽑은 사람에게 고르게 나눔
  const slots = stockLeft;
  const rate = Math.min(100, totalStock / base * 100);
  const remain = Math.max(1, base - done.length);
  const p = Math.min(1, slots / remain);
  return { joined, played: done.length, wins, totalStock, stockLeft, base, rate, slots, remain, p };
}
// 이미 나간 개수는 지키면서 새 수량을 적용 (편집하는 사이에 당첨이 나와도 안전)
function mergePrizes(now, draft) {
  return draft.map(p => {
    const old = now.find(o => o.id === p.id), given = old ? old.total - old.left : 0;
    const total = Math.max(given, Math.min(999, Math.floor(Number(p.total)) || 0));
    return { id: String(p.id), name: String(p.name || '').trim(), emoji: String(p.emoji || ''), img: p.img || '', desc: String(p.desc || ''), total, left: total - given };
  }).filter(p => p.name);
}
const KEY = 'lb.event.v1';
const newRoom = () => 'E' + Array.from({ length: 7 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');


const DEFAULT = () => ({
  room: newRoom(), open: true, expected: 400, autoExp: true,
  prizes: [
    { id: pid(), name: '음료 쿠폰', emoji: '🥤', img: '', desc: '', total: 5, left: 5 },
    { id: pid(), name: '스티커 세트', emoji: '⭐', img: '', desc: '', total: 4, left: 4 },
    { id: pid(), name: '곰돌이 키링', emoji: '🧸', img: '', desc: '', total: 2, left: 2 },
    { id: pid(), name: '1등 선물', emoji: '🎁', img: '', desc: '', total: 1, left: 1 },
  ],
  game: 0,         // 새 게임을 시작할 때마다 바뀜 (폰이 이전 결과인지 구별)
  players: {},     // id → { nick, at, result: { win, pid, name, emoji, at } }
});
function load() {
  let S; try { S = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!S || !S.room) { S = DEFAULT(); saveState(S); }
  // 사진은 크기가 커서 따로 저장 (한 명 뽑을 때마다 사진까지 다시 쓰지 않게)
  try { const im = JSON.parse(localStorage.getItem(KEY + '.img')) || {}; S.prizes.forEach(p => { p.img = p.img || im[p.id] || ''; }); } catch {}
  return S;
}
function saveState(S) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...S, prizes: S.prizes.map(p => ({ ...p, img: '' })) })); return true; } catch { return false; }
}
function saveImages(S) {
  try { localStorage.setItem(KEY + '.img', JSON.stringify(Object.fromEntries(S.prizes.filter(p => p.img).map(p => [p.id, p.img])))); return true; } catch { return false; }
}
// 관리 명령을 상태에 적용. 행사장 화면이 켜져 있으면 그쪽이, 꺼져 있으면 관리 창이 직접 부름
function apply(S, m) {
  if (m.t === 'open') { S.open = !!m.on; return S.open ? '참여를 다시 받아요' : '참여를 잠시 멈췄어요'; }
  if (m.t === 'give') {
    const r = S.players[m.id] && S.players[m.id].result;
    if (r && r.win) { if (m.on) r.given = Date.now(); else delete r.given; }
    return;
  }
  if (m.t === 'save') {
    const c = m.cfg;
    S.expected = Math.max(1, Math.min(9999, Math.floor(Number(c.expected)) || 1));
    S.autoExp = !!c.autoExp;
    S.theme = c.theme === 'xmas' ? 'xmas' : '';
    S.prizes = mergePrizes(S.prizes, c.prizes);
    return '저장했어요';
  }
  if (m.t === 'reset') {
    S.players = {}; S.game = Date.now(); S.open = true;
    S.prizes.forEach(p => { p.left = p.total; });
    return '새 게임을 시작했어요';
  }
  throw new Error('알 수 없는 명령');
}
const pct = (n) => (n > 0 && n < 10 ? n.toFixed(1).replace(/\.0$/, '') : Math.round(n)) + '%';
return { pct, load, saveState, saveImages, apply, CHANNEL, esc, pid, stats, mergePrizes };
})();
