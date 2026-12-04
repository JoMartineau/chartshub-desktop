const WIDTH = 1280;
const HEIGHT = 720;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const LANE_COLORS = ['#00d157', '#ed3343', '#ffe350', '#428dff', '#ff9638', '#a970ff'];
const COLOR_VISION = {
  protanopia: [.152286, 1.052583, -.204868, .114503, .786281, .099216, -.003882, -.048116, 1.051998],
  deuteranopia: [.367322, .860646, -.227968, .280085, .672501, .047413, -.011820, .042940, .968881],
  tritanopia: [1.255528, -.076749, -.178779, -.078411, .930809, .147602, .004733, .691367, .303900]
};

/** Animated visual sample. Its scores, notes and event buttons are preview data. */
export class GameEditorPreview {
  constructor({ canvas, onSelect, onTransform }) {
    this.canvas = canvas;
    this.context = canvas.getContext?.('2d') || null;
    this.onSelect = onSelect;
    this.onTransform = onTransform;
    this.draft = null;
    this.selected = 'highway';
    this.instrument = 'guitar';
    this.running = true;
    this.inView = true;
    this.disposed = false;
    this.frame = null;
    this.elapsed = 0;
    this.previousTime = null;
    this.lastPaint = 0;
    this.hitRegions = [];
    this.drag = null;
    this.event = null;
    this.images = new Map();
    this.fonts = new Map();
    this.assets = new Map();
    this.abort = new AbortController();
    this.window = canvas.ownerDocument.defaultView;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    const listen = (name, action) => canvas.addEventListener(name, action, { signal: this.abort.signal });
    listen('pointerdown', event => this.pointerDown(event));
    listen('pointermove', event => this.pointerMove(event));
    listen('pointerup', event => this.pointerUp(event));
    listen('pointercancel', () => { this.drag = null; this.draw(); });
    listen('keydown', event => this.keyDown(event));
    canvas.ownerDocument.addEventListener('visibilitychange', () => this.schedule(), { signal: this.abort.signal });
    if (this.window?.IntersectionObserver) {
      this.observer = new this.window.IntersectionObserver(entries => {
        this.inView = entries[0]?.isIntersecting !== false;
        this.schedule();
      });
      this.observer.observe(canvas);
    }
    this.schedule();
  }

  update(draft, selected) {
    this.draft = draft;
    this.selected = selected || this.selected;
    this.loadReferencedAssets();
    this.draw();
  }

  setAssets(assets) {
    this.assets = new Map((assets || []).filter(asset => /^[a-f0-9]{64}$/.test(asset.id)).map(asset => [asset.id, asset]));
    this.loadReferencedAssets();
  }

  loadReferencedAssets() {
    const elements = Object.values(this.draft?.elements || {});
    const imageIds = new Set(elements.map(element => element.assetId).filter(id => this.assets.get(id)?.kind === 'image'));
    for (const [id, entry] of this.images) {
      if (!imageIds.has(id)) { entry.onload = null; entry.src = ''; this.images.delete(id); }
    }
    for (const id of imageIds) {
      if (this.images.has(id)) continue;
      const image = this.canvas.ownerDocument.createElement('img');
      image.onload = () => { if (!this.disposed) this.draw(); };
      this.images.set(id, image);
      image.src = '/game-editor-assets/' + id;
    }
    if (!this.window?.FontFace) return;
    for (const id of new Set(elements.map(element => element.fontAssetId).filter(id => this.assets.get(id)?.kind === 'font'))) {
      if (this.fonts.has(id)) continue;
      const family = 'game-editor-' + id.slice(0, 16);
      const face = new this.window.FontFace(family, 'url(/game-editor-assets/' + id + ')');
      this.fonts.set(id, { face, family, ready: false });
      void face.load().then(() => {
        if (this.disposed || !this.fonts.has(id)) return;
        this.canvas.ownerDocument.fonts.add(face);
        this.fonts.get(id).ready = true;
        this.draw();
      }).catch(() => {});
    }
  }

  image(element) {
    const image = this.images.get(element.assetId);
    return image?.complete && image.naturalWidth > 0 ? image : null;
  }

