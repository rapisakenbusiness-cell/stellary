import type { SkyKind } from '../types/galaxy';

export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export const BACKDROP_SIZE = 1500;

export function createUniverseBackdrop(): HTMLCanvasElement {
  const BW = BACKDROP_SIZE;
  const bgc = document.createElement('canvas');
  bgc.width = BW;
  bgc.height = BW;
  const b = bgc.getContext('2d')!;
  const R = rng(11);

  b.fillStyle = '#02030a';
  b.fillRect(0, 0, BW, BW);

  const band = (x: number) => BW * 0.5 + Math.sin((x / BW) * 6.283) * BW * 0.22;
  const gauss = () => (R() + R() + R() + R() - 2) / 2;

  b.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 46; i++) {
    const x = R() * BW;
    const y = band(x) + gauss() * 170;
    const r = 120 + R() * 220;
    const gr = b.createRadialGradient(x, y, 0, x, y, r);
    const c = R() < 0.5 ? '110,90,150' : '150,110,90';
    gr.addColorStop(0, `rgba(${c},.075)`);
    gr.addColorStop(1, `rgba(${c},0)`);
    b.fillStyle = gr;
    b.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const neb: Array<[string, number]> = [
    ['255,70,140', 0.09],
    ['60,170,255', 0.08],
    ['255,150,60', 0.07],
    ['120,80,255', 0.09],
    ['40,220,180', 0.06],
  ];
  for (let i = 0; i < 9; i++) {
    const [c, a] = neb[i % 5];
    const cx = R() * BW;
    const cy = R() * BW;
    for (let j = 0; j < 10; j++) {
      const x = cx + gauss() * 140;
      const y = cy + gauss() * 100;
      const r = 60 + R() * 130;
      const gr = b.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(${c},${a})`);
      gr.addColorStop(1, `rgba(${c},0)`);
      b.fillStyle = gr;
      b.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }

  for (let i = 0; i < 14000; i++) {
    const x = R() * BW;
    const y = band(x) + gauss() * 120;
    b.fillStyle = `rgba(${(230 + R() * 25) | 0},${(215 + R() * 30) | 0},${(200 + R() * 55) | 0},${0.05 + R() * 0.28})`;
    b.fillRect(x, y, 1, 1);
  }

  b.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 38; i++) {
    const x = R() * BW;
    const y = band(x) + gauss() * 90;
    const r = 30 + R() * 70;
    const gr = b.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(2,3,10,.35)');
    gr.addColorStop(1, 'rgba(2,3,10,0)');
    b.fillStyle = gr;
    b.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const tint = ['#cfe0ff', '#fff4dc', '#ffd2b0', '#ffffff', '#bcd0ff'];
  for (let i = 0; i < 650; i++) {
    const x = R() * BW;
    const y = R() * BW;
    const r = R() < 0.97 ? 0.5 + R() * 0.7 : 1.3 + R();
    b.fillStyle = tint[i % 5];
    b.globalAlpha = 0.35 + R() * 0.65;
    b.beginPath();
    b.arc(x, y, r, 0, 6.283);
    b.fill();
    if (r > 1.4) {
      const gr = b.createRadialGradient(x, y, 0, x, y, r * 5);
      gr.addColorStop(0, `${tint[i % 5]}55`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      b.fillStyle = gr;
      b.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
    }
  }

  b.globalAlpha = 1;
  for (let i = 0; i < 6; i++) {
    const x = R() * BW;
    const y = R() * BW;
    const a = R() * 3;
    b.save();
    b.translate(x, y);
    b.rotate(a);
    b.scale(1, 0.35);
    const gr = b.createRadialGradient(0, 0, 0, 0, 0, 16);
    gr.addColorStop(0, 'rgba(255,240,220,.7)');
    gr.addColorStop(1, 'rgba(180,200,255,0)');
    b.fillStyle = gr;
    b.fillRect(-16, -16, 32, 32);
    b.restore();
  }

  return bgc;
}

export function drawCelestialObject(
  c: CanvasRenderingContext2D,
  k: SkyKind,
  x: number,
  y: number,
  rInput: number,
  col: string,
  seed: number,
  t: number,
  img: HTMLImageElement | null | undefined,
  spin: boolean,
): void {
  const R = rng(seed);
  let r = rInput;
  c.save();

  if (k === 'star') {
    const tw = 1 + 0.1 * Math.sin(t / 420 + (seed % 7));
    r *= tw;
    let gr = c.createRadialGradient(x, y, 0, x, y, r * 6);
    gr.addColorStop(0, rgba(col, 0.85));
    gr.addColorStop(0.25, rgba(col, 0.25));
    gr.addColorStop(1, rgba(col, 0));
    c.fillStyle = gr;
    c.beginPath();
    c.arc(x, y, r * 6, 0, 6.283);
    c.fill();

    c.globalCompositeOperation = 'lighter';
    for (const a of [0, 1.5708]) {
      c.save();
      c.translate(x, y);
      c.rotate(a + 0.2);
      gr = c.createLinearGradient(-r * 8, 0, r * 8, 0);
      gr.addColorStop(0, rgba(col, 0));
      gr.addColorStop(0.5, rgba(col, 0.9));
      gr.addColorStop(1, rgba(col, 0));
      c.fillStyle = gr;
      c.fillRect(-r * 8, -0.6, r * 16, 1.2);
      c.restore();
    }
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(x, y, r * 0.5, 0, 6.283);
    c.fill();
  } else if (k === 'planet') {
    const rr = r * 1.5;
    const ring = R() > 0.45;
    const tilt = -0.35;

    if (ring) {
      c.save();
      c.translate(x, y);
      c.rotate(tilt);
      c.strokeStyle = rgba(col, 0.55);
      c.lineWidth = rr * 0.22;
      c.beginPath();
      c.ellipse(0, 0, rr * 2.1, rr * 0.55, 0, Math.PI, 6.283);
      c.stroke();
      c.restore();
    }

    c.save();
    c.beginPath();
    c.arc(x, y, rr, 0, 6.283);
    c.clip();

    if (img && img.complete && img.naturalWidth > 0) {
      c.drawImage(img, x - rr, y - rr, rr * 2, rr * 2);
    } else {
      const gr = c.createLinearGradient(x, y - rr, x, y + rr);
      gr.addColorStop(0, rgba(col, 1));
      for (let i = 1; i < 6; i++) {
        gr.addColorStop(i / 6, R() < 0.5 ? rgba(col, 0.75) : rgba(col, 1));
      }
      gr.addColorStop(1, rgba(col, 0.8));
      c.fillStyle = gr;
      c.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }

    const sh = c.createRadialGradient(
      x - rr * 0.45,
      y - rr * 0.45,
      rr * 0.1,
      x,
      y,
      rr * 1.15,
    );
    sh.addColorStop(0, 'rgba(255,255,255,.28)');
    sh.addColorStop(0.5, 'rgba(0,0,0,0)');
    sh.addColorStop(1, 'rgba(0,0,10,.88)');
    c.fillStyle = sh;
    c.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    c.restore();

    const at = c.createRadialGradient(x, y, rr * 0.95, x, y, rr * 1.35);
    at.addColorStop(0, rgba(col, 0.35));
    at.addColorStop(1, rgba(col, 0));
    c.fillStyle = at;
    c.beginPath();
    c.arc(x, y, rr * 1.35, 0, 6.283);
    c.fill();

    if (ring) {
      c.save();
      c.translate(x, y);
      c.rotate(tilt);
      c.strokeStyle = rgba(col, 0.8);
      c.lineWidth = rr * 0.22;
      c.beginPath();
      c.ellipse(0, 0, rr * 2.1, rr * 0.55, 0, 0, Math.PI);
      c.stroke();
      c.restore();
    }
  } else if (k === 'nebula') {
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const bx = x + (R() - 0.5) * r * 4;
      const by = y + (R() - 0.5) * r * 3;
      const br = r * (1.5 + R() * 2.2);
      const cc = R() < 0.3 ? '#ffffff' : col;
      const gr = c.createRadialGradient(bx, by, 0, bx, by, br);
      gr.addColorStop(0, rgba(cc, 0.3));
      gr.addColorStop(1, rgba(cc, 0));
      c.fillStyle = gr;
      c.beginPath();
      c.arc(bx, by, br, 0, 6.283);
      c.fill();
    }
    for (let i = 0; i < 10; i++) {
      c.fillStyle = 'rgba(255,255,255,.8)';
      c.fillRect(x + (R() - 0.5) * r * 5, y + (R() - 0.5) * r * 4, 1.3, 1.3);
    }
  } else if (k === 'comet') {
    const a = -2.5 + Math.sin(t / 1800 + seed) * 0.04;
    const L = r * 11;
    c.globalCompositeOperation = 'lighter';
    c.save();
    c.translate(x, y);
    c.rotate(a);
    let gr = c.createLinearGradient(0, 0, L, 0);
    gr.addColorStop(0, rgba(col, 0.8));
    gr.addColorStop(1, rgba(col, 0));
    c.fillStyle = gr;
    c.beginPath();
    c.moveTo(0, -r * 0.7);
    c.lineTo(L, -r * 2.4);
    c.lineTo(L * 1.05, r * 1.2);
    c.lineTo(0, r * 0.7);
    c.fill();

    gr = c.createLinearGradient(0, 0, L * 0.8, 0);
    gr.addColorStop(0, 'rgba(255,255,255,.7)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gr;
    c.fillRect(0, -r * 0.3, L * 0.8, r * 0.6);
    c.restore();

    const hg = c.createRadialGradient(x, y, 0, x, y, r * 3);
    hg.addColorStop(0, '#fff');
    hg.addColorStop(0.3, rgba(col, 0.7));
    hg.addColorStop(1, rgba(col, 0));
    c.fillStyle = hg;
    c.beginPath();
    c.arc(x, y, r * 3, 0, 6.283);
    c.fill();
  } else if (k === 'galaxy') {
    c.globalCompositeOperation = 'lighter';
    const rot = (seed % 6) + (t / 9000) * (spin ? 1 : 0.3);
    const gr = c.createRadialGradient(x, y, 0, x, y, r * 2);
    gr.addColorStop(0, 'rgba(255,244,215,.95)');
    gr.addColorStop(0.3, rgba(col, 0.4));
    gr.addColorStop(1, rgba(col, 0));
    c.fillStyle = gr;
    c.beginPath();
    c.arc(x, y, r * 2, 0, 6.283);
    c.fill();

    for (let i = 0; i < 190; i++) {
      const arm = i % 2;
      const u = (i >> 1) / 95;
      const ang = u * 5.2 + arm * Math.PI + rot;
      const d = r * 0.4 + u * r * 4.2;
      const j = (R() - 0.5) * r * 0.7 * u;
      c.fillStyle = rgba(u < 0.4 ? '#fff0cf' : col, 0.2 + R() * 0.6);
      c.fillRect(x + Math.cos(ang) * d + j, y + (Math.sin(ang) * d + j) * 0.55, 1.4, 1.4);
    }
  } else {
    // blackhole
    const rr = r * 1.1;
    c.globalCompositeOperation = 'lighter';
    let gr = c.createRadialGradient(x, y, rr, x, y, rr * 4);
    gr.addColorStop(0, rgba(col, 0.45));
    gr.addColorStop(1, rgba(col, 0));
    c.fillStyle = gr;
    c.beginPath();
    c.arc(x, y, rr * 4, 0, 6.283);
    c.fill();

    c.save();
    c.translate(x, y);
    c.rotate(-0.3);
    c.scale(1, 0.28);
    gr = c.createRadialGradient(0, 0, rr * 1.1, 0, 0, rr * 3.6);
    gr.addColorStop(0, '#fff');
    gr.addColorStop(0.25, '#ffcf8a');
    gr.addColorStop(0.6, rgba(col, 0.5));
    gr.addColorStop(1, rgba(col, 0));
    c.fillStyle = gr;
    c.beginPath();
    c.arc(0, 0, rr * 3.6, 0, 6.283);
    c.fill();
    c.restore();

    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000';
    c.beginPath();
    c.arc(x, y, rr, 0, 6.283);
    c.fill();
    c.strokeStyle = 'rgba(255,230,190,.9)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(x, y, rr * 1.04, 0, 6.283);
    c.stroke();
  }

  c.restore();
}
