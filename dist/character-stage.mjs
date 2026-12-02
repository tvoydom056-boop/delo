import { SKILLS, skillXp } from './state.mjs';

const zones = [
  { id: 'attention', point: [0, .91, .27] },
  { id: 'communication', point: [0, .84, .42] },
  { id: 'craft', point: [-.40, .46, .12] },
  { id: 'body', point: [0, .58, .28] },
];

export function renderCharacterView(state, selectedSkill) {
  const selected = SKILLS.find(skill => skill.id === selectedSkill) || SKILLS[0];
  const quiet = state.profile?.gameMode === 'quiet';
  return `<section class="character-explorer" aria-labelledby="character-map-title">
    <div class="character-heading"><div><p class="eyebrow">Карта практики</p><h2 id="character-map-title">Твой персонаж</h2></div><p>Выбери область, с которой хочешь поработать.</p></div>
    <div class="character-map"><div class="character-scene"><div class="character-viewport" data-character-slot data-status="loading">
      <img class="character-poster" src="./assets/character-front.png" alt="Персонаж в оливковой куртке и ржавом шарфе" width="1024" height="1536">
      <p class="character-status" role="status">Загружаем персонажа…</p>
    </div><p class="character-hint">Потяни, чтобы повернуть. Два пальца — приблизить.</p>
    <div class="character-controls" aria-label="Управление ракурсом">${[['left', 'Влево'], ['right', 'Вправо'], ['front', 'Спереди'], ['reset', 'Сбросить'], ['in', 'Приблизить'], ['out', 'Отдалить']].map(([command, label]) => `<button type="button" class="button secondary" data-action="character-camera" data-command="${command}" data-focus="camera-${command}" disabled>${label}</button>`).join('')}</div></div>
    <aside class="character-detail" aria-label="Выбранная область" aria-live="polite"><span class="paper-label">Область практики</span><h3>${selected.name}</h3><div class="character-skill-art art" style="--art:${selected.art}" aria-hidden="true"></div><p>${selected.description}</p>${quiet ? '' : `<p class="character-experience" data-game-counter>${skillXp(state, selected.id)} XP <span>личной практики</span></p>`}<button class="button" type="button" data-action="open-character-skill" data-skill="${selected.id}" data-focus="open-character-skill">Открыть практики</button></aside></div>
    <div class="character-areas" aria-label="Области персонажа">${SKILLS.map(skill => `<button class="character-area" type="button" data-action="select-skill" data-skill="${skill.id}" data-focus="character-area-${skill.id}" aria-pressed="${skill.id === selected.id}"><span>${skill.name}</span>${quiet ? '' : `<small data-game-counter>${skillXp(state, skill.id)} XP</small>`}</button>`).join('')}</div>
  </section>`;
}

class CharacterStage {
  viewer = null;
  parking = null;
  root = null;
  pending = null;
  revision = 0;
  status = 'loading';
  selectedSkill = 'attention';
  initialRadius = null;
  motion = null;

  park() {
    if (this.viewer && this.parking && this.viewer.parentElement !== this.parking) this.parking.append(this.viewer);
  }

  sync(root, { selectedSkill }) {
    this.root = root;
    this.selectedSkill = selectedSkill;
    const revision = ++this.revision;
    const slot = root.querySelector('[data-character-slot]');
    if (!slot) return;
    this.paint();
    if (this.viewer) { slot.append(this.viewer); this.updateSelection(); this.paint(); return; }
    if (this.status === 'error') return;
    if (!this.pending) {
      const probe = document.createElement('canvas');
      let context;
      try { context = probe.getContext('webgl2'); } catch { /* The poster remains available without a graphics context. */ }
      if (!context) { this.status = 'error'; this.paint(); return; }
      context.getExtension('WEBGL_lose_context')?.loseContext();
      this.pending = import('./vendor/model-viewer-4.4.0.min.js');
    }
    this.pending.then(() => {
      if (revision !== this.revision || !slot.isConnected || root.querySelector('[data-character-slot]') !== slot) return;
      if (!this.viewer) this.create();
      slot.append(this.viewer);
      this.updateSelection();
      this.paint();
    }).catch(() => { if (revision === this.revision) { this.status = 'error'; this.paint(); } });
  }

