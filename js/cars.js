"use strict";
/* =====================================================================
   MICRO RACERS — машина и физика: курс + продольное ускорение +
   экспоненциальное боковое трение (дрифт при резком повороте).
   ===================================================================== */
class Car {
  constructor(x, y, angle, color, name, isBot, persona) {
    this.x = x; this.y = y; this.angle = angle;
    this.startX = x; this.startY = y; this.startA = angle;
    this.color = color; this.name = name; this.isBot = isBot;
    // ХАРАКТЕРИСТИКИ ОДИНАКОВЫ у всех машин — разница только в характере ИИ
    this.r = 17; this.accel = 460; this.brake = 520;
    this.maxSpeed = 380; this.maxReverse = 110;
    this.turnRate = 2.8; this.drag = 1.15;
    this.grip = 9; this.driftGrip = 2.4;
    this.vx = 0; this.vy = 0; this.vf = 0; this.vl = 0;
    this.hp = 100; this.dead = false; this.respawnT = 0;
    this.weapon = null; this.ammo = 0; this.cool = 0;
    this.laps = 0; this.cp = 0; this.kills = 0; this.startCrossed = false;
    this.route = 0;                 // 0 — главный коридор, 1 — ветка развилки
    this.arc = 0; this.arcIdx = -1; // непрерывный дуговой прогресс (px)
    this.shieldT = 0; this.boostT = 0; this.hitFlash = 0; this.contactCD = 0;
    this.finished = false; this.finishTime = 0; this.falling = false;
    this.bounces = 0;
    this.botWatchT = 0; this.botReverseT = 0; this.botRevDir = 1;
    this.retCP = undefined;   // sticky-возврат бота к пропущенному CP (см. bots.js)
    this.botLastX = this.x; this.botLastY = this.y;
    const p = persona || {};
    this.baseSpeed = this.maxSpeed;
    this.skill = p.skill !== undefined ? p.skill : 1;
    this.fireDist = p.fireDist || 520;
    this.lineOff = p.lineOff || 0;
    this.onWater = false; this.offRoad = false;
    this.airT = 0; this.airDur = 0.6;
    this.wobble = Math.random() * 10;
    this.smokeT = 0;
  }
  reset() {
    this.x = this.startX; this.y = this.startY; this.angle = this.startA;
    this.vx = 0; this.vy = 0; this.vf = 0; this.vl = 0;
    this.hp = 100; this.dead = false; this.finished = false;
    this.cp = 0; this.laps = 0; this.kills = 0;
    this.route = 0; this.arc = 0; this.arcIdx = -1; this.retCP = undefined;
    // СТАРТОВЫЙ CP ОБЯЗАТЕЛЬНО сбрасывать:GRID стоит вплотную к линии
    // финиша, и с прошлым startCrossed=true первый же кадр засчитывал
    // бы «бесплатный» круг (баг повторных заездов в одном процессе)
    this.startCrossed = false;
    this.weapon = null; this.shieldT = 0; this.boostT = 0;
    this.cool = 0; this.hitFlash = 0; this.contactCD = 0;
    this.airT = 0; this.onWater = false; this.offRoad = false; this.finishTime = 0;
    this.falling = false; this.bounces = 0;
  }
  // НЕПРЕРЫВНЫЙ прогресс для рейтинга: «полных кругов + дробь текущего» в
  // общей шкале (px эквивалента основного круга). arc — внутрикруговой путь
  // на ТЕКУЩЕЙ осевой; коридор развилки длиннее основного на ~212 px, поэтому
  // без нормализации машины на ветке получали бы нечестное преимущество
  get progress() {
    return (this.laps + this.arc / ROUTE_LAP_LEN[this.route]) * ROUTE_LAP_LEN[0];
  }
  hit(dmg, killer) {
    if (this.dead || this.finished) return;
    if (this.shieldT > 0) { spawnSparks(this.x, this.y, '#88eeff', 8); return; }
    this.hp -= dmg; this.hitFlash = 0.15;
    spawnSparks(this.x, this.y, '#ffb347', 6);
    if (this.hp <= 0) {
      this.dead = true; this.respawnT = 2.2; this.vx = 0; this.vy = 0;
      spawnExplosion(this.x, this.y, false);
      Snd.explode(false);
      if (killer && killer !== this) { killer.kills++; addFeed(killer.name + ' 💥 ' + this.name); }
      else addFeed(this.name + ' разбился');
      if (!this.isBot) setCenter('ВАС ПОДБИЛИ!\n<span class="sub">респавн…</span>', 2);
    }
  }
}