  supports(property) {
    const [section, key, field] = property.split('.');
    if (section === 'effects') return ['bloom', 'shake', 'beatPulse'].includes(key);
    if (section === 'events') return ['effect', 'durationMs', 'intensity', 'color'].includes(field);
    if (section === 'accessibility') return ['colorVision', 'reduceMotion'].includes(key);
    if (section !== 'elements') return false;
    const common = ['visible', 'color', 'secondaryColor', 'backgroundColor', 'opacity', 'contentOpacity', 'backgroundOpacity', 'x', 'y', 'width', 'height', 'scale', 'rotation'];
    const glyph = ['note', 'fret', 'drum'].includes(key);
    if (key === 'menu') return false;
    if (key === 'background' && field === 'secondaryColor') return false;
    if (glyph && field === 'color') return false; // These objects use their per-lane palette.
    if (common.includes(field)) return true;
    if (glyph) return ['laneColors', 'glow', 'shape', 'depth', 'roundness', 'assetId'].includes(field);
    if (key === 'highway' || key === 'background') return field === 'assetId';
    if (key === 'hud' || key === 'text') return ['roundness', 'fontSize', 'fontFamily', 'fontAssetId', 'glow'].includes(field);
    return false;
  }

  glyphPath(width, height, item) {
    const ctx = this.context;
    ctx.beginPath();
    if (item.shape === 'square') ctx.roundRect(-width, -height, width * 2, height * 2, Math.min(width, height) * (item.roundness ?? .4));
    else if (item.shape === 'gem') {
      ctx.moveTo(0, -height * 1.5); ctx.lineTo(width, 0); ctx.lineTo(0, height * 1.5); ctx.lineTo(-width, 0); ctx.closePath();
    } else ctx.ellipse(0, 0, width, item.shape === 'flat' ? Math.max(2, height * .4) : height, 0, 0, Math.PI * 2);
  }

