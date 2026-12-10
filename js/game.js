"use strict";
/* =====================================================================
   MICRO RACERS — ядро: состояние, шаг симуляции, чекпоинты/круги,
   зоны (трамплины/лужи), игровое управление, экспорт для тестов.
   Симуляция — чистые функции без Phaser/DOM-отрисовки: headless-тест
   дёргает MR.stepGame(dt) напрямую.
   ===================================================================== */
const MR = {};

MR.cars = []; MR.bullets = []; MR.mines = []; MR.particles = [];
MR.skids = []; MR.boxes = []; MR.feed = [];
MR.gameState = 'menu';          // menu | countdown | race | pause | over
MR.raceTime = 0; MR.countdownT = 0;
MR.shake = 0; MR.flash = 0;
MR.centerText = ''; MR.centerT = 0;
MR.lapTableT = 0;
const keys = MR.keys = {};

// карточки пилотов: характеристики машин ОДИНАКОВЫ, различается только
// характер ИИ (skill — рулёжка/агрессия, fireDist, гоночная линия lineOff)
const DEFS = [
  ['#e74c3c', 'Вы',   false, {}],
  ['#3498db', 'VOLT', true, { skill: 0.8, fireDist: 520, lineOff: 0 }],
  ['#2ecc71', 'REX',  true, { skill: 0.6, fireDist: 440, lineOff: 40 }],
  ['#f1c40f', 'NEON', true, { skill: 0.9, fireDist: 620, lineOff: -40 }],
];

/* ---------- уровни сложности ----------
  Машины у всех ОДИНАКОВЫЕ — сложность меняет только ИИ ботов:
  botSpeed — множитель их maxSpeed, botSkill — множитель skill (рулёжка/
  точность/агрессия), rubber — границы rubber-band. ПРОФИ = прежний баланс. */
const DIFFS = [
  { name: 'НОВИЧОК', botSpeed: 0.86, botSkill: 0.65, rubber: [0.94, 1.06] },
  { name: 'ПРОФИ',   botSpeed: 1.0,  botSkill: 1.0,  rubber: [0.96, 1.07] },
];
MR.difficulty = 1;
MR.setDifficulty = function (i) {
  if (i < 0 || i >= DIFFS.length || i === MR.difficulty) return;
  MR.difficulty = i;
  if (MR.gameState === 'menu' || MR.gameState === 'over')
    setCenter('MICRO RACERS\n<span class="sub">' + TRACKS.length +
      ' трассы · сложность: ' + DIFFS[i].name + ' · ENTER — СТАРТ</span>', 0);
};

function resetGame() {
  seedReset(12345);
  // переиспользуем объекты (Phaser-спрайты привязаны к индексам)
  if (MR.cars.length === DEFS.length) {
    MR.cars.forEach(c => c.reset());
  } else {
    // угол старта — вдоль направления трассы (WP[0] → WP[1])
    const sa = Math.atan2(WP[1].y - WP[0].y, WP[1].x - WP[0].x);
    MR.cars = DEFS.map((d, i) => new Car(GRID[i][0], GRID[i][1], sa, d[0], d[1], d[2], d[3]));
  }
  MR.bullets = []; MR.mines = []; MR.particles = []; MR.skids = []; MR.feed = [];
  if (MR.boxes.length === BOX_SPOTS.length) {
    MR.boxes.forEach(b => { b.active = true; b.t = 0; });
  } else {
    MR.boxes = BOX_SPOTS.map(s => ({ x: s.x, y: s.y, active: true, t: 0, rot: Math.random() * TAU }));
  }
  MR.raceTime = 0; MR.shake = 0; MR.flash = 0; MR.centerT = 0;
  hideLapTable();
}

function startGame() {
  Snd.init();
  resetGame();
  MR.gameState = 'countdown';
  MR.countdownT = 3.0;          // ровно 3-2-1 (не 3.4 — иначе первой цифрой шла бы «4»)
  setCenter('3', 0);            // цифра видна сразу, beep на ней — здесь
  Snd.count(false);
}