/* Столкновения машин: раздвижка + обмен импульсами. */
function collideCars() {
  const cars = MR.cars;
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j];
    if (a.dead || b.dead) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, rs = a.r + b.r;
    if (d2 < rs * rs && d2 > 0.01) {
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, ov = (rs - d) / 2;
      a.x -= nx * ov; a.y -= ny * ov; b.x += nx * ov; b.y += ny * ov;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const imp = rel * 0.9;
        a.vx += imp * nx; a.vy += imp * ny; b.vx -= imp * nx; b.vy -= imp * ny;
        if (Math.abs(rel) > 260 && a.contactCD <= 0) {
          a.hit(3, null); b.hit(3, null); a.contactCD = b.contactCD = 0.4;
          MR.shake = Math.max(MR.shake, 5);
        }
      }
    }
  }
}

/* Ядро физики. steer/throttle ∈ [-1..1]; возвращает величину скольжения. */
function driveCar(c, dt, steer, throttle) {
  let fx = Math.cos(c.angle), fy = Math.sin(c.angle);
  let lx = -fy, ly = fx;
  let vf = c.vx * fx + c.vy * fy;
  let vl = c.vx * lx + c.vy * ly;
  // В ПОЛЁТЕ машинкой управлять нельзя: ни руль, ни газ — летит по инерции
  const air = c.airT > 0;
  if (air) { steer = 0; throttle = 0; }
  // поверхности: вода — badly разгон + сильное скольжение; вне ленты (но на
  // столе) — serious штраф, чтобы срезать углы было НЕвыгодно
  const wet = !air && c.onWater;
  const off = !air && c.offRoad;
  const maxS = c.maxSpeed * (c.boostT > 0 ? 1.45 : 1) * (wet ? 0.85 : 1) * (off ? 0.52 : 1);
  if (throttle > 0) vf += c.accel * throttle * (wet ? 0.5 : off ? 0.55 : 1) * dt;
  else if (throttle < 0) vf -= c.brake * (-throttle) * dt;
  if (!air) {
    // В ПОЛЁТЕ — никакого сопротивления: машинка летит чисто по инерции
    vf -= vf * c.drag * dt;
    vf = clamp(vf, -c.maxReverse, maxS);
  }
  // поворот курса
  const sf = clamp(Math.abs(vf) / (c.maxSpeed * 0.45), 0, 1);
  c.angle += steer * c.turnRate * sf * dt * (vf < 0 ? -1 : 1);
  // боковое сцепление: дрифт при резком повороте на скорости; в луже —
  // скольжение по инерции; вне ленты — «деревянный» стол скользит сильнее
  const drifting = Math.abs(steer) > 0.45 && Math.abs(vf) > c.maxSpeed * 0.5;
  let grip = air ? 0.6 : (wet ? 1.4 : (drifting ? c.driftGrip : c.grip));
  if (off) grip *= 0.55;
  vl *= Math.exp(-grip * dt);
  fx = Math.cos(c.angle); fy = Math.sin(c.angle);
  lx = -fy; ly = fx;
  c.vx = fx * vf + lx * vl; c.vy = fy * vf + ly * vl;
  c.x += c.vx * dt; c.y += c.vy * dt;
  c.vf = vf; c.vl = vl;
  return Math.abs(vl);
}