(() => {
  "use strict";

  const sky = document.getElementById("sky");
  const ctx = sky.getContext("2d", { alpha: false });
  if (!ctx) return;

  // All twelve skies share the same distribution. Only the random seed changes.
  const skyCount = 12;
  function nextSky() {
    const key = "semantometry.nextSky";
    try {
      const saved = Number(localStorage.getItem(key));
      const index = Number.isInteger(saved) && saved >= 0 && saved < skyCount ? saved : 0;
      localStorage.setItem(key, (index + 1) % skyCount);
      return index;
    } catch {
      return Math.floor(Math.random() * skyCount);
    }
  }

  const seed = Math.imul(nextSky() + 1, 0x9e3779b9);
  let state = seed;
  function random() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  }

  const grid = Float32Array.from({ length: 256 * 256 }, () => 2 * random() - 1);
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    const a = i & 255, b = (i + 1) & 255;
    const c = (j & 255) << 8, d = ((j + 1) & 255) << 8;
    x -= i;
    y -= j;
    x *= x * (3 - 2 * x);
    y *= y * (3 - 2 * y);
    const top = grid[c + a] * (1 - x) + grid[c + b] * x;
    const bottom = grid[d + a] * (1 - x) + grid[d + b] * x;
    return top * (1 - y) + bottom * y;
  }

  // Five pairs of vertical strips share star counts, never coordinates.
  const strips = 10;

  function nebula(width, height) {
    const mist = document.createElement("canvas");
    const step = Math.max(3, Math.sqrt(width * height / 160000));
    const stripWidth = Math.ceil(width / (step * strips));
    const w = mist.width = strips * stripWidth;
    const h = mist.height = Math.ceil(height / step);
    const brush = mist.getContext("2d");
    const pixels = brush.createImageData(w, h);
    const density = new Float32Array(w * h);
    const tint = new Float32Array(w * h);
    const lightSum = new Float64Array(w + 1);
    const scale = 3.6 / Math.min(w, h);
    for (let i = 0; i < w; i++) {
      lightSum[i + 1] = lightSum[i];
      for (let j = 0; j < h; j++) {
        const u = (i - w / 2) * scale, v = (j - h / 2) * scale;
        const dx = noise(u + 3.5, v + 17.2), dy = noise(u - 8.7, v - 4.3);
        let x = u + .66 * dx, y = v + .66 * dy;
        let light = .31 + .24 * dx;
        let amplitude = .68;
        for (let k = 0; k < 6; k++) {
          light += amplitude * (.41 - Math.abs(noise(x, y)));
          const next = 1.63 * x - 1.24 * y + 9.1;
          y = 1.24 * x + 1.63 * y + 5.2;
          x = next;
          amplitude *= .57;
        }
        const p = i * h + j;
        density[p] = Math.max(0, Math.min(1, light)) ** 3;
        tint[p] = dy;
        lightSum[i + 1] += density[p];
      }
    }

    // Balance cloud light over sliding windows to avoid visible strip boundaries.
    // Reuse the density array for cumulative star weights within each strip.
    let total = 0;
    for (let i = 0; i < w; i++) {
      const a = Math.max(0, i - stripWidth), b = Math.min(w, i + stripWidth + 1);
      const here = lightSum[b] - lightSum[a];
      const opposite = lightSum[w - a] - lightSum[w - b];
      const gain = Math.min(1.8, .5 + .5 * opposite / Math.max(1, here));
      if (i % stripWidth === 0) total = 0;
      for (let j = 0; j < h; j++) {
        const p = i * h + j, pixel = 4 * (j * w + i);
        const depth = Math.min(1, density[p] * gain);
        pixels.data[pixel] = depth * (6 + 2 * tint[p]);
        pixels.data[pixel + 1] = depth * (6 - tint[p]);
        pixels.data[pixel + 2] = depth * 15;
        pixels.data[pixel + 3] = 255;
        const u = (i + .5) / w, v = (j + .5) / h;
        const edge = Math.max(0, 1 - 5 * Math.min(u, 1 - u, v, 1 - v));
        // Move some density inward while keeping the overall count similar.
        const weight = 1.25 * (1 + edge * edge * (3 - 2 * edge));
        total += weight * (.075 + .74 * depth);
        density[p] = total;
      }
    }
    brush.putImageData(pixels, 0, 0);
    ctx.drawImage(mist, 0, 0, width, height);
    return { density, w, h, span: stripWidth * h };
  }

  const starColors = [
    "#92b9ff", "#bddcff", "#8ee4ed", "#b6abff",
    "#d9b8ff", "#ffc0dc", "#ffba8d", "#ffe4af"
  ];

  function paint() {
    const w = sky.clientWidth, h = sky.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(8400000 / (w * h)));
    sky.width = Math.round(w * ratio);
    sky.height = Math.round(h * ratio);
    ctx.scale(sky.width / w, sky.height / h);
    const cloud = nebula(w, h);
    const { density, span } = cloud;
    state = seed ^ 0x138ec297;

    function star(start, size, color) {
      let lo = start, hi = start + span - 1;
      const pick = random() * density[hi];
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (density[mid] > pick) hi = mid;
        else lo = mid + 1;
      }
      const x = (Math.floor(lo / cloud.h) + random()) * w / cloud.w;
      const y = (lo % cloud.h + random()) * h / cloud.h;
      if (size > .86) {
        const glow = ctx.createRadialGradient(x, y, 0, x, y, 4);
        glow.addColorStop(0, color);
        glow.addColorStop(1, color + "00");
        ctx.globalAlpha = .09;
        ctx.fillStyle = glow;
        ctx.fillRect(x - 4, y - 4, 8, 8);
      }
      ctx.globalAlpha = .095 + .27 * size;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, .43 + .51 * size, 0, 2 * Math.PI);
      ctx.fill();
    }

    const countScale = w * h / (60 * cloud.w * cloud.h);
    for (let i = 0; i < strips / 2; i++) {
      const left = i * span, right = (strips - 1 - i) * span;
      const weight = (density[left + span - 1] + density[right + span - 1]) / 2;
      const pairs = Math.round(weight * countScale);
      for (let j = 0; j < pairs; j++) {
        const size = random() ** 7;
        const color = starColors[Math.floor(random() * starColors.length)];
        star(left, size, color);
        star(right, size, color);
      }
    }
  }

  let resize;
  new ResizeObserver(() => {
    clearTimeout(resize);
    resize = setTimeout(paint, resize ? 100 : 0);
  }).observe(sky);
})();