  drawGlyph(item, { x, y, width, height, color, type = 0, ring = false, rotation = 0 }) {
    const ctx = this.context;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(((item.rotation ?? 0) + rotation) * Math.PI / 180);
    ctx.globalAlpha = (item.opacity ?? 1) * (item.backgroundOpacity ?? 0);
    ctx.fillStyle = this.color(item.backgroundColor, '#0b1322');
    ctx.fillRect(-width - 4, -height - 4, width * 2 + 8, height * 2 + 8);
    ctx.globalAlpha = (item.opacity ?? 1) * (item.contentOpacity ?? 1);
    ctx.shadowColor = this.color(color);
    ctx.shadowBlur = Math.min(24, (item.glow ?? 0) * 12 + (this.draft.effects?.bloom ?? 0) * 5);
    const depth = item.shape === 'flat' ? 0 : item.depth ?? .5;
    if (depth > 0) {
      ctx.save(); ctx.translate(0, height * depth * .65);
      ctx.fillStyle = '#05070c'; this.glyphPath(width, height, item); ctx.fill(); ctx.restore();
    }
    this.glyphPath(width, height, item);
    ctx.fillStyle = this.color(ring ? item.backgroundColor : color, '#10151d');
    ctx.strokeStyle = this.color(ring ? color : item.secondaryColor || '#ffffff');
    ctx.lineWidth = ring ? 3 : 1.5;
    ctx.fill(); ctx.stroke();
    if (ring) {
      ctx.save(); ctx.globalAlpha *= .7; ctx.strokeStyle = this.color(item.secondaryColor); ctx.lineWidth = 1;
      this.glyphPath(width * .84, height * .72, item); ctx.stroke(); ctx.restore();
    }
    const image = this.image(item);
    if (image) {
      ctx.save(); this.glyphPath(width, height, item); ctx.clip();
      ctx.drawImage(image, -width, -height, width * 2, height * 2); ctx.restore();
    }
    if (depth > 0 && !ring) {
      ctx.save(); ctx.globalAlpha *= depth * .4; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(0, -height * .35, width * .65, Math.max(1, height * .25), 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    if (type === 1 || type === 2) {
      ctx.fillStyle = type === 1 ? '#f5fbff' : '#171b25';
      ctx.beginPath(); ctx.ellipse(0, -height * .1, width * .37, height * .65, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  setRunning(enabled) {
    this.running = enabled;
    this.previousTime = null;
    this.schedule();
  }

  setInstrument(value) {
    this.instrument = value;
    this.draw();
  }

  trigger(name) {
    const reaction = this.draft?.events?.[name];
    this.event = { name, started: this.elapsed, duration: (reaction?.durationMs ?? 450) / 1000 };
    this.draw();
  }

  schedule() {
    if (this.frame !== null) this.window?.cancelAnimationFrame?.(this.frame);
    this.frame = null;
    if (this.disposed || !this.running || !this.inView || this.canvas.ownerDocument.hidden || !this.context) return;
    this.frame = this.window?.requestAnimationFrame?.(time => this.animate(time)) ?? null;
  }

  animate(time) {
    this.frame = null;
    if (this.disposed || !this.running || !this.inView || this.canvas.ownerDocument.hidden) return;
    if (this.previousTime !== null) this.elapsed += Math.min(.1, (time - this.previousTime) / 1000);
    this.previousTime = time;
    if (time - this.lastPaint >= 1000 / 30) {
      this.lastPaint = time;
      this.draw();
    }
    this.frame = this.window?.requestAnimationFrame?.(next => this.animate(next)) ?? null;
  }

  element(key) {
    return this.drag?.key === key ? { ...this.draft?.elements?.[key], ...this.drag.patch } : this.draft?.elements?.[key] || {};
  }

  color(value, fallback = '#ffffff') {
    const source = /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
    const matrix = COLOR_VISION[this.draft?.accessibility?.colorVision];
    if (!matrix) return source;
    const channels = [1, 3, 5].map(index => parseInt(source.slice(index, index + 2), 16));
    return '#' + [0, 3, 6].map(offset => Math.round(clamp(matrix[offset] * channels[0] + matrix[offset + 1] * channels[1] + matrix[offset + 2] * channels[2], 0, 255)).toString(16).padStart(2, '0')).join('');
  }

  polygon(points, color, stroke, width = 1) {
    const ctx = this.context;
    ctx.beginPath();
    points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = this.color(color);
    ctx.fill();
    if (stroke) { ctx.strokeStyle = this.color(stroke); ctx.lineWidth = width; ctx.stroke(); }
  }

  draw() {
    if (!this.context || !this.draft || this.disposed) return;
    const ctx = this.context;
    const bg = this.element('background');
    const highway = this.element('highway');
    const note = this.element(this.instrument === 'drums' ? 'drum' : 'note');
    const fret = this.element('fret');
    const reduced = this.draft.accessibility?.reduceMotion === true;
    const eventProgress = this.event ? clamp((this.elapsed - this.event.started) / this.event.duration, 0, 1) : 1;
    const starPower = this.event?.name === 'starPower' && eventProgress < 1;
    const accent = starPower ? '#72eaff' : highway.secondaryColor || '#4da6b0';
    this.hitRegions = [];
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#070b11';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    if (bg.visible !== false) {
      const width = WIDTH * (bg.width ?? 1) * (bg.scale ?? 1), height = HEIGHT * (bg.height ?? 1) * (bg.scale ?? 1);
      ctx.save(); ctx.translate(WIDTH * (bg.x ?? 0) + width / 2, HEIGHT * (bg.y ?? 0) + height / 2); ctx.rotate((bg.rotation ?? 0) * Math.PI / 180);
      ctx.globalAlpha = (bg.opacity ?? 1) * (bg.backgroundOpacity ?? 0);
      ctx.fillStyle = this.color(bg.backgroundColor); ctx.fillRect(-width / 2, -height / 2, width, height);
      ctx.globalAlpha = (bg.opacity ?? 1) * (bg.contentOpacity ?? 1);
      const ambience = ctx.createRadialGradient(0, -height * .2, 5, 0, 0, height * .8);
      ambience.addColorStop(0, this.color(bg.color, '#213443')); ambience.addColorStop(1, '#070b11');
      ctx.fillStyle = ambience; ctx.fillRect(-width / 2, -height / 2, width, height);
      const backgroundImage = this.image(bg);
      if (backgroundImage) ctx.drawImage(backgroundImage, -width / 2, -height / 2, width, height);
      ctx.restore();
    }
    const topY = HEIGHT * (highway.y ?? .12);
    const bottomY = topY + HEIGHT * (highway.height ?? .8) * (highway.scale ?? 1);
    const center = WIDTH * ((highway.x ?? .32) + (highway.width ?? .36) / 2);
    const bottomWidth = WIDTH * (highway.width ?? .36) * (highway.scale ?? 1);
    const point = (lane, progress) => {
      const scale = .22 + progress * .78;
      const x = (lane - .5) * bottomWidth * scale, y = topY + (bottomY - topY) * progress * progress;
      const angle = (highway.rotation ?? 0) * Math.PI / 180, middle = (topY + bottomY) / 2;
      return { x: center + x * Math.cos(angle) - (y - middle) * Math.sin(angle), y: middle + x * Math.sin(angle) + (y - middle) * Math.cos(angle), scale };
    };
    const pulse = reduced ? 1 : 1 + Math.sin(this.elapsed * Math.PI * 4) * .03 * (this.draft.effects?.beatPulse ?? 0);
    ctx.save();
    if (!reduced) ctx.translate(Math.sin(this.elapsed * 49) * (this.draft.effects?.shake ?? 0) * 3, Math.cos(this.elapsed * 37) * (this.draft.effects?.shake ?? 0) * 2);
    ctx.translate(WIDTH / 2, HEIGHT / 2); ctx.scale(pulse, pulse); ctx.translate(-WIDTH / 2, -HEIGHT / 2);
    if (highway.visible !== false) {
      ctx.save();
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([lane, progress]) => { const position = point(lane, progress); return [position.x, position.y]; });
      ctx.globalAlpha = (highway.opacity ?? 1) * (highway.backgroundOpacity ?? 0);
      this.polygon(corners, highway.backgroundColor || '#111923');
      ctx.globalAlpha = (highway.opacity ?? 1) * (highway.contentOpacity ?? 1);
      this.polygon(corners, highway.color || '#111923', accent, 3);
      const highwayImage = this.image(highway);
      if (highwayImage) {
        ctx.save(); ctx.clip();
        ctx.drawImage(highwayImage, center - bottomWidth / 2, topY, bottomWidth, bottomY - topY);
        ctx.restore();
      }
      const count = this.instrument === 'drums' ? 4 : 5;
      for (let lane = 1; lane < count; lane++) {
        const a = point(lane / count, 0), b = point(lane / count, 1);
        ctx.strokeStyle = '#8191a44d';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (let i = 0; i < 16; i++) {
        const phase = (i / 16 + (reduced ? 0 : this.elapsed / 8)) % 1;
        const a = point(0, phase), b = point(1, phase);
        ctx.strokeStyle = i % 4 === 0 ? '#c9d5df66' : '#73849535';
        ctx.lineWidth = i % 4 === 0 ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.restore();
      this.hitRegions.push({ key: 'highway', x: center - bottomWidth / 2, y: topY, width: bottomWidth, height: bottomY - topY });
    }
    const lanes = this.instrument === 'drums' ? 4 : 5;
    const colors = note.laneColors?.length ? note.laneColors : LANE_COLORS;
    const origin = point(0, .9), end = point(1, .9);
    if (fret.visible !== false) {
      for (let lane = 0; lane < lanes; lane++) {
        const pos = point((lane + .5) / lanes, .9);
        pos.x += ((fret.x ?? .35) - .35) * WIDTH; pos.y += ((fret.y ?? .83) - .83) * HEIGHT;
        this.drawGlyph(fret, { ...pos, width: 37 * (fret.scale ?? 1) * (fret.width ?? .3) / .3, height: 14 * (fret.scale ?? 1) * (fret.height ?? .06) / .06, color: fret.laneColors?.[lane] || colors[lane], ring: true, rotation: highway.rotation ?? 0 });
      }
      this.hitRegions.push({ key: 'fret', x: origin.x, y: origin.y - 18, width: end.x - origin.x, height: 36 });
    }
    if (note.visible !== false) {
      for (let i = 0; i < 18; i++) {
        const progress = (i * .157 + (reduced ? .12 : this.elapsed / 4)) % 1;
        const lane = (i * 3 + Math.floor(i / 5)) % lanes;
        const position = point((lane + .5) / lanes, progress);
        const drum = this.instrument === 'drums';
        position.x += ((note.x ?? (drum ? .35 : .37)) - (drum ? .35 : .37)) * WIDTH;
        position.y += ((note.y ?? (drum ? .83 : .56)) - (drum ? .83 : .56)) * HEIGHT;
        const type = i % 6;
        const width = (18 + progress * 24) * (note.scale ?? 1) * (note.width ?? (drum ? .3 : .06)) / (drum ? .3 : .06);
        const height = Math.max(2, width * .3 * (note.height ?? (drum ? .06 : .05)) / (drum ? .06 : .05));
        const color = starPower ? '#9df4ff' : colors[lane];
        ctx.save();
        ctx.globalAlpha = (note.opacity ?? 1) * (note.contentOpacity ?? 1);
        ctx.fillStyle = this.color(color);
        ctx.strokeStyle = this.color(note.secondaryColor || '#ffffff');
        ctx.lineWidth = Math.max(1, position.scale * 2);
        ctx.shadowColor = this.color(color);
        ctx.shadowBlur = Math.min(24, (note.glow ?? 0) * 12 + (this.draft.effects?.bloom ?? 0) * 5);
        if (type === 4) {
          const tail = point((lane + .5) / lanes, Math.max(.01, progress - .15));
          ctx.globalAlpha *= .6; ctx.lineWidth = Math.max(3, width * .16);
          ctx.strokeStyle = this.color(color);
          ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(position.x, position.y); ctx.stroke();
          ctx.globalAlpha = (note.opacity ?? 1) * (note.contentOpacity ?? 1);
        }
        if (type === 5 && this.instrument !== 'drums') {
          const left = point(.04, progress), right = point(.96, progress);
          ctx.fillStyle = '#bb7aff'; ctx.fillRect(left.x, position.y - height / 2, right.x - left.x, height);
        } else {
          this.drawGlyph(drum && type === 3 ? { ...note, shape: 'gem' } : note, { ...position, width, height, color, type, rotation: highway.rotation ?? 0 });
        }
        ctx.restore();
        this.hitRegions.push({ key: this.instrument === 'drums' ? 'drum' : 'note', x: position.x - width, y: position.y - height * 2, width: width * 2, height: height * 4 });
      }
    }
    ctx.restore();
    this.drawHud('hud', '126 450', '32  ×4');
    this.drawHud('text', 'ChartsHub — aperçu', this.instrument === 'drums' ? 'Batterie · Expert' : 'Guitare · Expert');
    if (this.event && eventProgress < 1) {
      const label = { combo: 'COMBO 100', miss: 'MISS', starPower: 'STAR POWER' }[this.event.name];
      const reaction = this.draft.events?.[this.event.name] || {};
      const intensity = reaction.intensity ?? 1, effect = reduced ? 'none' : reaction.effect;
      ctx.save();
      ctx.translate(WIDTH / 2, HEIGHT * .32);
      if (effect === 'bounce') ctx.translate(0, -Math.abs(Math.sin(eventProgress * Math.PI * 3)) * 45 * intensity);
      if (effect === 'shake') ctx.translate(Math.sin(eventProgress * 60) * 12 * intensity, 0);
      if (effect === 'pulse') { const size = 1 + Math.sin(eventProgress * Math.PI) * .4 * intensity; ctx.scale(size, size); }
      if (effect === 'flash') { ctx.shadowColor = this.color(reaction.color); ctx.shadowBlur = 35 * intensity; }
      ctx.globalAlpha = 1 - eventProgress;
      ctx.fillStyle = this.color(reaction.color, this.event.name === 'miss' ? '#f57f82' : '#5ce5ff');
      ctx.font = '700 34px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label || '', 0, 0);
      ctx.restore();
    }
    const selected = this.hitRegions.find(region => region.key === this.selected);
    if (selected) {
      ctx.save(); ctx.strokeStyle = '#74e0f4'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
      ctx.strokeRect(selected.x - 4, selected.y - 4, selected.width + 8, selected.height + 8);
      if (['hud', 'text', 'menu'].includes(this.selected)) {
        ctx.setLineDash([]); ctx.fillStyle = '#74e0f4'; ctx.fillRect(selected.x + selected.width - 5, selected.y + selected.height - 5, 10, 10);
      }
      ctx.restore();
    }
  }

  drawHud(key, primary, secondary) {
    const item = this.element(key);
    if (item.visible === false) return;
    const ctx = this.context;
    const x = (item.x ?? (key === 'hud' ? .8 : .04)) * WIDTH;
    const y = (item.y ?? (key === 'hud' ? .72 : .8)) * HEIGHT;
    const scale = item.scale ?? 1;
    const width = (item.width ?? .18) * WIDTH;
    const height = Math.max((item.fontSize ?? 28) + 42, (item.height ?? .11) * HEIGHT);
    ctx.save();
    ctx.translate(x + width * scale / 2, y + height * scale / 2); ctx.rotate((item.rotation ?? 0) * Math.PI / 180); ctx.scale(scale, scale); ctx.translate(-width / 2, -height / 2);
    ctx.globalAlpha = (item.opacity ?? 1) * (item.backgroundOpacity ?? .7);
    ctx.fillStyle = this.color(item.backgroundColor, '#13202d');
    ctx.beginPath(); ctx.roundRect(0, 0, width, height, Math.min(height / 2, (item.roundness ?? .2) * 25)); ctx.fill();
    ctx.strokeStyle = this.color(item.secondaryColor); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.globalAlpha = (item.opacity ?? 1) * (item.contentOpacity ?? 1);
    ctx.fillStyle = this.color(item.color);
    ctx.shadowColor = this.color(item.color); ctx.shadowBlur = (item.glow ?? 0) * 10;
    const importedFont = this.fonts.get(item.fontAssetId);
    const family = importedFont?.ready ? '"' + importedFont.family + '"' : item.fontFamily === 'monospace' ? 'monospace' : '"Segoe UI", sans-serif';
    ctx.font = '600 ' + (item.fontSize ?? 28) + 'px ' + family;
    ctx.textBaseline = 'top'; ctx.fillText(primary, 14, 9, width - 28);
    ctx.font = '15px "Segoe UI", sans-serif'; ctx.fillText(secondary, 14, height - 23, width - 28);
    ctx.restore();
    this.hitRegions.push({ key, x, y, width: width * scale, height: height * scale });
  }

  coordinates(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * WIDTH / rect.width, y: (event.clientY - rect.top) * HEIGHT / rect.height };
  }

  pointerDown(event) {
    if (event.button !== 0 || !this.draft) return;
    const point = this.coordinates(event);
    const region = [...this.hitRegions].reverse().find(item => point.x >= item.x && point.x <= item.x + item.width && point.y >= item.y && point.y <= item.y + item.height);
    if (!region) return;
    this.selected = region.key;
    this.onSelect?.(region.key);
    this.canvas.focus();
    if (['hud', 'text', 'menu'].includes(region.key)) {
      const item = this.element(region.key);
      this.drag = { key: region.key, start: point, item: { ...item }, patch: {}, resize: point.x >= region.x + region.width - 18 && point.y >= region.y + region.height - 18 };
      this.canvas.setPointerCapture?.(event.pointerId);
    }
    this.draw();
  }

  pointerMove(event) {
    if (!this.drag) return;
    const point = this.coordinates(event);
    const dx = (point.x - this.drag.start.x) / WIDTH;
    const dy = (point.y - this.drag.start.y) / HEIGHT;
    const item = this.drag.item;
    this.drag.patch = this.drag.resize
      ? { width: clamp((item.width ?? .2) + dx, .01, 1), height: clamp((item.height ?? .1) + dy, .01, 1) }
      : { x: clamp((item.x ?? 0) + dx, 0, 1), y: clamp((item.y ?? 0) + dy, 0, 1) };
    this.draw();
  }

  pointerUp(event) {
    if (!this.drag) return;
    const { key, patch } = this.drag;
    this.drag = null;
    if (this.canvas.hasPointerCapture?.(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    if (Object.keys(patch).length) this.onTransform?.(key, patch);
    this.draw();
  }

  keyDown(event) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || !['hud', 'text', 'menu'].includes(this.selected)) return;
    event.preventDefault();
    const item = this.element(this.selected), distance = event.shiftKey ? .02 : .005;
    const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
    const property = horizontal ? 'x' : 'y';
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    this.onTransform?.(this.selected, { [property]: clamp((item[property] ?? 0) + direction * distance, 0, 1) });
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
    this.observer?.disconnect();
    for (const image of this.images.values()) { image.onload = null; image.src = ''; }
    this.images.clear();
    for (const { face } of this.fonts.values()) this.canvas.ownerDocument.fonts?.delete(face);
    this.fonts.clear();
    if (this.frame !== null) this.window?.cancelAnimationFrame?.(this.frame);
    this.frame = null;
  }
}