/* ---------- общая часть машины ---------- */
function carCommon(c, dt) {
  if (c.dead) {
    c.respawnT -= dt;
    if (c.respawnT <= 0) {
      c.dead = false; c.hp = 100; c.vx = 0; c.vy = 0; c.airT = 0;
      c.falling = false; c.bounces = 0;
      // респавн у ПОСЛЕДНЕГО пройденного чекпоинта ЭТОГО маршрута, лицом к
      // следующему — нельзя «отъехать» от финиша и засчитать круг задним ходом
      const R = routeCp(c), n = R.length;
      const t = R[(c.cp - 1 + n) % n];
      c.x = t.x; c.y = t.y;
      // дуговой прогресс тоже откатываем к последнему CP (иначе рейтинг врёт);
      // угол — ВДОЛЬ осевого этого маршрута (для ветки от WP[17] осевая ведёт
      // в коридор, а не напрямую к WP[0])
      const smI = ROUTE_CP_SMI[c.route][(c.cp - 1 + n) % n];
      const sm = ROUTE_SMOOTH[c.route];
      const pa = sm[smI], pb = sm[(smI + 1) % sm.length];
      c.angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
      c.arcIdx = smI; c.arc = ROUTE_CUM[c.route][smI];
      c.shieldT = 2.5; c.weapon = null;
      spawnSparks(c.x, c.y, '#88eeff', 12);
    }
    return;
  }
  // приземление: если остались «пружины» — ещё один маленький подскок
  const wasAir = c.airT > 0;
  c.airT = Math.max(0, c.airT - dt);
  if (wasAir && c.airT <= 0) {
    if (c.bounces > 0) {
      c.bounces--;
      c.airT = c.airDur = 0.24;
      spawnSparks(c.x, c.y + 12, '#d8d8d8', 6);
      Snd.noise(0.08, 0.06, 500, 1);
    } else {
      spawnSparks(c.x, c.y + 12, '#bbbbbb', 4);
    }
  }
  c.cool = Math.max(0, c.cool - dt);
  c.shieldT = Math.max(0, c.shieldT - dt);
  c.boostT = Math.max(0, c.boostT - dt);
  c.hitFlash = Math.max(0, c.hitFlash - dt);
  c.contactCD = Math.max(0, c.contactCD - dt);
}

/* ---------- чекпоинты и круги ----------
  _cp — индекс СЛЕДУЮЩЕЙ точки в списке чекпоинтов маршрута машины (c.route).
  Чекпоинтов всего 8 на круг (в ключевых виражах, чтобы нельзя было срезать
  трассу); на развилке — только WP[16] до неё (у трамплина) и WP[0] (финиш) после.
  Круг засчитывается только когда пройдены все точки по порядку, радиусы
  «привязаны» к ширине дороги — пропустить чекпоинт или финишную линию
  невозможно. На развилке (последний общий CP — WP[16] у трамплина, сама
  развилка — WP[17]) боты выбирают
  коридор случайно, игрок — въездом в него. */
function routeCp(c) { return ROUTES[c.route]; }

/* Смена маршрута с ПЕРЕСЧЁТОМ arc: круг коридора длиннее основного на ~212 px,
  поэтому при переключении осевой arc масштабируется так, чтобы дробь круга
  (и место в рейтинге) не дёрнулись на ~180 px в момент смены маршрута */
function setRoute(c, r) {
  if (c.route === r) return;
  c.arc *= ROUTE_LAP_LEN[r] / ROUTE_LAP_LEN[c.route];
  c.route = r;
}

