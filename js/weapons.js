"use strict";
/* =====================================================================
   MICRO RACERS — оружие: пулемёт, самонаводящиеся ракеты, мины,
   нитро, щит. Боксы с "?" на столе. Пули гасятся за краем стола и о мебель.
   ===================================================================== */
const WEAPONS = {
  mg:     { name: 'Пулемёт', icon: '🔫', ammo: 26 },
  rocket: { name: 'Ракеты',  icon: '🚀', ammo: 3 },
  mine:   { name: 'Мина',    icon: '💣', ammo: 1 },
  boost:  { name: 'Нитро',   icon: '⚡', ammo: 1 },
  shield: { name: 'Щит',     icon: '🛡️', ammo: 1 },
};
const WKEYS = Object.keys(WEAPONS);

function tryFire(c) {
  if (!c.weapon || c.cool > 0 || c.dead || c.finished) return;
  const fx = Math.cos(c.angle), fy = Math.sin(c.angle);
  const w = c.weapon;
  if (w === 'mg') {
    c.cool = 0.09; c.ammo--;
    const spread = (Math.random() - 0.5) * 0.06;
    MR.bullets.push({ x: c.x + fx * 26, y: c.y + fy * 26,
      vx: Math.cos(c.angle + spread) * 720 + c.vx * 0.4,
      vy: Math.sin(c.angle + spread) * 720 + c.vy * 0.4,
      owner: c, life: 0.85, dmg: 4, type: 'mg' });
    if (!c.isBot) Snd.shot();
  } else if (w === 'rocket') {
    c.cool = 0.7; c.ammo--;
    MR.bullets.push({ x: c.x + fx * 28, y: c.y + fy * 28, vx: fx * 360, vy: fy * 360,
      owner: c, life: 3, dmg: 34, type: 'rocket', turn: 2.7 });
    if (!c.isBot) Snd.rocket();
  } else if (w === 'mine') {
    // только ОДНА мина на поле у каждой машины (иначе слишком много урона)
    if (MR.mines.some(m => m.owner === c)) {
      if (!c.isBot) addFeed('Мина уже на поле!');
      return;
    }
    c.cool = 0.6; c.ammo--;
    MR.mines.push({ x: c.x - fx * 34, y: c.y - fy * 34, owner: c, arm: 0.7, life: 22 });
    if (!c.isBot) Snd.blip(160, 0.1, 'square', 0.05);
  } else if (w === 'boost') {
    c.boostT = 2.6; c.weapon = null;
    if (!c.isBot) { Snd.boost(); setCenter('⚡ НИТРО!', 1); }
  } else if (w === 'shield') {
    c.shieldT = 5; c.weapon = null;
    if (!c.isBot) { Snd.shield(); setCenter('🛡️ ЩИТ!', 1); }
  }
  if ((w === 'mg' || w === 'rocket' || w === 'mine') && c.ammo <= 0) {
    c.weapon = null;
    if (!c.isBot) addFeed('Боезапас кончился');
  }
}

function bulletsUpdate(dt) {
  for (let i = MR.bullets.length - 1; i >= 0; i--) {
    const b = MR.bullets[i]; b.life -= dt;
    if (b.type === 'rocket') {
      let best = null, bd = 1e9;
      for (const c of MR.cars) {
        if (c === b.owner || c.dead) continue;
        const d = dist2(c.x, c.y, b.x, b.y);
        if (d < bd && d < 750 * 750) { bd = d; best = c; }
      }
      if (best) {
        const sp = Math.hypot(b.vx, b.vy);
        const want = Math.atan2(best.y - b.y, best.x - b.x);
        let cur = Math.atan2(b.vy, b.vx);
        cur += clamp(angDiff(want, cur), -b.turn * dt, b.turn * dt);
        b.vx = Math.cos(cur) * sp; b.vy = Math.sin(cur) * sp;
        b.angle = cur;
      }
      if (Math.random() < 0.7) MR.particles.push({ x: b.x, y: b.y,
        vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40,
        life: 0.45, max: 0.45, color: '#b4b4b4', a0: 0.5, size: 5 });
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    let del = b.life <= 0;
    // за краем стола пуля гаснет
    if (!del && !insideTable(b.x, b.y)) {
      del = true; spawnSparks(b.x, b.y, '#ffb347', 3);
    }
    // о мебель — тоже
    if (!del) for (const o of OBST) {
      if (dist2(b.x, b.y, o.x, o.y) < o.r * o.r) {
        del = true; spawnSparks(b.x, b.y, '#ffb347', 3); break;
      }
    }
    if (!del) for (const c of MR.cars) {
      if (c === b.owner || c.dead) continue;
      if (dist2(c.x, c.y, b.x, b.y) < (c.r + 5) * (c.r + 5)) {
        c.hit(b.dmg, b.owner);
        c.vx += b.vx * 0.08; c.vy += b.vy * 0.08;
        del = true; break;
      }
    }
    if (del) {
      if (b.type === 'rocket') {
        spawnExplosion(b.x, b.y, true); Snd.explode(false);
        MR.shake = Math.max(MR.shake, 6);
      }
      MR.bullets.splice(i, 1);
    }
  }
}

function minesUpdate(dt) {
  for (let i = MR.mines.length - 1; i >= 0; i--) {
    const m = MR.mines[i]; m.arm -= dt; m.life -= dt;
    let boom = m.life <= 0;
    if (m.arm <= 0 && !boom) for (const c of MR.cars) {
      if (c === m.owner || c.dead) continue;
      if (dist2(c.x, c.y, m.x, m.y) < 42 * 42) { c.hit(55, m.owner); boom = true; break; }
    }
    if (boom) {
      spawnExplosion(m.x, m.y, true); Snd.explode(true);
      MR.shake = Math.max(MR.shake, 9);
      MR.mines.splice(i, 1);
    }
  }
}

function boxesUpdate(dt) {
  for (const b of MR.boxes) {
    b.rot += dt * 2;
    if (!b.active) { b.t -= dt; if (b.t <= 0) b.active = true; continue; }
    for (const c of MR.cars) {
      if (c.dead || c.finished) continue;
      if (dist2(c.x, c.y, b.x, b.y) < 32 * 32) {
        b.active = false; b.t = 7;
        spawnSparks(b.x, b.y, '#ffd54a', 10);
        if (!c.weapon) {
          const k = WKEYS[(Math.random() * WKEYS.length) | 0];
          c.weapon = k; c.ammo = WEAPONS[k].ammo;
          if (!c.isBot) { Snd.pickup(); setCenter(WEAPONS[k].icon + ' ' + WEAPONS[k].name.toUpperCase(), 1.1); }
        }
        break;
      }
    }
  }
}