"use strict";
/* =====================================================================
   MICRO RACERS — ИИ ботов.
   Цель — следующий чекпоинт WP[cp] со смещением на индивидуальную
   гоночную линию (перпендикулярно направлению трассы). Боты обязаны
   проходить все чекпоинты по порядку — «кататься вокруг финиша»
   больше невозможно, т.к. cp инкрементится только при реальном
   проезде точки, а respawn возвращает к последнему пройденному CP.
   ===================================================================== */

// линия видимости: на столе стрелять нельзя только сквозь мебель
function losClear(x1, y1, x2, y2) {
  const steps = 6;
  for (let i = 1; i < steps; i++) {
    const x = lerp(x1, x2, i / steps), y = lerp(y1, y2, i / steps);
    for (const o of OBST) {
      if (dist2(x, y, o.x, o.y) < (o.r + 6) * (o.r + 6)) return false;
    }
  }
  return true;
}

function botThink(bot, dt) {
  // анти-застревание: замер по ФАКТИЧЕСКОМУ перемещению за окно в 1 сек
  // (отскок от стены даёт vf>20, поэтому скорость как признак не годится)
  const n = WP.length;
  // цель — точка с упреждением на осевой СВОЕГО маршрута (не вершина WP!):
  // на острых серпантинах прицел «straight into vertex» врезает в внешнюю стену
  const S = ROUTE_SMOOTH[bot.route], sn = S.length;
  // ВАЖНО: на самопересечениях (петля «школьного стола») полный поиск
  // ближайшей точки осевой ПРЫГАЕТ на другой рукав пересечения — бот
  // закручивается внутри петли. Ищем ближайшую точку в ОКНЕ вокруг
  // текущего arcIdx (как в updateArc) — ветка никогда не подменится.
  let bi = 0, bd = Infinity;
  if (bot.arcIdx >= 0) {
    for (let k = -60; k <= 60; k++) {
      const i = ((bot.arcIdx + k) % sn + sn) % sn;
      const dx = S[i].x - bot.x, dy = S[i].y - bot.y, dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; bi = i; }
    }
  } else {
    for (let i = 0; i < sn; i++) {
      const dx = S[i].x - bot.x, dy = S[i].y - bot.y, dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; bi = i; }
    }
  }
  const look = clamp(Math.round(Math.abs(bot.vf) / 40), 4, 9);
  const t = S[(bi + look) % sn];
  const t0 = S[bi % sn], t1 = S[(bi + 1) % sn];
  const ddx = t1.x - t0.x, ddy = t1.y - t0.y, dl = Math.hypot(ddx, ddy) || 1;
  const px = -ddy / dl, py = ddx / dl;
  // гоночная линия ужимается в узких местах, чтобы не вылетать на траву
  const off = clamp(bot.lineOff, -1, 1) * (t.w * 0.5);
  let tx = t.x + px * off, ty = t.y + py * off;
  // «ВЕРНИСЬ к пропущенному CP»: если бот уже ПРОШЁЛ следующий чекпоинт
  // (съехал с трассы / отбросило взрывом / толчок при столкновении) — цель
  // не упреждение на осевой, а сам пропущенный CP: бот разворачивается и
  // возвращается к нему, вместо «крюка» пол-круга. past — сколько бот уже
  // проехал ПОСЛЕ CP вдоль осевого: > радиуса зоны CP, но < половины круга.
  // (Чекпоинты при этом всё равно засчитываются ТОЛЬКО по порядку — cp
  // инкрементится лишь при реальном проезде точки; возврат лишь ускоряет.)
  if (bot.arcIdx >= 0) {
    const Rc = ROUTES[bot.route], nn = Rc.length;
    const lapLen = ROUTE_LAP_LEN[bot.route];
    const botArc = ROUTE_CUM[bot.route][((bot.arcIdx % sn) + sn) % sn];
    const cpArc = ROUTE_CUM[bot.route][ROUTE_CP_SMI[bot.route][bot.cp % nn]];
    const past = ((botArc - cpArc) % lapLen + lapLen) % lapLen;
    // STICKY-возврат: бот, пропустивший CP, целимся в него, ПОКА не Проедём
    // его (cp не сдвинулся). Порог 250 выше радиуса зоны CP (~135–190), поэтому
    // «не- sticky» логика дёргалась: бот доезжал до ~170px, возврат выключался,
    // бот уезжал обратно — oscillация, CP не засчитывался (застревание на toys).
    if (bot.retCP !== bot.cp) {                              // ещё не возвращаемся
      if (past > 250 && past < lapLen / 2) bot.retCP = bot.cp;   // старт возврата
    }
    if (bot.retCP === bot.cp) {
      if (past > lapLen / 2) bot.retCP = undefined;          // сдались (CP за пол-круга позади)
      else { const cp = Rc[bot.cp % nn]; tx = cp.x; ty = cp.y; }
    }
  }
  let wantAng = Math.atan2(ty - bot.y, tx - bot.x);
  // Страховка от падения со стола — ТОЛЬКО когда бот реально летит наружу:
  // проецируем положение через ~0.45с вперёд по целевому направлению; если
  // точка прицела уходит за поджатый край — доворачиваем к центру.
  // (Раньше срабатывало по «близости к краю» и искало рулёжку на всей
  // трассе у стен — боты ехали заметно медленнее игрока.)
  {
    const T2 = TABLE, m = 46;
    const spd = Math.hypot(bot.vx, bot.vy);
    const proj = 50 + spd * 0.45;
    const px2 = bot.x + Math.cos(wantAng) * proj;
    const py2 = bot.y + Math.sin(wantAng) * proj;
    if (px2 < T2.x + m || px2 > T2.x + T2.w - m || py2 < T2.y + m || py2 > T2.y + T2.h - m) {
      const inAng = Math.atan2(T2.y + T2.h / 2 - bot.y, T2.x + T2.w / 2 - bot.x);
      const bx = Math.cos(wantAng) + Math.cos(inAng), by = Math.sin(wantAng) + Math.sin(inAng);
      const bl = Math.hypot(bx, by);
      if (bl > 0.01) { wantAng = Math.atan2(by, bx); }
    }
  }
  // закрутка трассы впереди → притормозить до въезда в поворот
  const a0 = Math.atan2(t1.y - t0.y, t1.x - t0.x);
  const a1 = Math.atan2(t.x - t0.x, t.y - t0.y);
  const corner = Math.abs(angDiff(a1, a0));

  bot.botWatchT = (bot.botWatchT || 0) + dt;
  if (bot.botWatchT >= 1.0) {
    const moved = Math.hypot(bot.x - bot.botLastX, bot.y - bot.botLastY);
    if (moved < 45 && !bot.dead && !bot.finished) {
      bot.botReverseT = 0.5 + Math.random() * 0.3;
      bot.botRevDir = angDiff(wantAng, bot.angle) > 0 ? -1 : 1; // крутим НA цель
    }
    bot.botWatchT = 0; bot.botLastX = bot.x; bot.botLastY = bot.y;
  }
  if (bot.botReverseT > 0) {
    bot.botReverseT -= dt;
    // при реверсе руль инвертируется в driveCar — компенсируем знаком,
    // чтобы машина разворачивалась к цели, а не накручивалась на месте
    const slip = driveCar(bot, dt, (bot.botRevDir || 1) * 0.6, -1);
    carEffects(bot, slip, dt);
    return;
  }

  // объезд мин: если заряженная мина впереди по курсу — смещаем цель вбок,
  // чтобы не подорваться (смерть = ~2с на респавне — обиднее всего)
  {
    const fwd = { x: Math.cos(bot.angle), y: Math.sin(bot.angle) };
    for (const m of MR.mines) {
      if (m.arm > 0) continue;
      const dx = m.x - bot.x, dy = m.y - bot.y;
      const d = Math.hypot(dx, dy);
      if (d > 150 || d < 1) continue;
      const dot = (dx * fwd.x + dy * fwd.y) / d;      // впереди ли мина
      if (dot < 0.55) continue;
      const side = dx * -fwd.y + dy * fwd.x;          // сторона от курса
      const s = side >= 0 ? -1 : 1;                    // уводим ПРОТИВ стороны мины
      wantAng += s * (1 - dot) * 1.1;
    }
  }

  const want = wantAng;
  const dAng = Math.abs(angDiff(want, bot.angle));
  let steer = clamp(angDiff(want, bot.angle) * 3.5, -1, 1);
  // низкий skill — больше «рваности» в рулёжке (skill учитывает сложность)
  const dsk = DIFFS[MR.difficulty].botSkill;
  steer += Math.sin(performance.now() / (700 + bot.wobble * 90) + bot.wobble) * (1 - bot.skill * dsk) * 0.25;
  steer = clamp(steer, -1, 1);
  // Боты газуют ПОЛНОСТЬЮ: в поворотах НЕ притормаживают — доворачиваются
  // по lookahead и дрифтят; тормоз только при развороте «не по ходу».
  let throttle = 1;
  if (dAng > 2.1) throttle = 0.4;            // разворот «не по ходу» — притормозить

  // rubber band: отстающие чуть быстрее, лидеры чуть медленнее (умеренный);
  // границы — из уровня сложности
  const p = MR.cars[0];
  const D = DIFFS[MR.difficulty];
  let rubber = 1;
  if (p && !p.finished) {
    const diff = (p.progress - bot.progress) / TRACK_LEN; // в кругах
    rubber = clamp(1 + diff * 0.5, D.rubber[0], D.rubber[1]);
  }
  bot.maxSpeed = bot.baseSpeed * rubber * D.botSpeed;

  // нитро на прямых: как у игрока (та же сила 160), но включается только
  // на прямоучастке трассы — в поворотах экономим
  const straight = corner < 0.35 && dAng < 0.6;
  if (straight && Math.abs(bot.vf) > bot.maxSpeed * 0.55 && !bot.finished && bot.airT <= 0) {
    bot.vx += Math.cos(bot.angle) * 160 * dt;
    bot.vy += Math.sin(bot.angle) * 160 * dt;
  }

  // стрельба по характеру: дальность, точность, агрессивность
  let fire = false;
  for (const c of MR.cars) {
    if (c === bot || c.dead || c.finished) continue;
    const d = Math.hypot(c.x - bot.x, c.y - bot.y);
    if (d < bot.fireDist && losClear(bot.x, bot.y, c.x, c.y)) {
      const angTo = Math.atan2(c.y - bot.y, c.x - bot.x);
      const aim = 0.28 + (1 - bot.skill * dsk) * 0.4;
      if (bot.weapon && Math.abs(angDiff(angTo, bot.angle)) < aim) fire = true;
    }
  }
  if (bot.weapon && bot.cool <= 0 && Math.random() < 0.3 * bot.skill * dsk) fire = true;
  if (bot.weapon === 'boost' && bot.cool <= 0 && Math.random() < 0.5 * bot.skill * dsk) fire = true;
  if (bot.weapon === 'shield' && bot.cool <= 0 && bot.hp < 55 + bot.skill * dsk * 20) fire = true;

  const slip = driveCar(bot, dt, steer, throttle);
  carEffects(bot, slip, dt);
  if (fire) tryFire(bot);
}