function checkpoints(c, dt) {
  if (c.finished) return;
  const R = routeCp(c), n = R.length;
  const idx = c.cp % n;
  const t = R[idx];
  const r = t.w + 70;
  if (dist2(c.x, c.y, t.x, t.y) < r * r) {
    if (idx === 0) {
      // пересечение СТАРТ/ФИНИШ-линии: первый раз — просто старт круга,
      // дальше — засчёт круга (только по последовательности!)
      if (c.startCrossed) {
        c.laps++;
        c.arc = 0;   // внутрикруговой прогресс обнуляется от линии — рейтинг непрерывен
        if (c.laps >= TOTAL_LAPS) {
          c.finished = true; c.finishTime = MR.raceTime;
          if (!c.isBot) {
            confetti(c.x, c.y);
            setCenter('ФИНИШ! 🏁\n<span class="sub">управление выключено — ждём остальных…</span>', 3);
          }
        } else if (!c.isBot) {
          Snd.lap();
          setCenter('КРУГ ' + (c.laps + 1) + ' / ' + TOTAL_LAPS, 1.6);
          showLapTable(5);   // таблица на 5 секунд
        }
      } else c.startCrossed = true;
      c.cp = 1;
    } else {
      c.cp = idx + 1;
      // РАЗВИЛКА: прошли последний общий CP перед развилкой — бот случайно
      // решает, каким коридором поедет (на картах без ветки — не срабатывает)
      if (TRACK.hasBranch && idx === 7 && c.isBot) setRoute(c, Math.random() < 0.5 ? 1 : 0);
    }
  } else if (TRACK.hasBranch && idx === 0 && !c.isBot && c.startCrossed) {
    // ИГРОК на развилке (цель — уже WP[0]): съезд в коридор (возле B0) —
    // на ветку; едет по основной (возле WP[18]) — обратно на main.
    // Эти точки чекпоинтами НЕ являются — на развилке чекпоинтов нет.
    const t1 = BRANCH_WP[0], t0 = WP[18];
    if (dist2(c.x, c.y, t1.x, t1.y) < (t1.w + 70) * (t1.w + 70)) {
      // Ветку НЕ включаем «попутно»: машина, едущая по основной, может
      // проехать рядом с триггером. Включаем ветку только если машинка
      // направлена В коридор (от WP[16] к B0 — направление съезда), а не мимо.
      const dx = t1.x - WP[16].x, dy = t1.y - WP[16].y;
      const dl = Math.hypot(dx, dy) || 1;
      const dot = (Math.cos(c.angle) * dx + Math.sin(c.angle) * dy) / dl;
      if (dot > 0.2) setRoute(c, 1);
    } else if (c.route === 1 && dist2(c.x, c.y, t0.x, t0.y) < (t0.w + 70) * (t0.w + 70)) {
      setRoute(c, 0);
    }
  }
}

/* ---------- зоны: трамплины и лужи ---------- */
function zonesCheck(c, dt) {
  c.onWater = false;
  if (c.dead) return;
  for (const w of WATER) {
    if (dist2(c.x, c.y, w.x, w.y) < w.r * w.r) {
      if (!c.onWater) Snd.noise(0.18, 0.09, 500, 1);   // всплеск при въезде
      c.onWater = true;
      if (Math.random() < 0.5) MR.particles.push({
        x: c.x + (Math.random() - 0.5) * 22, y: c.y + (Math.random() - 0.5) * 22,
        vx: (Math.random() - 0.5) * 130, vy: (Math.random() - 0.5) * 130 - 50,
        life: 0.35, max: 0.35, color: '#96cdff', a0: 0.85, size: 3 });
    }
  }
  if (c.airT > 0) return;
  for (const r of RAMPS) {
    if (dist2(c.x, c.y, r.x, r.y) < 46 * 46) {
      const sp = Math.hypot(c.vx, c.vy);
      if (sp > 150 && Math.abs(angDiff(Math.atan2(c.vy, c.vx), r.ang)) < 0.9) {
        // время полёта — от скорости, но КОРОТКОЕ (÷2 от прошлой версии):
        // машинка летит по инерции примерно на пятую часть трассы, а не на четверть карты
        c.airT = c.airDur = (0.5 + sp / 850) * 0.5;
        c.bounces = 2;                 // при приземлении машинка «пружинит» ещё пару раз
        if (!c.isBot) { Snd.boost(); setCenter('ПОЛЁТ!', 0.7); }
        break;
      }
    }
  }
}

