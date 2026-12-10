"use strict";
/* =====================================================================
   MICRO RACERS — частицы, скидмарки, лента событий, эффекты машин.
   ===================================================================== */
function spawnSparks(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, s = 70 + Math.random() * 180;
    MR.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: 0.3, max: 0.3, color, a0: 1, size: 2.5, glow: true });
  }
}
function spawnExplosion(x, y, big) {
  const n = big ? 20 : 36;
  const cols = ['#ff9944', '#ff5533', '#ffdd44', '#999999', '#666666'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, s = 50 + Math.random() * (big ? 220 : 380);
    MR.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: 0.5 + Math.random() * 0.5, max: 1,
      color: cols[(Math.random() * cols.length) | 0], a0: 1,
      size: 3 + Math.random() * 3, glow: Math.random() < 0.5 });
  }
  MR.particles.push({ x, y, vx: 0, vy: 0, life: 0.35, max: 0.35, color: '#ffdd99', a0: 1, size: 10, ring: true });
}
function confetti(x, y) {
  const cols = ['#ff5252', '#ffd740', '#69f0ae', '#40c4ff', '#e040fb'];
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * TAU, s = 60 + Math.random() * 260;
    MR.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: 1.2, max: 1.2, color: cols[(Math.random() * cols.length) | 0], a0: 1, size: 4 });
  }
}
function particlesUpdate(dt) {
  const ps = MR.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.pow(0.15, dt); p.vy *= Math.pow(0.15, dt);
    if (p.life <= 0) ps.splice(i, 1);
  }
}
// дым подбитой машины + скидмарки (общее для игрока и ботов)
function carEffects(c, slip, dt) {
  if (c.hp < 35 && !c.dead) {
    c.smokeT -= dt;
    if (c.smokeT <= 0) {
      c.smokeT = 0.06;
      MR.particles.push({ x: c.x - Math.cos(c.angle) * 14, y: c.y - Math.sin(c.angle) * 14,
        vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
        life: 0.7, max: 0.7, color: '#3c3c3c', a0: 0.55, size: 6 });
    }
  }
  if (slip > 70) {
    const bx = c.x - Math.cos(c.angle) * 12, by = c.y - Math.sin(c.angle) * 12;
    const lx = -Math.sin(c.angle) * 9, ly = Math.cos(c.angle) * 9;
    MR.skids.push({ x1: bx - lx, y1: by - ly, x2: bx + lx, y2: by + ly, t: 5 });
    if (MR.skids.length > 500) MR.skids.splice(0, MR.skids.length - 500);
  }
}