  create() {
    this.parking = document.createElement('div');
    this.parking.hidden = true;
    this.parking.inert = true;
    this.parking.setAttribute('aria-hidden', 'true');
    this.parking.dataset.characterParking = '';
    document.body.append(this.parking);
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.viewer = document.createElement('model-viewer');
    for (const [name, value] of Object.entries({
      src: './assets/character.glb', alt: 'Объёмный персонаж. Области практики доступны кнопками под моделью.',
      'camera-controls': '', 'disable-pan': '', 'touch-action': 'pan-y', 'interaction-prompt': 'none',
      'camera-orbit': '0deg 80deg 105%', 'min-camera-orbit': 'auto 55deg 70%',
      'max-camera-orbit': 'auto 100deg 130%', 'field-of-view': '30deg',
      'min-field-of-view': '30deg', 'max-field-of-view': '30deg',
      'environment-image': 'neutral', 'shadow-intensity': '.35', loading: 'eager',
    })) this.viewer.setAttribute(name, value);
    this.viewer.addEventListener('load', () => {
      this.status = 'ready';
      this.initialRadius = this.viewer.getCameraOrbit().radius;
      this.placeHotspots();
      this.paint();
    });
    this.viewer.addEventListener('error', () => { this.status = 'error'; this.paint(); });
    this.viewer.addEventListener('camera-change', () => this.updateHotspotVisibility());
    this.motion.addEventListener('change', () => this.updateMotion());
    this.updateMotion();
    for (const zone of zones) {
      const skill = SKILLS.find(skill => skill.id === zone.id);
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'character-hotspot'; button.slot = `hotspot-${zone.id}`;
      button.dataset.action = 'select-skill'; button.dataset.skill = zone.id;
      button.dataset.focus = `character-hotspot-${zone.id}`;
      button.dataset.visibilityAttribute = 'visible';
      button.setAttribute('data-normal', '0 0 1');
      button.setAttribute('aria-label', `Выбрать область: ${skill.name}`);
      button.textContent = skill.name;
      button.addEventListener('hotspot-visibility', () => this.updateHotspotVisibility());
      this.viewer.append(button);
    }
  }

  updateMotion() {
    if (!this.viewer) return;
    this.viewer.interpolationDecay = this.motion.matches ? 0 : 65;
    if (this.motion.matches) this.viewer.jumpCameraToGoal();
  }

  placeHotspots() {
    const size = this.viewer.getDimensions(), center = this.viewer.getBoundingBoxCenter();
    for (const zone of zones) {
      const [x, y, z] = zone.point;
      const button = this.viewer.querySelector(`[data-skill="${zone.id}"]`);
      const position = `${center.x + size.x * x}m ${center.y + size.y * (y - .5)}m ${center.z + size.z * z}m`;
      button.setAttribute('data-position', position);
      this.viewer.updateHotspot({ name: button.slot, position, normal: '0 0 1' });
    }
    this.updateSelection();
    this.updateHotspotVisibility();
  }

  updateSelection() {
    for (const button of this.viewer?.querySelectorAll('[data-skill]') || []) button.setAttribute('aria-pressed', String(button.dataset.skill === this.selectedSkill));
  }

  updateHotspotVisibility() {
    for (const button of this.viewer?.querySelectorAll('.character-hotspot') || []) {
      const visible = this.status === 'ready' && button.hasAttribute('data-visible');
      if (!visible && document.activeElement === button) this.root?.querySelector(`[data-focus="character-area-${button.dataset.skill}"]`)?.focus({ preventScroll: true });
      button.tabIndex = visible ? 0 : -1;
      button.setAttribute('aria-hidden', String(!visible));
    }
  }

  paint() {
    const slot = this.root?.querySelector('[data-character-slot]');
    if (!slot) return;
    slot.dataset.status = this.status;
    slot.querySelector('.character-status').textContent = this.status === 'loading' ? 'Загружаем персонажа…' : this.status === 'error' ? 'Персонаж пока недоступен. Область можно выбрать ниже.' : '';
    for (const control of this.root.querySelectorAll('[data-action="character-camera"]')) control.disabled = this.status !== 'ready';
  }

  command(command) {
    if (this.status !== 'ready' || !this.viewer || this.parking.contains(this.viewer)) return;
    if (command === 'reset') { this.viewer.cameraOrbit = '0deg 80deg 105%'; this.viewer.fieldOfView = '30deg'; }
    else {
      const orbit = this.viewer.getCameraOrbit();
      const theta = command === 'front' ? 0 : orbit.theta * 180 / Math.PI + (command === 'left' ? -30 : command === 'right' ? 30 : 0);
      const phi = command === 'front' ? 80 : orbit.phi * 180 / Math.PI;
      const radius = Math.max(this.initialRadius * .7 / 1.05, Math.min(this.initialRadius * 1.3 / 1.05, orbit.radius * (command === 'in' ? .85 : command === 'out' ? 1.18 : 1)));
      this.viewer.cameraOrbit = `${theta}deg ${phi}deg ${radius}m`;
    }
    if (this.motion.matches) this.viewer.jumpCameraToGoal();
  }
}

export const characterStage = new CharacterStage();