/* ---------- машина игрока ---------- */
function playerCar(p, dt) {
  // после финиша управление выключено: газ убран, машина катится по инерции
  if (p.finished) {
    const slip = driveCar(p, dt, 0, 0);
    carEffects(p, slip, dt);
    Snd.engine(Math.abs(p.vf) * 0.3, false);
    return;
  }
  let steer = 0, throttle = 0, fire = false, nitro = false;
  if (keys['ArrowUp'] || keys['KeyW']) throttle = 1;
  if (keys['ArrowDown'] || keys['KeyS']) throttle = -1;
  if (keys['ArrowLeft'] || keys['KeyA']) steer -= 1;
  if (keys['ArrowRight'] || keys['KeyD']) steer += 1;
  steer = clamp(steer, -1, 1);
  fire = !!keys['Space'];
  nitro = !!(keys['ShiftLeft'] || keys['ShiftRight']);
  if (nitro && !p.finished) {
    p.vx += Math.cos(p.angle) * 160 * dt;
    p.vy += Math.sin(p.angle) * 160 * dt;
    if (Math.random() < 0.6) MR.particles.push({
      x: p.x - Math.cos(p.angle) * 20, y: p.y - Math.sin(p.angle) * 20,
      vx: -Math.cos(p.angle) * 120 + (Math.random() - 0.5) * 40,
      vy: -Math.sin(p.angle) * 120 + (Math.random() - 0.5) * 40,
      life: 0.3, max: 0.3, color: Math.random() < 0.5 ? '#ff9944' : '#ffdd55', a0: 1, size: 4, glow: true });
  }
  const slip = driveCar(p, dt, steer, throttle);
  carEffects(p, slip, dt);
  Snd.skid(slip > 70 ? slip : 0);
  Snd.engine(Math.abs(p.vf), p.boostT > 0);
  if (fire) tryFire(p);
}

/* ---------- непрерывный дуговой прогресс (рейтинг без скачков) ----------
  Ищем ближайшую точку осевой в окне ±50 индексов вокруг ПРЕДЫДУЩИЙ позиции
  (не вокруг машины!) — индекс «переползает» за машиной, прогресс монотонен
  и физически continuous: место в рейтингу не может дёрнуться из-за
  дискретного чекпоинта. */
function updateArc(c) {
  if (c.finished) return;   // финишировавшая машина «замирает» — место не плывёт
  const sm = ROUTE_SMOOTH[c.route], n = sm.length;
  if (c.arcIdx < 0) {   // инициализация — полный поиск
    let bi = 0, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const d = dist2(c.x, c.y, sm[i].x, sm[i].y);
      if (d < bd) { bd = d; bi = i; }
    }
    c.arcIdx = bi;
    // Стартовая решётка стоит ЗА финишной линией: arc отсчитывается от линии
    // и может быть отрицательным (иначе был бы «фантомный круг» при старте)
    c.arc = ROUTE_CUM[c.route][bi] - (bi > n / 2 ? ROUTE_LAP_LEN[c.route] : 0);
    return;
  }
  let bi = c.arcIdx, bd = Infinity;
  for (let k = -50; k <= 50; k++) {
    const raw = c.arcIdx + k;
    const i = ((raw % n) + n) % n;
    const d = dist2(c.x, c.y, sm[i].x, sm[i].y);
    if (d < bd) { bd = d; bi = raw; }
  }
  // дуга от старой позиции до новой (короткий путь, |шаг| ≤ 50 индексов)
  const step = bi - c.arcIdx;
  const dir = step >= 0 ? 1 : -1;
  let dArc = 0;
  let i = ((c.arcIdx % n) + n) % n;
  for (let k = 0; k < Math.abs(step); k++) {
    const a = sm[i], b = sm[(i + dir + n) % n];
    dArc += Math.hypot(b.x - a.x, b.y - a.y);
    i = (i + dir + n) % n;
  }
  c.arc += dir * dArc;
  c.arcIdx = ((bi % n) + n) % n;
}

