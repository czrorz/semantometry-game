(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const game = document.querySelector(".game");
  const field = $("candidates"), rail = $("rail"), tray = $("tray");
  const seedInput = $("seed"), modeButton = $("mode"), choices = $("choices");
  const seedDigits = seedInput.maxLength;
  const status = $("status");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  const modes = {
    center:   { name: "中心", size: 1, hint: "选一个词，让离它最远的词也尽量近", metric: "最远距离",
                rule: "选一个词，它到其余词的最大距离越小越好。" },
    isolated: { name: "孤点", size: 1, hint: "选一个词，让离它最近的词也尽量远", metric: "最近距离",
                rule: "选一个词，它到其余词的最小距离越大越好。" },
    nearest:  { name: "最近", size: 2, hint: "找到最近的两个词", metric: "距离",
                rule: "找出最近的两个词。" },
    diameter: { name: "直径", size: 2, hint: "找到最远的两个词", metric: "距离",
                rule: "找出最远的两个词。" },
    bridge:   { name: "搭桥", size: 5, hint: "拖入五个词，让最长的一段尽量短", metric: "最长一段",
                rule: "选五个词连接两端，提交后自动排序。最长的一段越短越好。" },
    cluster:  { name: "聚集", size: 5, hint: "选五个词，让最远的一对尽量近", metric: "组内最大距离",
                rule: "选出的五个词两两配对，最大距离越小越好。" },
    disperse: { name: "离散", size: 5, hint: "选五个词，让最近的一对尽量远", metric: "组内最小距离",
                rule: "选出的五个词两两配对，最小距离越大越好。" },
    cover:    { name: "覆盖", size: 5, hint: "选五个词，让其余词都靠近某个已选词", metric: "覆盖半径",
                rule: "选五个词，其余各词与最近的已选词配对。最大距离就是覆盖半径，越小越好。" },
    split:    { name: "分割", size: 10, hint: "选十个词，让跨组最近的一对尽量远", metric: "跨组最短距离",
                rule: "选十个词，每个都与所有未选词配对。100 对中，最短距离越大越好。" },
    answer:   { name: "测距", size: 2, hint: "任选两个词查看距离",
                rule: "任选两词查看距离，搭桥的端点也可选。" }
  };

  let puzzle, seed, mode = "center";
  const progress = new Map();
  let slots, result, preview;
  let drag = null;

  function make(tag, className = "", text = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
  }

  function makeWord(tag, kind, index) {
    const word = make(tag, "word " + kind);
    if (index !== null) {
      const { color, scale } = puzzle.styles[index];
      word.textContent = puzzle.words[index];
      word.style.color = color;
      word.style.setProperty("--scale", scale);
      if (kind !== "endpoint") word.dataset.index = index;
    }
    return word;
  }

  function parseSeed(value) {
    return value.length <= seedDigits && /^\d+$/.test(value) ? Number(value) : null;
  }

  function showSeed() {
    seedInput.value = String(seed).padStart(seedDigits, "0");
  }

  function randomSeed() {
    let number;
    do { number = Math.floor(Math.random() * 10 ** seedDigits); } while (number === seed);
    return number;
  }

  function start(number) {
    cancelDrag();
    progress.clear();
    const firstDraw = !puzzle;
    seed = number;
    puzzle = SemanticBoard.draw(seed, window.SemanticLexicon);
    showSeed();
    const hash = "#" + seedInput.value;
    if (location.hash !== hash) location.replace(hash);

    field.replaceChildren();
    // Reserve both endpoints in the layout so showing them in distance mode
    // never moves the other twenty words.
    puzzle.words.forEach((_, i) => {
      const label = makeWord("button", "candidate", i);
      label.style.setProperty("--tilt", puzzle.styles[i].tilt + "deg");
      label.append($("orbit").content.cloneNode(true));
      field.append(label);
    });
    showMode();
    // The initial ResizeObserver callback already lays out the first puzzle.
    if (!firstDraw) SemanticBoard.scatter(field, seed, puzzle.styles);
  }

  function showMode() {
    cancelDrag();
    const saved = progress.get(mode);
    const bridge = mode === "bridge";
    $("mode-name").textContent = modes[mode].name;
    $("hint").textContent = modes[mode].hint;
    game.classList.toggle("bridging", bridge);
    rail.hidden = !bridge;
    slots = saved?.slots ?? Array(modes[mode].size).fill(null);
    result = saved?.result ?? null;
    preview = saved?.preview ?? null;
    render();
  }

  function reset() {
    progress.delete(mode);
    showMode();
  }

  function locked() {
    return !!(result || preview);
  }

  function slot(i, index) {
    const label = makeWord("span", "slot", index);
    label.dataset.slot = i;
    return label;
  }

  function formatDistance(distance) {
    return (distance * 10000).toFixed(0);
  }

  function scoreValue() {
    return preview ? preview.bestValue : result.value;
  }

  // Match the exact score before rounding, using only eligible word pairs.
  function scorePair() {
    if (!locked() || mode === "bridge") return;
    const selected = preview ? preview.best : result.order;
    const value = scoreValue();
    const within = ["nearest", "diameter", "cluster", "disperse"].includes(mode);
    for (const a of selected) {
      for (let b = 0; b < 20; b++) {
        if (a === b || puzzle.distances[a][b] !== value || selected.includes(b) !== within) continue;
        if (mode === "cover" && selected.some(i => puzzle.distances[i][b] < value)) continue;
        return [a, b];
      }
    }
  }

  function drawScoreLine() {
    const canvas = $("score-line");
    const pair = scorePair();
    canvas.hidden = !pair;
    if (!pair) return;

    const box = field.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(box.width * scale);
    canvas.height = Math.round(box.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.translate(-box.left, -box.top);
    const [from, to] = pair.map(i => center(field.children[i]));
    ctx.strokeStyle = "rgba(255, 255, 255, .20)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();

    // Keep only the two endpoint labels clear.
    for (const i of pair) {
      const { left, top, width, height } = field.children[i].getBoundingClientRect();
      const pad = height * .22;
      ctx.clearRect(left + pad, top + pad, width - 2 * pad, height - 2 * pad);
    }
  }

  function link(a, b) {
    const line = make("span", "link");
    if (locked()) {
      const distance = puzzle.distances[a][b];
      line.classList.toggle("longest", distance === scoreValue());
      line.append(make("span", "measure", formatDistance(distance)));
    }
    return line;
  }

  function drawRail(selected) {
    const chain = make("div", "chain");
    chain.append(makeWord("span", "endpoint", 20));
    selected.forEach((index, i) => {
      chain.append(link(i ? selected[i - 1] : 20, index), slot(i, index));
    });
    chain.append(link(selected[4], 21), makeWord("span", "endpoint", 21));
    rail.replaceChildren(chain);
  }

  // Keep the entire bridge on one line. Only reduce the tray type if the
  // measured labels still overflow after the connecting lines have shrunk.
  function fitRail() {
    if (rail.hidden) return;
    rail.style.removeProperty("--word-size");
    const labels = Array.from(rail.querySelectorAll(".word"));
    if (labels.length < 2) return;
    const first = labels[0], last = labels[labels.length - 1];
    const overflow = last.offsetLeft + last.offsetWidth - first.offsetLeft - rail.clientWidth;
    if (overflow <= 1) return;
    const width = labels.reduce((sum, label) => sum + label.offsetWidth, 0);
    const size = parseFloat(getComputedStyle(first).fontSize) / puzzle.styles[20].scale;
    rail.style.setProperty("--word-size", size * (width - overflow - 3) / width + "px");
  }

  function drawStatus() {
    const spec = modes[mode];
    const complete = !slots.includes(null);
    $("submit").hidden = locked() || !complete || mode === "answer";
    $("retry").hidden = !result || !!preview;
    $("compare").hidden = mode === "answer" || result?.rank === 1;
    $("compare").textContent = preview ? "返回" : "查看答案";
    if (mode === "answer" && complete) {
      status.textContent = "距离 " + formatDistance(puzzle.distances[slots[0]][slots[1]]);
      return;
    }
    if (!locked()) {
      status.replaceChildren();
      return;
    }
    const value = scoreValue();
    const rank = preview ? "最优解" :
      "第 " + result.rank.toLocaleString("zh-CN") + " 名 / " + result.total.toLocaleString("zh-CN");
    status.replaceChildren(make("strong", "", rank), make("span", "", spec.metric + " " + formatDistance(value)));
  }

  function render() {
    const selected = preview?.best ?? result?.order ?? slots;
    const bridge = mode === "bridge";
    game.classList.toggle("settled", locked());
    for (const word of field.children) {
      const index = Number(word.dataset.index);
      const chosen = selected.includes(index);
      word.classList.toggle("away", (index >= 20 && mode !== "answer") || (bridge && chosen));
      word.disabled = locked();
      word.tabIndex = bridge ? -1 : 0;
      if (bridge) word.removeAttribute("aria-pressed");
      else word.setAttribute("aria-pressed", chosen);
    }
    if (bridge) {
      drawRail(selected);
      fitRail();
    } else {
      rail.replaceChildren();
    }
    drawScoreLine();
    drawStatus();
  }

  field.addEventListener("click", event => {
    if (mode === "bridge" || locked()) return;
    const word = event.target.closest(".candidate");
    if (!word) return;
    const index = Number(word.dataset.index);
    const position = slots.indexOf(index);
    const free = slots.indexOf(null);
    if (position >= 0) slots[position] = null;
    else if (free >= 0) slots[free] = index;
    else if (slots.length === 1) slots[0] = index;
    else if (mode === "answer") slots = [slots[1], index];
    else return;
    render();
  });

  // Use viewport coordinates so a word can fly between the field and the tray.
  function center(element) {
    const box = element.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }

  function glide(element, from, to) {
    const dx = from.x - to.x, dy = from.y - to.y;
    if (reducedMotion.matches || Math.hypot(dx, dy) < 2) return;
    return element.animate(
      [{ translate: dx + "px " + dy + "px" }, { translate: "0 0" }],
      { duration: 290, easing: "cubic-bezier(.2,.72,.28,1)" }
    );
  }

  function submit() {
    if (drag || locked() || mode === "answer" || slots.includes(null)) return;
    const positions = new Map();
    for (const item of rail.querySelectorAll(".slot")) {
      positions.set(item.dataset.index, center(item));
    }
    result = SemanticScoring.solve(mode, puzzle.distances, slots);
    render();
    if (mode === "bridge") {
      for (const item of rail.querySelectorAll(".slot")) {
        glide(item, positions.get(item.dataset.index), center(item));
      }
    }
  }

  $("submit").addEventListener("click", submit);
  $("retry").addEventListener("click", reset);
  $("compare").addEventListener("click", () => {
    if (drag || mode === "answer") return;
    // Keep the player's slots and any submitted result intact while viewing the solution.
    preview = preview ? null : (result ?? SemanticScoring.solve(mode, puzzle.distances));
    render();
  });

  // Move the label itself. Its original layout box stays reserved so that
  // taking a word never shifts the other words or changes its return point.
  game.addEventListener("pointerdown", event => {
    if (mode !== "bridge" || !event.isPrimary || event.button !== 0 || drag || locked()) return;
    const word = event.target.closest(".word[data-index]");
    if (!word) return;
    for (const motion of word.getAnimations()) motion.cancel();
    drag = {
      id: event.pointerId, source: word, index: Number(word.dataset.index),
      from: Number(word.dataset.slot ?? -1), moving: false,
      startX: event.clientX, startY: event.clientY
    };
    game.setPointerCapture(event.pointerId);
  });

  function dropAt(x, y) {
    const area = tray.getBoundingClientRect();
    if (x < 0 || x > window.innerWidth || y > area.bottom) return null;
    if (y < area.top) return drag.from >= 0 && y >= field.getBoundingClientRect().top ? field : null;
    const direct = document.elementFromPoint(x, y)?.closest(".slot");
    if (direct || drag.from >= 0) return direct;
    const empty = rail.querySelectorAll(".slot:empty");
    let closest = null, distance = Infinity;
    for (const slot of empty) {
      const point = center(slot);
      const gap = Math.hypot(point.x - x, point.y - y);
      if (gap < distance) {
        closest = slot;
        distance = gap;
      }
    }
    return closest;
  }

  game.addEventListener("pointermove", event => {
    if (!drag || drag.id !== event.pointerId) return;
    const x = event.clientX, y = event.clientY;
    const dx = x - drag.startX, dy = y - drag.startY;
    if (!drag.moving) {
      if (Math.hypot(dx, dy) < 5) return;
      drag.moving = true;
      game.classList.add("moving");
      drag.source.classList.add("dragging");
    }
    drag.source.style.translate = dx + "px " + dy + "px";
    drag.target?.classList.remove("target");
    drag.target = dropAt(x, y);
    drag.target?.classList.add("target");
  });

  function cancelDrag() {
    if (!drag) return;
    game.classList.remove("moving");
    drag.source.classList.remove("dragging");
    drag.source.style.removeProperty("translate");
    drag.target?.classList.remove("target");
    drag = null;
  }

  function settleWord(index, origin) {
    const word = game.querySelector('.word:not(.away)[data-index="' + index + '"]');
    glide(word, origin, center(word));
  }

  game.addEventListener("pointerup", event => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moving) return cancelDrag();
    const { source, index, from } = drag;
    const origin = center(source);
    const target = dropAt(event.clientX, event.clientY);
    cancelDrag();
    if (!target) return glide(source, origin, center(source));
    const to = target === field ? -1 : Number(target.dataset.slot);
    const other = to < 0 ? null : slots[to];
    const otherOrigin = other === null ? null : center(target);
    if (from >= 0) slots[from] = other;
    if (to >= 0) slots[to] = index;
    render();
    settleWord(index, origin);
    if (other !== null) settleWord(other, otherOrigin);
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    game.addEventListener(type, event => {
      if (drag?.id === event.pointerId) cancelDrag();
    });
  }

  function menu(open) {
    choices.hidden = !open;
    modeButton.setAttribute("aria-expanded", open);
    if (open) choices.querySelector('[aria-current="true"]').focus();
  }

  for (const [key, spec] of Object.entries(modes)) {
    const option = make("button", "", spec.name);
    option.append(make("small", "", spec.hint));
    option.setAttribute("aria-current", mode === key);
    option.addEventListener("click", () => {
      menu(false);
      modeButton.focus();
      if (key === mode) return;
      choices.querySelector('[aria-current="true"]').setAttribute("aria-current", "false");
      option.setAttribute("aria-current", "true");
      progress.set(mode, { slots, result, preview });
      mode = key;
      showMode();
    });
    choices.append(option);
  }
  modeButton.addEventListener("click", () => menu(choices.hidden));
  $("modes").addEventListener("keydown", event => {
    if (event.key === "Escape") {
      menu(false);
      modeButton.focus();
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    if (choices.hidden) return menu(true);
    const buttons = Array.from(choices.children);
    const i = buttons.indexOf(document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[(i + step + buttons.length) % buttons.length].focus();
  });
  for (const type of ["pointerdown", "focusin"]) {
    document.addEventListener(type, event => {
      if (!choices.hidden && !$("modes").contains(event.target)) menu(false);
    });
  }
  $("instructions").addEventListener("click", () => {
    const spec = modes[mode];
    $("rule-title").textContent = spec.name;
    $("rule").textContent = spec.rule;
    $("operation").textContent = mode === "bridge" ? "拖到底部选中，拖回上方取消。" : "点词选中，再点取消。";
    const scoring = $("scoring");
    scoring.hidden = spec.size === 2;
    scoring.textContent = ["isolated", "disperse", "split"].includes(mode)
      ? "若相同，再比第二短的距离，依此类推。"
      : "若相同，再比第二长的距离，依此类推。";
    $("help").showModal();
    $("help").scrollTop = 0;
  });
  $("help").addEventListener("click", event => {
    const bounds = $("help").getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) $("help").close();
  });

  const lexicon = window.SemanticLexicon;
  if (lexicon?.encoding !== "int8" || lexicon.vectors.length !== lexicon.words.length) {
    modeButton.disabled = seedInput.disabled = $("shuffle").disabled = true;
    status.textContent = "词库加载失败，请确认 lexicon-int8.js 与游戏放在一起。";
    return;
  }
  $("shuffle").addEventListener("click", () => start(randomSeed()));
  seedInput.addEventListener("focus", () => seedInput.select());
  seedInput.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Enter" && parseSeed(seedInput.value) === seed) reset();
    if (event.key === "Escape") showSeed();
    if (event.key === "Enter" || event.key === "Escape") seedInput.blur();
  });
  seedInput.addEventListener("blur", () => {
    const next = parseSeed(seedInput.value.trim());
    if (next !== null && next !== seed) start(next);
    else showSeed();
  });
  function seedFromHash() {
    return parseSeed(location.hash.slice(1)) ?? randomSeed();
  }
  window.addEventListener("hashchange", () => {
    const next = seedFromHash();
    if (next !== seed) start(next);
  });
  start(seedFromHash());
  new ResizeObserver(() => {
    SemanticBoard.scatter(field, seed, puzzle.styles);
    fitRail();
    drawScoreLine();
  }).observe(field);
})();
