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
  const target = Math.min(totalStock, Math.round(base * S.ratio / 100));
  const slots = Math.max(0, Math.min(stockLeft, target - wins));
  const remain = Math.max(1, base - done.length);
  const p = Math.min(1, slots / remain);
  return { joined, played: done.length, wins, totalStock, stockLeft, base, target, slots, remain, p };
}
// 이미 나간 개수는 지키면서 새 수량을 적용 (편집하는 사이에 당첨이 나와도 안전)
function mergePrizes(now, draft) {
  return draft.map(p => {
    const old = now.find(o => o.id === p.id), given = old ? old.total - old.left : 0;
    const total = Math.max(given, Math.min(999, Math.floor(Number(p.total)) || 0));
    return { id: String(p.id), name: String(p.name || '').trim(), emoji: String(p.emoji || ''), img: p.img || '', desc: String(p.desc || ''), total, left: total - given };
  }).filter(p => p.name);
}
return { CHANNEL, esc, pid, stats, mergePrizes };
})();
