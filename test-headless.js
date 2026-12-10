// Headless-тест: загружает игровые скрипты (без Phaser) и гоняет
// симуляцию на ИИ-пилоте. Запуск:  node test-headless.js
const fs = require('fs');
const path = require('path');

const FILES = ['utils', 'sound', 'track', 'fx', 'cars', 'weapons', 'bots', 'hud', 'game'];
let src = FILES.map(f => `// ===== ${f}.js =====\n` +
  fs.readFileSync(path.join('js', f + '.js'), 'utf8')).join('\n');

// --- DOM/WebAudio заглушки ---
function el() {
  return { textContent: '', innerHTML: '', style: {}, classList: { toggle() {}, add() {}, remove() {} },
           addEventListener() {}, appendChild() {} };
}
const domCache = {};
global.document = {
  getElementById(id) { return domCache[id] || (domCache[id] = el()); },
  createElement: () => el(),
  addEventListener() {},
};
global.window = global;
global.addEventListener = () => {};
global.requestAnimationFrame = () => {};
// Phaser не загружен — scene.js отключается сам; sound.js работает без AudioContext.

eval(src);

if (!window.__game) { console.log('NO __game'); process.exit(1); }
const G = window.__game;

const FPS = 60, DT = 1 / FPS;
const MAX = 240 * FPS;
let frames = 0, stuck = 0, lastPos = '';
let reverseT = 0;

G.startGame();
if (G.state !== 'countdown') { console.log('FAIL: нет обратного отсчёта'); process.exit(1); }

// Тестовый пилот: смотрит вперёд по осевой трассы (не «straight at WP»,
// иначе врезается в внешнюю стену на острых поворотах)
function autopilot(p) {
  const S = G.smooth, n = S.length;
  const near = G.nearest(p.x, p.y);
  // ближайшая точка осевой
  let bi = 0, bd = 1e18;
  for (let i = 0; i < n; i++) {
    const dx = S[i].x - p.x, dy = S[i].y - p.y, dd = dx * dx + dy * dy;
    if (dd < bd) { bd = dd; bi = i; }
  }
  const ti = (bi + 8) % n;                 // lookahead
  const tx = S[ti].x - p.x, ty = S[ti].y - p.y;
  const want = Math.atan2(ty, tx);
  let d = want - p.angle;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const K = G.keys;
  K['ArrowLeft'] = d < -0.06; K['ArrowRight'] = d > 0.06;
  K['Space'] = false; K['ShiftLeft'] = false;
  if (reverseT > 0) {   // выкручиваемся, если застряли у стены
    reverseT--;
    K['ArrowUp'] = false; K['ArrowDown'] = true;
    K['ArrowLeft'] = !K['ArrowLeft']; K['ArrowRight'] = !K['ArrowRight'];
    return;
  }
  K['ArrowUp'] = Math.abs(d) < 0.9 || p.vf < 50;
  K['ArrowDown'] = Math.abs(d) > 2.2 && p.vf > 130;
  if (p.vf < 25 && !p.dead) stuck++; else stuck = Math.max(0, stuck - 2);
  if (stuck > 40) { reverseT = 35; stuck = 0; }
}

let log = [];
while (frames < MAX) {
  if (G.state === 'race') autopilot(G.cars[0]);
  G.step(DT);
  frames++;

  const p = G.cars[0];
  const pos = Math.round(p.x / 50) + ',' + Math.round(p.y / 50);
  if (pos === lastPos) stuck += 0; else { stuck = 0; lastPos = pos; }

  if (stuck > FPS * 10 && !p.dead) {
    console.log('FAIL: игрок застрял. pos=', Math.round(p.x), Math.round(p.y), 'cp=', p.cp, 'dead=', p.dead);
    process.exit(1);
  }
  if (frames % (FPS * 20) === 0)
    log.push(`t=${G.time.toFixed(0)} ст=${G.state} игрок: к${p.laps} с${p.cp} hp=${Math.round(p.hp)} | ` +
      G.cars.slice(1).map(c => `${c.name} к${c.laps} с${c.cp}${c.finished ? '🏁' : ''}`).join(' '));

  if (G.state === 'over') break;
}

console.log(log.join('\n'));
const p = G.cars[0];
console.log('---');
console.log('состояние:', G.state, '| время:', G.time.toFixed(1),
  '| игрок: круг', p.laps, p.finished ? 'ФИНИШ ' + p.finishTime.toFixed(1) : 'cp=' + p.cp,
  '| фраги:', p.kills);
console.log('боты:', G.cars.slice(1).map(c =>
  `${c.name}: круг ${c.laps}/3${c.finished ? ' ФИНИШ ' + c.finishTime.toFixed(1) : ''}`).join(' | '));
if (G.state !== 'over') { console.log('FAIL: гонка не завершилась за', MAX / FPS, 'сек'); process.exit(1); }
console.log('OK');