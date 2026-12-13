(() => {
  "use strict";

  const N = 20;
  const sizes = {
    bridge: 5, center: 1, isolated: 1, nearest: 2, diameter: 2,
    cluster: 5, disperse: 5, cover: 5, split: 10
  };

  // Every score compares its worst edge first. A negative result favors a.
  function compare(a, b, length = a.length) {
    for (let i = 0; i < length; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
  }

  function bridge(d, group, limit) {
    const path = [...group, N + 1];
    const legs = new Array(path.length);
    let score = limit;
    let order = null;

    function extend(depth, from) {
      const last = depth === group.length;
      const end = last ? path.length : group.length;
      for (let j = depth; j < end; j++) {
        const to = path[j];
        const distance = d[from][to];
        if (score && distance > score[0]) continue;

        // Inserting more edges can only worsen a descending score prefix.
        let pos = depth;
        while (pos > 0 && legs[pos - 1] < distance) {
          legs[pos] = legs[pos - 1];
          pos--;
        }
        legs[pos] = distance;
        const cmp = score ? compare(legs, score, depth + 1) : -1;
        if (last) {
          if (cmp < 0) {
            score = legs.slice();
            order = path.slice(0, depth);
          }
        } else if (cmp <= 0) {
          path[j] = path[depth];
          path[depth] = to;
          extend(depth + 1, to);
          path[depth] = path[j];
          path[j] = to;
        }
        for (let i = pos; i < depth; i++) legs[i] = legs[i + 1];
      }
    }

    extend(0, N);
    return order ? { order, score } : null;
  }

  function maskOf(group) {
    let mask = 0;
    for (const i of group) mask |= 1 << i;
    return mask;
  }

  // A cut with fewer crossings at the first differing distance wins.
  // Group equal distances so index order never breaks a tie.
  function cuts(d) {
    const edges = [];
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        edges.push({ distance: d[i][j], pair: (1 << i) | (1 << j) });
      }
    }
    edges.sort((a, b) => a.distance - b.distance);

    function crosses(mask, pair) {
      const side = mask & pair;
      return side !== 0 && side !== pair;
    }

    function compareCuts(a, b) {
      let i = 0;
      while (i < edges.length) {
        const distance = edges[i].distance;
        let difference = 0;
        do {
          const pair = edges[i++].pair;
          if (crosses(a, pair)) difference++;
          if (crosses(b, pair)) difference--;
        } while (i < edges.length && edges[i].distance === distance);
        if (difference) return difference;
      }
      return 0;
    }

    return {
      compare: compareCuts,
      value: mask => edges.find(edge => crosses(mask, edge.pair)).distance
    };
  }

  function solve(mode, distances, selection) {
    const size = sizes[mode];
    const cut = mode === "split" ? cuts(distances) : null;
    // Negating the maximizing modes gives the same worst-first, minimize rule.
    const sign = ["isolated", "diameter", "disperse"].includes(mode) ? -1 : 1;
    const compareScores = cut ? cut.compare : compare;
    const valueOf = cut ? cut.value : score => sign * score[0];

    function evaluate(group, limit) {
      if (mode === "bridge") return bridge(distances, group, limit);
      if (cut) return { order: group, score: maskOf(group) };

      const score = [];
      if (size === 1) {
        const i = group[0];
        for (let j = 0; j < N; j++) {
          if (i !== j) score.push(sign * distances[i][j]);
        }
      } else if (mode === "cover") {
        const mask = maskOf(group);
        for (let i = 0; i < N; i++) {
          if (mask & (1 << i)) continue;
          let nearest = Infinity;
          for (const j of group) nearest = Math.min(nearest, distances[i][j]);
          if (limit && nearest > limit[0]) return null;
          score.push(nearest);
        }
      } else {
        for (let i = 0; i < size; i++) {
          for (let j = i + 1; j < size; j++) {
            const a = group[i], b = group[j];
            const cost = sign * distances[Math.min(a, b)][Math.max(a, b)];
            if (limit && cost > limit[0]) return null;
            score.push(cost);
          }
        }
      }
      score.sort((a, b) => b - a);
      return { order: group, score };
    }

    const player = selection === undefined ? null : evaluate(selection.slice());
    let best = player;
    let rank = 1, total = 0;
    const group = new Array(size);
    function enumerate(depth, start) {
      if (depth === size) {
        total++;
        // Ranking needs every group better than the player, even after finding a new best.
        const result = evaluate(group, (player ?? best)?.score);
        if (!result) return;
        if (player) {
          if (compareScores(result.score, player.score) >= 0) return;
          rank++;
        }
        if (!best || compareScores(result.score, best.score) < 0) {
          best = { order: result.order.slice(), score: result.score };
        }
        return;
      }
      for (let i = start; i <= N - (size - depth); i++) {
        group[depth] = i;
        enumerate(depth + 1, i + 1);
      }
    }

    // Only the side containing candidate 0 represents each unordered split.
    if (cut) group[0] = 0;
    enumerate(cut ? 1 : 0, cut ? 1 : 0);

    const bestValue = valueOf(best.score);
    if (!player) return { best: best.order, bestValue };
    return {
      order: player.order, rank, total, best: best.order,
      value: valueOf(player.score), bestValue
    };
  }

  window.SemanticScoring = { solve };
})();
