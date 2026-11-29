/* Spatial viewer. The model projection and its image sprites are built offline. */
(() => {
  'use strict';

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const paper = '#eeeeee', ink = '#252525', connectionColor = '#777777';

  window.createFlowerMap = function createFlowerMap({
    canvas, stage, tooltip, flowers, layout, onSelect, onHover, onView
  }) {
    const { crops, sprites } = flowers;
    const { cols, rows, cells } = layout;
    if (cells.length !== crops.length || !layout.ids.every((id, i) => id === crops[i].id)) {
      throw new Error('Порядок вырезок и координат карты различается.');
    }
    const ctx = canvas.getContext('2d');
    const classNames = new Map(flowers.classes.map(c => [c.id, c.name]));
    const bouquetMembers = new Map();
    const grid = new Int32Array(cols * rows).fill(-1);
    cells.forEach(([x, y], i) => {
      if (x < 0 || y < 0 || x >= cols || y >= rows || grid[y * cols + x] !== -1) {
        throw new Error('Обнаружена некорректная ячейка карты.');
      }
      grid[y * cols + x] = i;
      const id = crops[i].bouquet;
      if (!bouquetMembers.has(id)) bouquetMembers.set(id, []);
      bouquetMembers.get(id).push(i);
    });

    let w = 0, h = 0, baseSize = 1, zoom = 1, maxZoom = 16;
    let cx = cols / 2, cy = rows / 2, frameId = 0;
    let selected = -1, hover = -1, activeCount = crops.length, links = 'bouquet';
    let allowed = new Uint8Array(crops.length).fill(1);
    let levels = new Map(), shown = new Map(), labelHits = [], lastView = null;
    const highRes = new Map(), pointers = new Map(), sheets = [];
    let drag = null, pinch = null, gestureMoved = false;
    let lastTouch = null;
    const classLabels = makeClassLabels();
    const tile = () => baseSize * zoom;
    const origin = () => [w / 2 - cx * tile(), h / 2 - cy * tile()];
    const schedule = () => {
      if (!frameId) frameId = requestAnimationFrame(draw);
    };
    for (const path of sprites.files) {
      const img = new Image();
      img.onload = schedule;
      img.onerror = schedule;
      img.src = path;
      sheets.push(img);
    }

    function makeClassLabels() {
      // Each label describes its local majority. Color alone never determines a label.
      const bw = 11, bh = 10, bins = new Map();
      cells.forEach(([x, y], i) => {
        const key = Math.floor(x / bw) + ',' + Math.floor(y / bh);
        if (!bins.has(key)) bins.set(key, new Map());
        const classes = bins.get(key), name = crops[i].cls;
        if (!classes.has(name)) classes.set(name, { name, x: 0, y: 0, n: 0 });
        const c = classes.get(name);
        c.n++; c.x += x + .5; c.y += y + .5;
      });
      const result = [];
      for (const classes of bins.values()) {
        const values = [...classes.values()].sort((a, b) => b.n - a.n);
        const c = values[0], total = values.reduce((sum, item) => sum + item.n, 0);
        if (c.n >= 6 && c.n >= total * .32) {
          result.push({ x: c.x / c.n, y: c.y / c.n, name: c.name, score: c.n * c.n / total });
        }
      }
      return result.sort((a, b) => b.score - a.score);
    }

    function getLevel(stride) {
      if (levels.has(stride)) return levels.get(stride);
      const clusters = new Map();
      cells.forEach(([x, y], index) => {
        const col = Math.floor(x / stride), row = Math.floor(y / stride);
        const key = row * cols + col;
        let group = clusters.get(key);
        if (!group) {
          group = { col, row, index: -1, dist: Infinity, count: 0 };
          clusters.set(key, group);
        }
        if (!allowed[index]) return;
        group.count++;
        const dist = (x + .5 - Math.min(cols, (col + .5) * stride)) ** 2
                   + (y + .5 - Math.min(rows, (row + .5) * stride)) ** 2;
        if (dist < group.dist) { group.dist = dist; group.index = index; }
      });
      levels.set(stride, clusters);
      return clusters;
    }

    function selectLinks() {
      if (selected < 0 || !allowed[selected] || links === 'none') return [];
      const source = links === 'neighbors' ? layout.neighbors[selected] : bouquetMembers.get(crops[selected].bouquet);
      return (source || []).filter(i => i !== selected && allowed[i]).slice(0, 7);
    }

    function detailedImage(index) {
      if (highRes.has(index)) return highRes.get(index);
      const img = new Image();
      img.decoding = 'async'; img.onload = schedule;
      img.src = crops[index].image;
      highRes.set(index, img);
      if (highRes.size > 144) highRes.delete(highRes.keys().next().value);
      return img;
    }

    function drawPhoto(index, rect, gap) {
      const x = rect.x + gap, y = rect.y + gap;
      const width = rect.width - 2 * gap, height = rect.height - 2 * gap;
      if (width <= 0 || height <= 0) return;
      const capacity = sprites.columns * sprites.rowsPerSheet;
      const sheet = sheets[Math.floor(index / capacity)];
      const local = index % capacity, size = sprites.size;
      const large = Math.min(width, height) > size * 1.05 ? detailedImage(index) : null;
      if (large && large.complete && large.naturalWidth) {
        const ratio = Math.min(width / large.naturalWidth, height / large.naturalHeight);
        const iw = ratio * large.naturalWidth, ih = ratio * large.naturalHeight;
        ctx.fillStyle = '#e0e0e0'; ctx.fillRect(x, y, width, height);
        ctx.drawImage(large, x + (width - iw) / 2, y + (height - ih) / 2, iw, ih);
      } else if (sheet && sheet.complete && sheet.naturalWidth) {
        const side = Math.min(width, height);
        ctx.drawImage(sheet, local % sprites.columns * size, Math.floor(local / sprites.columns) * size,
          size, size, x + (width - side) / 2, y + (height - side) / 2, side, side);
      } else {
        ctx.fillStyle = '#ddd'; ctx.fillRect(x, y, width, height);
      }
    }

    function labels(ox, oy, s) {
      labelHits = [];
      if (activeCount !== crops.length || zoom > 2.5 || w < 270) return;
      const seen = new Set(), occupied = [];
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      const limit = Math.min(6, Math.max(2, Math.floor(w / 135)));
      for (const group of classLabels) {
        if (seen.has(group.name)) continue;
        const txt = classNames.get(group.name);
        if (!txt) continue;
        const gx = ox + group.x * s, gy = oy + group.y * s;
        let anchor = null, near = 7 * s;
        for (const photo of shown.values()) {
          if (crops[photo.index].cls !== group.name) continue;
          const distance = Math.hypot(photo.x + photo.width / 2 - gx, photo.y + photo.height / 2 - gy);
          if (distance < near) { anchor = photo; near = distance; }
        }
        if (!anchor) continue;
        const tw = ctx.measureText(txt).width + 12;
        const x = Math.round(anchor.x + anchor.width / 2 - tw / 2), y = Math.round(anchor.y + anchor.height - 5);
        if (x < 10 || y < 12 || x + tw > w - 10 || y + 19 > h - 14) continue;
        if (selected >= 0) {
          const ax = ox + (cells[selected][0] + .5) * s, ay = oy + (cells[selected][1] + .5) * s;
          if (ax > x - 25 && ax < x + tw + 25 && ay > y - 22 && ay < y + 41) continue;
        }
        if (occupied.some(([xx, yy, ww]) => x < xx + ww + 25 && x + tw > xx - 25 && Math.abs(y - yy) < 37)) continue;
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.fillRect(x, y, tw, 19);
        ctx.fillStyle = ink;
        ctx.fillText(txt, x + 6, y + 9.7);
        labelHits.push({ x, y, w: tw, h: 19, anchor });
        occupied.push([x, y, tw]); seen.add(group.name);
        if (seen.size >= limit) break;
      }
    }

    function ring(rect, color, weight) {
      if (!rect) return;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = weight + 2;
      ctx.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);
      ctx.strokeStyle = color; ctx.lineWidth = weight;
      ctx.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);
    }

    function connections(from, targets) {
      if (!from) return;
      const center = rect => [rect.x + rect.width / 2, rect.y + rect.height / 2];
      const [x, y] = center(from);
      for (const target of targets) {
        const [a, b] = center(target);
        // Connect edges of the two pictures to keep their centers legible.
        const dx = a - x, dy = b - y;
        const f = .48 / Math.max(Math.abs(dx) / from.width, Math.abs(dy) / from.height, .01);
        const g = .48 / Math.max(Math.abs(dx) / target.width, Math.abs(dy) / target.height, .01);
        if (f + g >= .98) continue;
        ctx.beginPath();
        ctx.moveTo(x + dx * f, y + dy * f);
        ctx.lineTo(a - dx * g, b - dy * g);
        ctx.setLineDash([]); ctx.strokeStyle = 'rgba(255,255,255,.84)'; ctx.lineWidth = 3; ctx.stroke();
        ctx.setLineDash([4, 3]); ctx.strokeStyle = connectionColor; ctx.lineWidth = 1; ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    function draw() {
      frameId = 0;
      if (!w || !h) return;
      const dpr = canvas.width / w;
      ctx.setTransform(dpr, 0, 0, canvas.height / h, 0, 0);
      ctx.fillStyle = paper; ctx.fillRect(0, 0, w, h);
      const [ox, oy] = origin(), s = tile();
      let stride = 1;
      while (stride * s < 24 && stride < 16) stride *= 2;
      const indicated = selectLinks();
      const priority = new Map();
      const groupKey = i => Math.floor(cells[i][1] / stride) * cols + Math.floor(cells[i][0] / stride);
      for (const i of indicated) if (!priority.has(groupKey(i))) priority.set(groupKey(i), i);
      if (selected >= 0 && allowed[selected]) priority.set(groupKey(selected), selected);
      shown = new Map();
      const byIndex = new Map();
      let visible = 0;
      for (const [key, group] of getLevel(stride)) {
        const x = Math.round(ox + s * stride * group.col), y = Math.round(oy + s * stride * group.row);
        const right = Math.round(ox + s * Math.min(cols, stride * (group.col + 1)));
        const bottom = Math.round(oy + s * Math.min(rows, stride * (group.row + 1)));
        const width = right - x, height = bottom - y;
        if (right <= 0 || x >= w || bottom <= 0 || y >= h || width <= 1 || height <= 1) continue;
        if (!group.count) {
          ctx.fillStyle = '#c9c9c9'; ctx.fillRect(x + width / 2 - 1, y + height / 2 - 1, 2, 2);
          continue;
        }
        const index = priority.get(key) ?? group.index;
        const rect = { x, y, width, height, index, count: group.count };
        drawPhoto(index, rect, width < 27 ? .6 : 1);
        if (x >= 0 && y >= 0 && right <= w && bottom <= h) {
          visible += group.count;
        } else {
          for (let iy = group.row * stride; iy < Math.min(rows, (group.row + 1) * stride); iy++) {
            const py = oy + (iy + .5) * s;
            if (py < 0 || py >= h) continue;
            for (let ix = group.col * stride; ix < Math.min(cols, (group.col + 1) * stride); ix++) {
              const px = ox + (ix + .5) * s, i = grid[iy * cols + ix];
              if (px >= 0 && px < w && i >= 0 && allowed[i]) visible++;
            }
          }
        }
        shown.set(key, rect); byIndex.set(index, rect);
      }
      labels(ox, oy, s);
      const targets = indicated.map(i => byIndex.get(i)).filter(Boolean);
      connections(byIndex.get(selected), targets);
      for (const rect of targets) ring(rect, '#888888', 1);
      ring(byIndex.get(selected), ink, 2.8);
      if (hover !== selected) ring(byIndex.get(hover), '#555555', 1.8);
      const view = { zoom, percent: Math.round(zoom * 100), level: stride,
        visible, displayed: shown.size, total: activeCount, canZoomIn: zoom < maxZoom - .001,
        canZoomOut: zoom > 1.001, connectedCount: targets.length };
      // Renders requested by loading image tiles need not refresh the surrounding interface.
      if (!lastView || Object.keys(view).some(k => lastView[k] !== view[k])) {
        lastView = view; if (onView) onView({...view});
      }
    }

    function clampCenter() {
      const s = tile();
      const margin = Math.min(18, w * .045, h * .045);
      const halfX = Math.max(0, (w / 2 - margin) / s), halfY = Math.max(0, (h / 2 - margin) / s);
      cx = halfX >= cols / 2 ? cols / 2 : clamp(cx, halfX, cols - halfX);
      cy = halfY >= rows / 2 ? rows / 2 : clamp(cy, halfY, rows - halfY);
    }

    function resize() {
      const box = canvas.getBoundingClientRect();
      w = box.width; h = box.height;
      if (!w || !h) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      const pad = Math.min(18, w * .045, h * .045);
      baseSize = Math.min((w - pad * 2) / cols, (h - pad * 2) / rows);
      maxZoom = Math.max(4, 162 / baseSize);
      zoom = clamp(zoom, 1, maxZoom); clampCenter(); schedule();
    }

    function clearHover() {
      if (hover !== -1) {
        hover = -1; if (onHover) onHover(null); schedule();
      }
      if (tooltip) tooltip.hidden = true;
    }

    function zoomAt(next, x, y) {
      next = clamp(next, 1, maxZoom);
      if (!w || next === zoom) return;
      const wx = cx + (x - w / 2) / tile(), wy = cy + (y - h / 2) / tile();
      zoom = next; cx = wx - (x - w / 2) / tile(); cy = wy - (y - h / 2) / tile();
      clearHover(); clampCenter(); schedule();
    }

    function focus(i) {
      if (!crops[i]) return;
      zoom = clamp(Math.max(zoom, 72 / baseSize), 1, maxZoom);
      cx = cells[i][0] + .5; cy = cells[i][1] + .5;
      clearHover(); clampCenter(); schedule();
    }

    function home() {
      zoom = 1; cx = cols / 2; cy = rows / 2;
      clearHover(); schedule();
    }

    function select(index, options = {}) {
      selected = Number.isInteger(index) && crops[index] ? index : -1;
      if (options && options.focus && selected >= 0) focus(selected);
      else schedule();
    }

    function pick(index) {
      if (index < 0 || !allowed[index]) return;
      select(index); if (onSelect) onSelect(index);
    }

    function hit(x, y) {
      if (!lastView) return null;
      const label = labelHits.find(r => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
      if (label) return label.anchor;
      const [ox, oy] = origin(), cellSize = tile() * lastView.level;
      const col = Math.floor((x - ox) / cellSize), row = Math.floor((y - oy) / cellSize);
      if (col < 0 || row < 0 || x < 0 || y < 0 || x >= w || y >= h) return null;
      const rect = shown.get(row * cols + col);
      if (!rect || x >= rect.x + rect.width || y >= rect.y + rect.height) return null;
      return rect;
    }

    function showHover(x, y) {
      const item = hit(x, y);
      if (!item) { clearHover(); canvas.style.cursor = 'grab'; return; }
      const index = item.index, changed = hover !== index;
      if (changed) { hover = index; if (onHover) onHover(index); schedule(); }
      canvas.style.cursor = 'pointer';
      if (!tooltip) return;
      if (changed || tooltip.hidden) {
        const pic = new Image(); pic.src = crops[index].image; pic.alt = '';
        const desc = document.createElement('span'), name = document.createElement('strong');
        name.textContent = classNames.get(crops[index].cls) || crops[index].cls;
        const detail = document.createElement('small');
        detail.textContent = item.count > 1 ? 'Изображений в ячейке — ' + item.count : 'Рассмотреть вырезку';
        desc.append(name, detail); tooltip.replaceChildren(pic, desc); tooltip.hidden = false;
      }
      const stageRect = stage.getBoundingClientRect(), canvasRect = canvas.getBoundingClientRect();
      let left = x + 14, top = y + 14;
      if (left + tooltip.offsetWidth > w - 4) left = x - tooltip.offsetWidth - 10;
      if (top + tooltip.offsetHeight > h - 4) top = y - tooltip.offsetHeight - 10;
      tooltip.style.left = Math.max(3, left + canvasRect.left - stageRect.left) + 'px';
      tooltip.style.top = Math.max(3, top + canvasRect.top - stageRect.top) + 'px';
    }

    const localPoint = e => {
      const rect = canvas.getBoundingClientRect();
      return {x: e.clientX - rect.left, y: e.clientY - rect.top};
    };
    const midpoint = (a, b) => ({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    function pointerDown(e) {
      if (e.button !== 0) return;
      const p = localPoint(e);
      pointers.set(e.pointerId, p); clearHover(); canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 1) {
        drag = {p, cx, cy}; gestureMoved = false; canvas.style.cursor = 'grabbing';
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()], mid = midpoint(a, b);
        pinch = {dist: Math.max(1, distance(a, b)), zoom,
          x: cx + (mid.x - w / 2) / tile(), y: cy + (mid.y - h / 2) / tile()};
        gestureMoved = true;
      }
    }

    function pointerMove(e) {
      const p = localPoint(e);
      if (!pointers.has(e.pointerId)) {
        if (e.pointerType !== 'touch') showHover(p.x, p.y);
        return;
      }
      pointers.set(e.pointerId, p);
      if (pointers.size >= 2 && pinch) {
        const [a, b] = [...pointers.values()], mid = midpoint(a, b);
        zoom = clamp(pinch.zoom * distance(a, b) / pinch.dist, 1, maxZoom);
        cx = pinch.x - (mid.x - w / 2) / tile(); cy = pinch.y - (mid.y - h / 2) / tile();
      } else if (drag) {
        if (!gestureMoved && distance(drag.p, p) <= 4) return;
        gestureMoved = true; cx = drag.cx - (p.x - drag.p.x) / tile(); cy = drag.cy - (p.y - drag.p.y) / tile();
      }
      clampCenter(); schedule();
    }

    function pointerUp(e) {
      if (!pointers.has(e.pointerId)) return;
      const p = localPoint(e), item = hit(p.x, p.y);
      const tap = e.type === 'pointerup' && !gestureMoved && drag && distance(drag.p, p) <= 4;
      pointers.delete(e.pointerId);
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      if (pointers.size === 1) drag = {p: [...pointers.values()][0], cx, cy};
      else drag = null;
      if (pointers.size < 2) pinch = null;
      if (!pointers.size) canvas.style.cursor = item ? 'pointer' : 'grab';
      if (tap && item) {
        pick(item.index);
        if (e.pointerType === 'touch') {
          const now = performance.now();
          if (lastTouch && now - lastTouch.time < 330 && distance(p, lastTouch.p) < 24) {
            zoomAt(zoom * 2, p.x, p.y); lastTouch = null;
          } else lastTouch = {p, time: now};
        }
      }
    }

    function keyDown(e) {
      const arrowDelta = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
      if (e.key in arrowDelta) {
        const [dx, dy] = arrowDelta[e.key];
        let from = selected >= 0 && allowed[selected] ? selected : -1;
        if (from < 0 && shown.size) from = [...shown.values()].reduce((best, r) =>
          Math.hypot(r.x + r.width / 2 - w / 2, r.y + r.height / 2 - h / 2)
            < Math.hypot(best.x + best.width / 2 - w / 2, best.y + best.height / 2 - h / 2) ? r : best).index;
        if (from >= 0) {
          const [x, y] = cells[from]; let best = from, score = Infinity;
          cells.forEach(([u, v], i) => {
            if (!allowed[i]) return;
            const ahead = (u - x) * dx + (v - y) * dy;
            if (ahead <= 0) return;
            const cost = ahead + 2.5 * Math.abs((u - x) * dy - (v - y) * dx);
            if (cost < score) { score = cost; best = i; }
          });
          pick(best); focus(best);
        }
      } else if (['+', '=', '-'].includes(e.key)) zoomAt(zoom * (e.key === '-' ? .7 : 1.45), w / 2, h / 2);
      else if (e.key === 'Home') home();
      else if (e.key === 'Enter' && selected >= 0) pick(selected);
      else return;
      e.preventDefault();
    }

    canvas.addEventListener('pointerdown', pointerDown);
    canvas.addEventListener('pointermove', pointerMove);
    canvas.addEventListener('pointerup', pointerUp);
    canvas.addEventListener('pointercancel', pointerUp);
    canvas.addEventListener('pointerleave', () => { if (!pointers.size) clearHover(); });
    canvas.addEventListener('dblclick', e => { const p = localPoint(e); zoomAt(zoom * 2, p.x, p.y); });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const p = localPoint(e), units = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? h : 1);
      zoomAt(zoom * Math.exp(-clamp(e.deltaY * units, -330, 330) * .0028), p.x, p.y);
    }, {passive: false});
    canvas.addEventListener('keydown', keyDown);
    if (!canvas.getAttribute('aria-label')) canvas.setAttribute('aria-label',
      'Карта фотографий цветов. Колесо или клавиши плюс и минус изменяют масштаб. Стрелки выбирают вырезку, Home возвращает обзор.');
    const observer = new ResizeObserver(resize);
    observer.observe(canvas); resize();

    return {
      setFilter(indices) {
        if (indices == null) { allowed.fill(1); activeCount = crops.length; }
        else {
          allowed = new Uint8Array(crops.length);
          for (const i of indices) if (Number.isInteger(i) && i >= 0 && i < crops.length) allowed[i] = 1;
          activeCount = allowed.reduce((n, flag) => n + flag, 0);
        }
        if (selected >= 0 && !allowed[selected]) selected = -1;
        clearHover(); levels.clear(); schedule();
      },
      select, focus, home, resize,
      zoomBy(factor) { if (factor > 0) zoomAt(zoom * factor, w / 2, h / 2); },
      setConnections(mode) {
        if (!['none', 'bouquet', 'neighbors'].includes(mode)) return;
        links = mode; schedule();
      },
      getState() { return {...lastView, selected, mode: links, center: [cx, cy]}; }
    };
  };
})();
