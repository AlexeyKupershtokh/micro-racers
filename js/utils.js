"use strict";
/* =====================================================================
   MICRO RACERS — утилиты. Загружается ПЕРВЫМ. Чистые функции, без DOM.
   ===================================================================== */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }

// детерминированный ГСЧ (для пререндера графики)
let _seed = 12345;
function seedReset(s) { _seed = s || 1; }
function rnd() { _seed = (_seed * 1103515245 + 12345) & 0x7fffffff; return _seed / 0x7fffffff; }

function hexNum(hex) { return parseInt(hex.slice(1), 16); }
function shadeInt(n, f) {
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return (r << 16) | (g << 8) | b;
}