/* ---------- главный шаг симуляции ---------- */
MR.stepGame = function (dt) {
  if (MR.gameState === 'countdown') {
    const prev = Math.ceil(MR.countdownT);
    MR.countdownT -= dt;
    const cur = Math.ceil(MR.countdownT);
    if (cur !== prev && cur > 0) { Snd.count(false); setCenter(String(cur), 0); }
    if (MR.countdownT <= 0) { MR.gameState = 'race'; Snd.count(true); setCenter('ВПЕРЁД!', 0.8); }
  } else if (MR.gameState === 'race') {
    MR.raceTime += dt;
    Snd.music(dt);
    for (const c of MR.cars) {
      carCommon(c, dt);
      if (c.dead) continue;
      // вне асфальтовой ленты (но на столе) — serious штраф скорости/сцеплению,
      // чтобы срезать углы было НЕвыгодно (см. offRoad в driveCar)
      const tnOff = trackNearest(c.x, c.y);
      c.offRoad = tnOff.d > tnOff.w + 6;
      // ЭСТАКАДА (школьный стол): съезд с полотна в зоне настила = падение
      // с эстакады. Зона — прямоугольник вдоль оси эстакады (не круг: у
      // тоннеля падать негде — он на уровне земли). В прыжке не считаем.
      if (TRACK.bridge && !c.dead && c.airT <= 0 && c.offRoad) {
        const bd = TRACK.bridge;
        const bdx = c.x - bd.x, bdy = c.y - bd.y;
        const bca = Math.cos(bd.ang), bsa = Math.sin(bd.ang);
        const along = bdx * bca + bdy * bsa, lat = -bdx * bsa + bdy * bca;
        if (Math.abs(along) < bd.len / 2 + 20 && Math.abs(lat) < bd.w / 2 + 25)
          startFall(c, '⬇ свалился с эстакады');
      }
      zonesCheck(c, dt);
      if (c.isBot) botThink(c, dt);
      else playerCar(c, dt);
      updateArc(c);          // непрерывный прогресс — ПЕРЕД чекпоинтами
      checkpoints(c, dt);      // ВАЖНО: вызывается для ВСЕХ машин каждый кадр
    }
    collideCars();
    for (const c of MR.cars) if (!c.dead) trackCollide(c);
    bulletsUpdate(dt); minesUpdate(dt); boxesUpdate(dt); particlesUpdate(dt);
    for (const s of MR.skids) s.t -= dt;
    for (const f of MR.feed) f.t -= dt;
    while (MR.feed.length && MR.feed[MR.feed.length - 1].t <= 0) MR.feed.pop();
    if (MR.centerT > 0) { MR.centerT -= dt; if (MR.centerT <= 0) setCenter('', 0); }
    // конец гонки: все доехали; либо боты закончили без игрока; либо
    // после финиша игрока даёт им 75 секунд «доехать»
    const p = MR.cars[0];
    const allDone = MR.cars.every(c => c.finished);
    const botsDone = MR.cars.slice(1).every(c => c.finished);
    const graceOver = p.finished && MR.raceTime > p.finishTime + 75;
    if (allDone || botsDone || graceOver) {
      MR.gameState = 'over';
      const sorted = [...MR.cars].sort((a, b) => {
        if (a.finished && b.finished) return a.finishTime - b.finishTime;
        if (a.finished) return -1; if (b.finished) return 1;
        return b.progress - a.progress;
      });
      const place = sorted.indexOf(p) + 1;
      const medals = ['🥇 1 МЕСТО!', '🥈 2 МЕСТО', '🥉 3 МЕСТО', '4 МЕСТО'];
      const time = sorted[0].finishTime ? sorted[0].finishTime.toFixed(1) + 'с' : '';
      setCenter(medals[place - 1] + '\n<span class="sub">время: ' + time +
        ' · фрагов: ' + p.kills + '\nENTER — ещё раз</span>', 999999);
      showLapTable(999999);    // итоговая таблица остаётся навсегда
      Snd.lap(); setTimeout(() => Snd.count(true), 150);
    }
  } else if (MR.gameState === 'menu') {
    setCenter('MICRO RACERS\n<span class="sub">' + TRACKS.length + ' трассы — выбери карту · ENTER — СТАРТ</span>', 0);
  } else if (MR.gameState === 'pause') {
    setCenter('ПАУЗА\n<span class="sub">ESC — продолжить</span>', 0);
  }
  MR.shake = Math.max(0, MR.shake - dt * 30);
  MR.flash = Math.max(0, MR.flash - dt * 3);
  if (MR.lapTableT > 0) {
    MR.lapTableT -= dt;
    if (MR.lapTableT <= 0) hideLapTable();
    else updateLapTable();
  }
  updateHUD();
};

