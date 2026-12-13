(() => {
  "use strict";

  // Independent random streams keep word selection separate from layout.
  function randomFrom(seed, salt = 0) {
    // Read the high bits before XOR truncates the seed to 32 bits. Each
    // block gets a distinct odd step, with the original step for old seeds.
    const high = Math.floor(seed / 0x100000000);
    const step = 0x6d2b79f5 + 2 * high;
    let state = seed ^ salt;
    return () => {
      state = (state + step) | 0;
      let n = Math.imul(state ^ (state >>> 15), 1 | state);
      n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
  }

  function unitVector(lexicon, index) {
    const bytes = atob(lexicon.vectors[index]);
    const row = new Float64Array(lexicon.dimensions);
    let squared = 0;
    for (let k = 0; k < row.length; k++) {
      const byte = bytes.charCodeAt(k);
      row[k] = byte < 128 ? byte : byte - 256;
      squared += row[k] * row[k];
    }
    const norm = Math.sqrt(squared);
    for (let k = 0; k < row.length; k++) row[k] /= norm;
    return row;
  }

  function appearance([hue, light, chroma, opacity, scale, dx, dy, radial]) {
    const color = `oklch(${light} ${chroma} ${hue} / ${opacity})`;
    return { color, scale, dx, dy, radial };
  }

  function draw(seed, lexicon) {
    const random = randomFrom(seed);
    const tilt = randomFrom(seed, 0x4af37d);
    const pool = Array.from(lexicon.words.keys());
    const words = [], styles = [], vectors = [], distances = [];
    for (let i = 0; i < 22; i++) {
      const j = i + Math.floor(random() * (pool.length - i));
      const index = pool[j];
      pool[j] = pool[i];
      words.push(lexicon.words[index]);
      styles.push({ ...appearance(lexicon.styles[index]), tilt: tilt() * 6 - 3 });
      const row = unitVector(lexicon, index);
      vectors.push(row);
      distances.push(new Float64Array(22));
      for (let other = 0; other < i; other++) {
        let dot = 0;
        for (let k = 0; k < row.length; k++) dot += row[k] * vectors[other][k];
        distances[i][other] = distances[other][i] = 1 - dot;
      }
    }
    return { words, styles, distances };
  }

  // The field is measured in units of the largest label. Any word can occupy
  // any point if the centers are at least one unit apart on either axis.
  function anchors(count, width, height, random) {
    const points = [];
    const spacing = Math.max(1, .8 * Math.sqrt(width * height / count));
    for (let i = 0; i < count; i++) {
      let point, best = 0;
      for (let trial = 0; trial < 48; trial++) {
        const x = .5 + random() * (width - 1);
        const y = .5 + random() * (height - 1);
        let gap = Math.min(x, width - x, y, height - y) + spacing / 2;
        for (const p of points) {
          gap = Math.min(gap, Math.max(Math.abs(x - p.x), Math.abs(y - p.y)));
          if (gap <= best) break;
        }
        if (gap > best) {
          best = gap;
          point = { x, y };
        }
        if (best >= spacing) break;
      }
      if (best < 1) return looseRows(count, width, height, random);
      points.push(point);
    }
    return points;
  }

  // Tight screens get a jittered set of points before any words are assigned.
  function looseRows(count, width, height, random) {
    const minRows = Math.ceil(count / Math.max(1, Math.floor(width)));
    const ideal = Math.round(Math.sqrt(count * height / width));
    const rows = Math.min(count, Math.max(minRows, Math.min(Math.floor(height), ideal)));
    const stepY = height / rows;
    const points = [];
    for (let row = 0; row < rows; row++) {
      const cols = Math.round((count - points.length) / (rows - row));
      const stepX = width / cols;
      for (let col = 0; col < cols; col++) {
        points.push({
          x: (col + .5) * stepX + (random() - .5) * Math.max(0, stepX - 1),
          y: (row + .5) * stepY + (random() - .5) * Math.max(0, stepY - 1)
        });
      }
    }
    return points;
  }

  function scatter(field, seed, styles) {
    const width = field.clientWidth, height = field.clientHeight;
    if (!width || !height) return;
    const items = Array.from(field.children, (element, i) => {
      const w = element.offsetWidth, h = element.offsetHeight;
      const { dx, dy, radial } = styles[i];
      return { element, w, h, dx, dy, radial, strength: dx * dx + dy * dy + radial * radial };
    });
    const columns = width / (Math.max(...items.map(item => item.w)) + 1);
    const rows = height / (Math.max(...items.map(item => item.h)) + 1);
    // Only shrink on screens too small even for tightly packed rows.
    const needed = Math.ceil(items.length / Math.max(1, Math.floor(columns)));
    const fit = Math.min(1, columns, rows / needed);
    const generate = fit < 1 ? looseRows : anchors;
    const points = generate(items.length, columns, rows, randomFrom(seed, 0x82f90437));
    const free = points.map(point => {
      const x = 2 * point.x / columns - 1, y = 2 * point.y / rows - 1;
      return { x, y, radius: 2 * Math.max(Math.abs(x), Math.abs(y)) - 1 };
    });

    // Strong preferences choose first. Only the pool of free points changes.
    items.sort((a, b) => b.strength - a.strength);
    for (const item of items) {
      let best = -Infinity, index = 0;
      for (let i = 0; i < free.length; i++) {
        const p = free[i];
        const score = item.dx * p.x + item.dy * p.y + item.radial * p.radius;
        if (score > best) {
          best = score;
          index = i;
        }
      }
      const [point] = free.splice(index, 1);
      item.element.style.scale = fit < 1 ? fit : "";
      item.element.style.left = ((point.x + 1) * width - item.w) / 2 + "px";
      item.element.style.top = ((point.y + 1) * height - item.h) / 2 + "px";
    }
  }

  window.SemanticBoard = { draw, scatter };
})();