/* ---------- ввод ---------- */
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Enter') startGame();
  if (e.code === 'KeyM') Snd.toggleMute();
  if (e.code === 'Escape' && (MR.gameState === 'race' || MR.gameState === 'pause'))
    MR.gameState = MR.gameState === 'race' ? 'pause' : 'race';
  // Q — переключить сложность (в меню и после финиша)
  if (e.code === 'KeyQ' && (MR.gameState === 'menu' || MR.gameState === 'over'))
    MR.setDifficulty(1 - MR.difficulty);
  // 1–4 — выбор карты (в меню и после финиша)
  if (e.code.startsWith('Digit')) {
    const d = +e.code.slice(5);
    if (d >= 1 && d <= TRACKS.length && (MR.gameState === 'menu' || MR.gameState === 'over'))
      MR.selectTrack(d - 1);
  }
});
window.addEventListener('keyup', e => keys[e.code] = false);
window.addEventListener('blur', () => { if (MR.gameState === 'race') MR.gameState = 'pause'; });

// старт в состояние меню
resetGame();
MR.gameState = 'menu';

/* ---------- выбор карты ----------
  applyTrack(i) перезатирает ВСЕ глобалы трассы; машины и боксы строим
  ЗАНОВО (GRID/BOX_SPOTS новой карты), сцену Phaser перезапускаем —
  текстуры трассы/пола/предметов перестраиваются под тему новой карты. */
MR.selectTrack = function (i) {
  if (i === TRACK_IDX || i < 0 || i >= TRACKS.length) return;
  applyTrack(i);
  MR.cars = [];
  MR.boxes = [];
  resetGame();
  MR.gameState = 'menu';
  setCenter('MICRO RACERS\n<span class="sub">' + TRACKS.length + ' трассы — выбери карту · ENTER — СТАРТ</span>', 0);
  if (MR.game) {
    const sc = MR.game.scene.getScene('race');
    if (sc) sc.scene.restart();
  }
};

/* ---------- отладка/тесты ---------- */
window.__game = {
  get state() { return MR.gameState; },
  get time() { return MR.raceTime; },
  get cars() { return MR.cars; },
  get boxes() { return MR.boxes; },
  keys, startGame, MR,
  get difficulty() { return MR.difficulty; },
  setDifficulty: (i) => MR.setDifficulty(i),
  get trackIdx() { return TRACK_IDX; },
  nearest: trackNearest,
  get WP() { return WP; },
  get smooth() { return SMOOTH; },
  get trackLen() { return TRACK_LEN; },
  get routes() { return ROUTES; },
  get routeSmooth() { return ROUTE_SMOOTH; },
  step: (dt) => MR.stepGame(dt),
};
// Глобальный доступ для index.html/консоли: const-переменные не попадают в window сами
window.MR = MR;
