(() => {
  'use strict';

  /* ============================================================
     基础配置
     ============================================================ */

  const W = 780;
  const H = 600;
  const TILE = 30;
  const COLS = 26;
  const ROWS = 20;

  const TANK_SIZE = 26;
  const TANK_HALF = 13;
  const COLLISION_HALF = 12;
  const STEP = 1000 / 60;

  const DIR = Object.freeze({ UP: 0, RIGHT: 1, DOWN: 2, LEFT: 3 });
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];

  const BASE = Object.freeze({
    x: TILE * 12,
    y: H - TILE * 3,
    w: TILE * 2,
    h: TILE
  });

  const PLAYER_SPAWN = {
    x: TILE * 6 + TILE / 2,
    y: H - TILE * 1.5
  };
  const PLAYER_SPAWN_ALT = {
    x: W - (TILE * 6 + TILE / 2),
    y: H - TILE * 1.5
  };

  const ENEMY_SPAWN_COLS = [2, 6, 9, 16, 19, 23];
  const ENEMY_SPAWN_Y = TILE * 1.5;

  const FIRE_DELAYS = [14, 10, 7, 5];
  const MAX_FIRE_LEVEL = 3;
  const MAX_LIVES = 9;
  const POWERUP_LIFETIME = 600;
  const FREEZE_TIME = 360;

  const BEST_KEY = 'tank-battle-best-v1';
  const MUTE_KEY = 'tank-battle-muted-v1';

  const ENEMY_TYPES = {
    basic: {
      speed: 0.86,
      color: '#ff5d6c',
      colorDark: '#7e2431',
      accent: '#ffb7bd',
      hp: 1,
      score: 100,
      shootDelay: 95,
      dropChance: 0.12
    },
    fast: {
      speed: 1.24,
      color: '#ffb24a',
      colorDark: '#87551d',
      accent: '#ffe0a3',
      hp: 1,
      score: 150,
      shootDelay: 80,
      dropChance: 0.16
    },
    heavy: {
      speed: 0.64,
      color: '#b487ff',
      colorDark: '#4d327f',
      accent: '#e6dcff',
      hp: 2,
      score: 250,
      shootDelay: 105,
      dropChance: 0.3
    }
  };

  const POWERUP_TYPES = ['life', 'bomb', 'freeze', 'star'];
  const POWERUP_COLORS = {
    life: '#5ff2b3',
    bomb: '#ff6b7a',
    freeze: '#7dd3fc',
    star: '#ffd166'
  };

  const DIR_KEYS = {
    w: DIR.UP,
    arrowup: DIR.UP,
    d: DIR.RIGHT,
    arrowright: DIR.RIGHT,
    s: DIR.DOWN,
    arrowdown: DIR.DOWN,
    a: DIR.LEFT,
    arrowleft: DIR.LEFT
  };
  const FIRE_KEYS = new Set([' ', 'f', 'j']);
  const GAME_KEYS = new Set([
    ...Object.keys(DIR_KEYS),
    ...FIRE_KEYS,
    'p',
    'r',
    'n',
    'm',
    'enter',
    'escape'
  ]);

  /* ============================================================
     DOM / 画布
     ============================================================ */

  const ui = {
    canvas: document.getElementById('game'),
    score: document.getElementById('score'),
    best: document.getElementById('best'),
    lives: document.getElementById('lives'),
    enemies: document.getElementById('enemies'),
    level: document.getElementById('level'),
    power: document.getElementById('power'),
    soundBtn: document.getElementById('sound-btn'),
    overlay: document.getElementById('overlay'),
    overlayEyebrow: document.getElementById('overlay-eyebrow'),
    overlayTitle: document.getElementById('overlay-title'),
    overlayMessage: document.getElementById('overlay-message'),
    overlayHint: document.getElementById('overlay-hint'),
    primaryBtn: document.getElementById('primary-btn'),
    secondaryBtn: document.getElementById('secondary-btn')
  };

  const ctx = ui.canvas.getContext('2d');
  const pressed = new Set();
  const dirOrder = [];

  /* ============================================================
     存取 / 状态
     ============================================================ */

  function readBest() {
    try {
      const value = Number(localStorage.getItem(BEST_KEY));
      return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    } catch {
      return 0;
    }
  }

  function saveBest(value) {
    try {
      localStorage.setItem(BEST_KEY, String(value));
    } catch {
      // localStorage may be unavailable in file:// or private mode
    }
  }

  function readMuted() {
    try {
      return localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function saveMuted(value) {
    try {
      localStorage.setItem(MUTE_KEY, value ? '1' : '0');
    } catch {
      // ignore storage failures
    }
  }

  const state = {
    mode: 'ready',
    score: 0,
    best: readBest(),
    bestAtStart: 0,
    lives: 3,
    level: 1,
    enemies: [],
    bullets: [],
    powerUps: [],
    particles: [],
    popups: [],
    walls: [],
    base: null,
    player: null,
    remaining: 0,
    spawnTimer: 0,
    spawnDelay: 120,
    maxOnField: 4,
    freezeTimer: 0,
    respawnTimer: 0,
    shield: 0,
    shake: 0,
    accumulator: 0,
    lastTime: 0,
    muted: readMuted(),
    lastBonus: 0
  };

  /* ============================================================
     音效（WebAudio，不依赖外部资源）
     ============================================================ */

  let audioCtx = null;
  let noiseBuffer = null;

  function ensureAudio() {
    if (!audioCtx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;

      audioCtx = new AudioCtor();
      const length = Math.floor(audioCtx.sampleRate * 0.4);
      noiseBuffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }

    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, endFreq, duration, type = 'square', volume = 0.03, delay = 0) {
    if (state.muted) return;
    const ac = ensureAudio();
    if (!ac) return;

    const now = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  function playNoise(duration, volume = 0.08, cutoff = 1200) {
    if (state.muted) return;
    const ac = ensureAudio();
    if (!ac || !noiseBuffer) return;

    const now = ac.currentTime;
    const source = ac.createBufferSource();
    const filter = ac.createBiquadFilter();
    const gain = ac.createGain();

    source.buffer = noiseBuffer;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    source.start(now);
    source.stop(now + duration + 0.03);
  }

  const sfx = {
    shoot() {
      playTone(780, 430, 0.065, 'square', 0.025);
    },
    enemyShoot() {
      playTone(330, 180, 0.085, 'sawtooth', 0.018);
    },
    hit() {
      playTone(220, 100, 0.075, 'square', 0.022);
    },
    brick() {
      playNoise(0.09, 0.05, 1500);
    },
    steel() {
      playTone(1300, 720, 0.055, 'triangle', 0.022);
    },
    explosion() {
      playNoise(0.28, 0.14, 900);
      playTone(105, 45, 0.28, 'sawtooth', 0.035);
    },
    playerDown() {
      playTone(230, 50, 0.58, 'sawtooth', 0.05);
      playNoise(0.45, 0.1, 650);
    },
    powerup() {
      playTone(523, 523, 0.08, 'sine', 0.035, 0);
      playTone(659, 659, 0.08, 'sine', 0.035, 0.09);
      playTone(784, 784, 0.14, 'sine', 0.035, 0.18);
    },
    freeze() {
      playTone(950, 1500, 0.18, 'sine', 0.026);
      playNoise(0.2, 0.028, 3200);
    },
    bomb() {
      playNoise(0.42, 0.16, 700);
      playTone(82, 30, 0.48, 'sawtooth', 0.055);
    },
    levelClear() {
      [523, 659, 784, 1047].forEach((freq, index) => {
        playTone(freq, freq, 0.13, 'triangle', 0.038, index * 0.11);
      });
    },
    gameOver() {
      [330, 247, 196, 147].forEach((freq, index) => {
        playTone(freq, freq * 0.8, 0.22, 'sawtooth', 0.04, index * 0.16);
      });
    },
    click() {
      playTone(680, 880, 0.045, 'sine', 0.02);
    },
    shield() {
      playTone(1120, 1500, 0.08, 'sine', 0.017);
    }
  };

  /* ============================================================
     工具函数
     ============================================================ */

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function rectsOverlap(x1, y1, w1, h1, x2, y2, w2, h2) {
    return x1 < x2 + w2 && x1 + w1 > x2 && y1 < y2 + h2 && y1 + h1 > y2;
  }

  function roundRectPath(x, y, width, height, radius) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, width, height, radius);
      return;
    }

    const r = Math.min(radius, width / 2, height / 2);
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function setText(element, value) {
    const text = String(value);
    if (element.textContent !== text) element.textContent = text;
  }

  function updateHud() {
    const aliveEnemies = state.enemies.reduce((count, enemy) => {
      return count + (enemy.alive ? 1 : 0);
    }, 0);

    setText(ui.score, state.score);
    setText(ui.best, state.best);
    setText(ui.lives, Math.max(0, state.lives));
    setText(ui.enemies, state.remaining + aliveEnemies);
    setText(ui.level, state.level);
    setText(ui.power, state.player && state.player.power > 0
      ? '★'.repeat(state.player.power)
      : '—');
  }

  function updateSoundButton() {
    ui.soundBtn.textContent = state.muted ? '音效：关' : '音效：开';
    ui.soundBtn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
  }

  function clearInput() {
    pressed.clear();
    dirOrder.length = 0;
  }

  function getDirectionFromInput() {
    for (let i = dirOrder.length - 1; i >= 0; i--) {
      const key = dirOrder[i];
      if (pressed.has(key)) return DIR_KEYS[key];
    }
    return null;
  }

  function isFiring() {
    return pressed.has(' ') || pressed.has('f') || pressed.has('j');
  }

  /* ============================================================
     音效开关 / 界面遮罩
     ============================================================ */

  function toggleMute() {
    state.muted = !state.muted;
    saveMuted(state.muted);
    updateSoundButton();

    if (!state.muted) {
      ensureAudio();
      sfx.click();
    }
  }

  function openOverlay({ tone = 'neutral', eyebrow, title, message, hint, primary, secondary = null }) {
    ui.overlay.dataset.tone = tone;
    ui.overlayEyebrow.textContent = eyebrow;
    ui.overlayTitle.textContent = title;
    ui.overlayMessage.textContent = message;
    ui.overlayHint.textContent = hint || '';
    ui.primaryBtn.textContent = primary;
    ui.secondaryBtn.hidden = !secondary;

    if (secondary) {
      ui.secondaryBtn.textContent = secondary;
    }

    ui.overlay.hidden = false;
    ui.primaryBtn.focus({ preventScroll: true });
  }

  function hideOverlay() {
    ui.overlay.hidden = true;
    if (document.activeElement === ui.primaryBtn) ui.primaryBtn.blur();
    if (document.activeElement === ui.secondaryBtn) ui.secondaryBtn.blur();
  }

  function showStartOverlay() {
    const recordLine = state.best > 0 ? `\n最高分：${state.best}` : '';
    openOverlay({
      tone: 'neutral',
      eyebrow: 'CLASSIC ARCADE',
      title: 'TANK BATTLE',
      message: `守住基地，消灭所有敌人。\n击毁敌人可能掉落强化道具。${recordLine}`,
      hint: 'WASD / 方向键移动 · 空格射击 · Enter 开始',
      primary: '开始游戏'
    });
  }

  function showPauseOverlay() {
    openOverlay({
      tone: 'neutral',
      eyebrow: 'PAUSED',
      title: '游戏暂停',
      message: `当前得分：${state.score}`,
      hint: 'P / Esc / Enter 继续 · R 重新开始',
      primary: '继续游戏',
      secondary: '重新开始'
    });
  }

  function showLevelClearOverlay() {
    openOverlay({
      tone: 'success',
      eyebrow: 'STAGE CLEAR',
      title: `关卡 ${state.level} 完成`,
      message: `本关奖励 +${state.lastBonus}\n当前得分：${state.score}`,
      hint: 'Enter / N 进入下一关',
      primary: '下一关'
    });
  }

  function showGameOverOverlay(reason) {
    const baseLost = reason === 'base';
    const newRecord = state.score > state.bestAtStart;
    const recordLine = newRecord ? ' · 新纪录' : '';

    openOverlay({
      tone: 'danger',
      eyebrow: 'GAME OVER',
      title: baseLost ? '基地失守' : '战斗结束',
      message: `${baseLost ? '基地被摧毁了。' : '生命耗尽了。'}\n本局得分：${state.score}　最高：${state.best}${recordLine}`,
      hint: 'Enter / R 再来一局',
      primary: '再来一局'
    });
  }

  /* ============================================================
     坦克、子弹、道具
     ============================================================ */

  class Tank {
    constructor(x, y, dir, options = {}) {
      this.x = x;
      this.y = y;
      this.dir = dir;
      this.isPlayer = Boolean(options.isPlayer);
      this.type = options.type || 'basic';

      const type = this.isPlayer ? null : (ENEMY_TYPES[this.type] || ENEMY_TYPES.basic);

      this.size = TANK_SIZE;
      this.half = TANK_HALF;
      this.collisionHalf = COLLISION_HALF;
      this.speed = this.isPlayer ? 2.6 : type.speed;
      this.color = this.isPlayer ? '#52efad' : type.color;
      this.colorDark = this.isPlayer ? '#126c50' : type.colorDark;
      this.accent = this.isPlayer ? '#d9fff2' : type.accent;
      this.hp = this.isPlayer ? 1 : type.hp;
      this.maxHp = this.hp;
      this.scoreValue = this.isPlayer ? 0 : type.score;
      this.dropChance = this.isPlayer ? 0 : type.dropChance;
      this.power = this.isPlayer ? (options.power || 0) : 0;
      this.shootDelay = this.isPlayer ? FIRE_DELAYS[this.power] : type.shootDelay;
      this.shootCooldown = 0;

      this.alive = true;
      this.bob = Math.random() * Math.PI * 2;
      this.hitFlash = 0;
      this.spawnFlash = this.isPlayer ? 0 : 28;
      this.muzzle = 0;
      this.aiTimer = 28 + Math.random() * 36;
      this.stuck = 0;
      this.targetMode = Math.random() < 0.56 ? 'player' : 'base';
      this.targetTimer = 180 + Math.random() * 180;
    }

    tick() {
      this.bob += 0.13;
      if (this.shootCooldown > 0) this.shootCooldown--;
      if (this.hitFlash > 0) this.hitFlash--;
      if (this.spawnFlash > 0) this.spawnFlash--;
      if (this.muzzle > 0) this.muzzle--;
    }

    blockReasonAt(nx, ny) {
      if (nx - this.collisionHalf < 0 || nx + this.collisionHalf > W ||
          ny - this.collisionHalf < 0 || ny + this.collisionHalf > H) {
        return 'steel';
      }

      for (const wall of state.walls) {
        if (!wall.active) continue;
        if (rectsOverlap(
          nx - this.collisionHalf, ny - this.collisionHalf,
          this.collisionHalf * 2, this.collisionHalf * 2,
          wall.x, wall.y, TILE, TILE
        )) {
          return wall.type;
        }
      }

      if (state.base && state.base.alive) {
        if (rectsOverlap(
          nx - this.collisionHalf, ny - this.collisionHalf,
          this.collisionHalf * 2, this.collisionHalf * 2,
          state.base.x, state.base.y, state.base.w, state.base.h
        )) {
          return 'base';
        }
      }

      const tanks = [state.player, ...state.enemies];
      for (const other of tanks) {
        if (!other || !other.alive || other === this) continue;
        if (rectsOverlap(
          nx - this.collisionHalf, ny - this.collisionHalf,
          this.collisionHalf * 2, this.collisionHalf * 2,
          other.x - other.collisionHalf, other.y - other.collisionHalf,
          other.collisionHalf * 2, other.collisionHalf * 2
        )) {
          return 'tank';
        }
      }

      return null;
    }

    collidesAt(nx, ny) {
      return this.blockReasonAt(nx, ny) !== null;
    }

    tryMove(dir) {
      this.dir = dir;
      const nx = this.x + DX[dir] * this.speed;
      const ny = this.y + DY[dir] * this.speed;

      if (!this.collidesAt(nx, ny)) {
        this.x = nx;
        this.y = ny;
        return true;
      }
      return false;
    }

    shoot() {
      if (!this.alive || this.shootCooldown > 0) return false;

      this.shootCooldown = this.shootDelay;
      this.muzzle = 4;

      const offset = this.half + 4;
      const bx = this.x + DX[this.dir] * offset;
      const by = this.y + DY[this.dir] * offset;

      state.bullets.push(new Bullet(bx, by, this.dir, this.isPlayer));

      if (this.isPlayer) sfx.shoot();
      else sfx.enemyShoot();

      return true;
    }

    draw(time) {
      if (!this.alive) return;

      // 地面投影
      ctx.save();
      ctx.translate(this.x + 2, this.y + 4);
      ctx.scale(1, 0.55);
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(0, 0, this.half * 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(this.x, this.y);

      if (this.spawnFlash > 0) {
        ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(time * 28));
      }

      ctx.rotate(this.dir * Math.PI / 2);

      // 履带
      const trackWidth = 6;
      ctx.fillStyle = '#111a28';
      roundRectPath(-this.half, -this.half + 1, trackWidth, this.size - 2, 2);
      ctx.fill();
      roundRectPath(this.half - trackWidth, -this.half + 1, trackWidth, this.size - 2, 2);
      ctx.fill();

      ctx.fillStyle = '#4c5f7d';
      for (let i = 0; i < 7; i++) {
        const wobble = Math.sin(this.bob + i * 1.3) * 1.1;
        const ty = -this.half + 4 + i * 3.3 + wobble;
        ctx.fillRect(-this.half + 1, ty, trackWidth - 2, 1.5);
        ctx.fillRect(this.half - trackWidth + 1, ty, trackWidth - 2, 1.5);
      }

      // 车身
      const bodyGradient = ctx.createLinearGradient(-this.half, -this.half, this.half, this.half);
      bodyGradient.addColorStop(0, this.accent);
      bodyGradient.addColorStop(0.38, this.color);
      bodyGradient.addColorStop(1, this.colorDark);

      ctx.fillStyle = bodyGradient;
      roundRectPath(-this.half + 7, -this.half + 3, this.size - 14, this.size - 6, 4);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(-this.half + 8, -this.half + 4, this.size - 16, 1.5);

      // 炮管
      ctx.fillStyle = '#ced9eb';
      roundRectPath(-2.6, -this.half - 6, 5.2, this.half + 10, 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.fillRect(-1.2, -this.half - 6, 1.2, this.half + 8);

      // 炮塔
      ctx.fillStyle = '#0d1726';
      ctx.beginPath();
      ctx.arc(0, 0, 8.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = this.accent;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(9, 18, 30, 0.85)';
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();

      if (this.isPlayer) {
        // 玩家坦克的后部识别线
        ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
        ctx.fillRect(-5.5, this.half - 8, 11, 1.8);

        if (this.power > 0) {
          ctx.fillStyle = '#ffe38a';
          for (let i = 0; i < this.power; i++) {
            ctx.fillRect(-6 + i * 4.3, this.half - 15, 2.4, 2.4);
          }
        }
      }

      if (this.hitFlash > 0) {
        ctx.globalAlpha = Math.min(1, this.hitFlash / 5);
        ctx.fillStyle = '#fff';
        roundRectPath(-this.half, -this.half, this.size, this.size, 5);
        ctx.fill();
      }

      ctx.restore();

      // 护盾
      if (this.isPlayer && state.shield > 0) {
        const alpha = 0.32 + 0.28 * Math.sin(time * 10);
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.strokeStyle = `rgba(125, 211, 252, ${alpha})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, 21, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 敌人出生闪烁标记
      if (!this.isPlayer && this.spawnFlash > 0) {
        const alpha = 0.25 + 0.6 * Math.abs(Math.sin(time * 24));
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(time * 1.6);
        ctx.strokeStyle = `rgba(255, 99, 117, ${alpha})`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-this.half - 4, -this.half - 4, this.size + 8, this.size + 8);
        ctx.restore();
      }

      // 重甲敌人血条
      if (!this.isPlayer && this.maxHp > 1 && this.hp < this.maxHp) {
        const barWidth = 24;
        const ratio = this.hp / this.maxHp;
        ctx.fillStyle = 'rgba(4, 8, 15, 0.75)';
        ctx.fillRect(this.x - barWidth / 2, this.y - 24, barWidth, 4);
        ctx.fillStyle = '#ff96a3';
        ctx.fillRect(this.x - barWidth / 2, this.y - 24, barWidth * ratio, 4);
      }
    }
  }

  class Bullet {
    constructor(x, y, dir, isPlayer) {
      this.x = x;
      this.y = y;
      this.dir = dir;
      this.isPlayer = isPlayer;
      this.speed = isPlayer ? 7.2 : 5.4;
      this.size = isPlayer ? 3 : 2.7;
      this.alive = true;
    }

    update() {
      this.x += DX[this.dir] * this.speed;
      this.y += DY[this.dir] * this.speed;

      if (this.x < 0 || this.x > W || this.y < 0 || this.y > H) {
        this.alive = false;
        return false;
      }

      // 撞墙
      for (const wall of state.walls) {
        if (!wall.active) continue;
        if (rectsOverlap(
          this.x - this.size, this.y - this.size,
          this.size * 2, this.size * 2,
          wall.x, wall.y, TILE, TILE
        )) {
          this.alive = false;

          if (wall.type === 'brick') {
            wall.active = false;
            spawnParticles(wall.x + TILE / 2, wall.y + TILE / 2, '#c44536', 7);
            sfx.brick();
          } else {
            spawnParticles(this.x, this.y, '#c7d5ec', 3);
            sfx.steel();
          }
          return false;
        }
      }

      // 撞基地
      if (state.base && state.base.alive && rectsOverlap(
        this.x - this.size, this.y - this.size,
        this.size * 2, this.size * 2,
        state.base.x, state.base.y, state.base.w, state.base.h
      )) {
        this.alive = false;
        state.base.alive = false;
        state.shake = Math.max(state.shake, 14);
        spawnParticles(state.base.x + state.base.w / 2, state.base.y + state.base.h / 2, '#ffd166', 30);
        spawnParticles(state.base.x + state.base.w / 2, state.base.y + state.base.h / 2, '#ff6375', 18);
        sfx.explosion();
        return false;
      }

      return true;
    }
  }

  class PowerUp {
    constructor(x, y, type) {
      this.x = x;
      this.y = y;
      this.type = type;
      this.alive = true;
      this.timer = POWERUP_LIFETIME;
      this.age = 0;
    }

    update() {
      this.timer--;
      this.age++;

      if (this.timer <= 0) {
        this.alive = false;
        return;
      }

      const player = state.player;
      if (player && player.alive && rectsOverlap(
        this.x - 15, this.y - 15, 30, 30,
        player.x - player.half, player.y - player.half, player.size, player.size
      )) {
        this.alive = false;
        applyPowerUp(this.type);
      }
    }

    draw(time) {
      if (!this.alive) return;

      // 即将消失时闪烁
      if (this.timer < 120 && Math.floor(this.timer / 7) % 2 === 0) return;

      const color = POWERUP_COLORS[this.type];
      const pulse = 1 + Math.sin(time * 5 + this.age * 0.08) * 0.055;

      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.scale(pulse, pulse);

      // 外发光
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = color;
      roundRectPath(-17, -17, 34, 34, 10);
      ctx.fill();
      ctx.globalAlpha = 1;

      // 底板
      ctx.fillStyle = 'rgba(7, 14, 26, 0.96)';
      roundRectPath(-13.5, -13.5, 27, 27, 8);
      ctx.fill();

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      roundRectPath(-13.5, -13.5, 27, 27, 8);
      ctx.stroke();

      drawPowerUpIcon(this.type, color);

      ctx.restore();
    }
  }

  function drawPowerUpIcon(type, color) {
    ctx.save();

    if (type === 'life') {
      ctx.fillStyle = color;
      roundRectPath(-3, -10, 6, 20, 2);
      ctx.fill();
      roundRectPath(-10, -3, 20, 6, 2);
      ctx.fill();
    } else if (type === 'bomb') {
      ctx.fillStyle = '#120a0d';
      ctx.beginPath();
      ctx.arc(0, 2, 7.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 2, 7.2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(4.5, -4);
      ctx.quadraticCurveTo(8, -9, 5, -11);
      ctx.stroke();

      ctx.fillStyle = '#ffe38a';
      ctx.beginPath();
      ctx.arc(5, -11, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'freeze') {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const angle = i * Math.PI / 3;
        const dx = Math.cos(angle) * 10;
        const dy = Math.sin(angle) * 10;
        ctx.beginPath();
        ctx.moveTo(-dx, -dy);
        ctx.lineTo(dx, dy);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      ctx.fillStyle = '#f2fbff';
      ctx.beginPath();
      ctx.arc(0, 0, 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'star') {
      drawStar(0, 0, 10, 4.5, 5, color);
    }

    ctx.restore();
  }

  function drawStar(cx, cy, outerRadius, innerRadius, points, color) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = -Math.PI / 2 + (i * Math.PI) / points;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  /* ============================================================
     关卡地图
     ============================================================ */

  const LEVEL_LAYOUTS = [
    // 第 1 关：散落的砖墙 + 四根钢柱
    (add) => {
      for (let c = 3; c < COLS - 3; c += 4) {
        for (let r = 3; r < ROWS - 5; r += 3) {
          if (Math.random() < 0.4) add(c, r, 'brick');
        }
      }
      add(6, 6, 'steel');
      add(19, 6, 'steel');
      add(6, 13, 'steel');
      add(19, 13, 'steel');
    },

    // 第 2 关：棋盘格阵型
    (add) => {
      for (let c = 4; c < COLS - 4; c += 2) {
        for (let r = 4; r < ROWS - 6; r += 2) {
          if (c % 4 === 0 && r % 4 === 0) {
            add(c, r, 'steel');
          } else if ((c + r) % 3 === 0) {
            add(c, r, 'brick');
          }
        }
      }
    },

    // 第 3 关：迷宫式布局
    (add) => {
      for (let c = 5; c < COLS - 5; c++) {
        add(c, 5, 'brick');
        add(c, 14, 'brick');
      }
      for (let r = 6; r < ROWS - 6; r++) {
        if (r % 2 === 0) {
          add(5, r, 'brick');
          add(COLS - 6, r, 'brick');
        }
      }
    },

    // 第 4 关：斜向砖线与钢柱
    (add) => {
      for (let r = 4; r < ROWS - 6; r += 3) {
        for (let c = 4; c < COLS - 4; c++) {
          if ((c + r) % 5 === 0) add(c, r, 'brick');
        }
      }
      for (let r = 5; r < ROWS - 6; r += 3) {
        for (let c = 4; c < COLS - 4; c++) {
          if ((c + r) % 7 === 0) add(c, r, 'steel');
        }
      }
    },

    // 第 5 关：砖块堡垒群
    (add) => {
      const blocks = [
        [4, 4], [9, 4], [15, 4], [20, 4],
        [5, 9], [11, 9], [17, 9], [22, 9],
        [7, 13], [14, 13], [19, 13]
      ];

      for (const [c, r] of blocks) {
        add(c, r, 'brick');
        add(c + 1, r, 'brick');
        add(c, r + 1, 'steel');
        add(c + 1, r + 1, 'brick');
      }
    }
  ];

  function buildMap(level) {
    const walls = [];
    const cells = new Map();

    function add(c, r, type) {
      if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return;
      const key = `${c},${r}`;
      const existing = cells.get(key);

      if (existing) {
        if (type === 'steel') existing.type = 'steel';
        return;
      }

      const wall = { x: c * TILE, y: r * TILE, type, active: true };
      cells.set(key, wall);
      walls.push(wall);
    }

    function clearCell(c, r) {
      const wall = cells.get(`${c},${r}`);
      if (wall) wall.active = false;
    }

    // 地图边框
    for (let c = 0; c < COLS; c++) {
      add(c, 0, 'steel');
      add(c, ROWS - 1, 'steel');
    }
    for (let r = 1; r < ROWS - 1; r++) {
      add(0, r, 'steel');
      add(COLS - 1, r, 'steel');
    }

    // 关卡布局
    const layout = LEVEL_LAYOUTS[(level - 1) % LEVEL_LAYOUTS.length];
    layout(add);

    // 基地周围的砖墙保护
    const baseCol = BASE.x / TILE;
    const baseRow = BASE.y / TILE;
    for (let c = baseCol - 1; c <= baseCol + 2; c++) {
      add(c, baseRow - 1, 'brick');
    }
    add(baseCol - 1, baseRow, 'brick');
    add(baseCol + 2, baseRow, 'brick');
    add(baseCol - 1, baseRow + 1, 'brick');
    add(baseCol + 2, baseRow + 1, 'brick');

    // 敌人出生点和玩家出生点不保留墙体
    for (const c of ENEMY_SPAWN_COLS) {
      clearCell(c, 1);
      clearCell(c, 2);
    }
    for (const spawn of [PLAYER_SPAWN, PLAYER_SPAWN_ALT]) {
      clearCell(Math.floor(spawn.x / TILE), Math.floor(spawn.y / TILE));
    }

    return walls;
  }

  /* ============================================================
     粒子、浮动分数、屏幕震动
     ============================================================ */

  function spawnParticles(x, y, color, count = 10, power = 1) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const velocity = (0.5 + Math.random() * 2.8) * power;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity - 0.4,
        color,
        life: 18 + Math.random() * 22,
        maxLife: 40,
        size: 1.8 + Math.random() * 2.6
      });
    }
  }

  function addPopup(x, y, text, color = '#ffe38a') {
    state.popups.push({
      x,
      y,
      text,
      color,
      life: 48,
      maxLife: 48
    });
  }

  function updateEffects() {
    for (const particle of state.particles) {
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.vy += 0.035;
      particle.vx *= 0.995;
      particle.life--;
    }
    state.particles = state.particles.filter((particle) => particle.life > 0);

    for (const popup of state.popups) {
      popup.y -= 0.55;
      popup.life--;
    }
    state.popups = state.popups.filter((popup) => popup.life > 0);

    if (state.shake > 0.2) {
      state.shake *= 0.9;
    } else {
      state.shake = 0;
    }
  }

  /* ============================================================
     游戏状态切换
     ============================================================ */

  function initLevel(power = 0) {
    state.base = {
      x: BASE.x,
      y: BASE.y,
      w: BASE.w,
      h: BASE.h,
      alive: true
    };

    state.walls = buildMap(state.level);
    state.enemies = [];
    state.bullets = [];
    state.powerUps = [];
    state.particles = [];
    state.popups = [];

    state.remaining = 20 + (state.level - 1) * 4;
    state.spawnTimer = 30;
    state.spawnDelay = Math.max(42, 120 - (state.level - 1) * 12);
    state.maxOnField = Math.min(3 + state.level, 8);
    state.freezeTimer = 0;
    state.respawnTimer = 0;
    state.shield = 0;
    state.shake = 0;
    state.lastBonus = 0;

    state.player = new Tank(PLAYER_SPAWN.x, PLAYER_SPAWN.y, DIR.UP, {
      isPlayer: true,
      power
    });
    state.player.alive = true;

    updateHud();
  }

  function enterPlaying() {
    state.mode = 'playing';
    state.accumulator = 0;
    state.lastTime = performance.now();
    clearInput();
    hideOverlay();
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    updateHud();
  }

  function startNewGame() {
    state.bestAtStart = state.best;
    state.score = 0;
    state.lives = 3;
    state.level = 1;

    initLevel(0);
    state.shield = 90;

    ensureAudio();
    sfx.click();
    enterPlaying();
  }

  function pauseGame() {
    if (state.mode !== 'playing') return;
    state.mode = 'paused';
    clearInput();
    showPauseOverlay();
  }

  function resumeGame() {
    if (state.mode !== 'paused') return;
    state.mode = 'playing';
    state.accumulator = 0;
    state.lastTime = performance.now();
    clearInput();
    hideOverlay();
    sfx.click();
  }

  function nextLevel() {
    if (state.mode !== 'levelclear') return;

    const power = state.player ? state.player.power : 0;
    state.level++;
    initLevel(power);
    state.shield = 90;

    sfx.click();
    enterPlaying();
  }

  function handlePrimaryAction() {
    if (state.mode === 'ready' || state.mode === 'gameover') {
      startNewGame();
    } else if (state.mode === 'paused') {
      resumeGame();
    } else if (state.mode === 'levelclear') {
      nextLevel();
    }
  }

  function handleSecondaryAction() {
    if (state.mode === 'paused') {
      startNewGame();
    }
  }

  function addScore(points) {
    if (!points) return;
    state.score += points;

    if (state.score > state.best) {
      state.best = state.score;
      saveBest(state.best);
    }
  }

  function endGame(reason) {
    if (state.mode === 'gameover') return;

    state.mode = 'gameover';
    state.bullets = [];
    state.freezeTimer = 0;
    state.respawnTimer = 0;
    state.shield = 0;
    clearInput();
    updateHud();
    showGameOverOverlay(reason);
    sfx.gameOver();
  }

  function levelClear() {
    if (state.mode !== 'playing') return;

    state.lastBonus = 500 + state.level * 100;
    state.mode = 'levelclear';
    state.bullets = [];
    state.powerUps = [];
    state.freezeTimer = 0;
    state.respawnTimer = 0;
    state.shield = 0;
    clearInput();

    addScore(state.lastBonus);
    updateHud();
    showLevelClearOverlay();
    sfx.levelClear();
  }

  /* ============================================================
     玩家死亡 / 复活
     ============================================================ */

  function choosePlayerSpawn() {
    const points = [PLAYER_SPAWN, PLAYER_SPAWN_ALT];
    const free = points.filter((spawn) => {
      return !state.enemies.some((enemy) => {
        return enemy.alive && Math.abs(enemy.x - spawn.x) < 54 && Math.abs(enemy.y - spawn.y) < 54;
      });
    });

    if (free.length > 0) {
      return free[Math.floor(Math.random() * free.length)];
    }
    return points[Math.floor(Math.random() * points.length)];
  }

  function respawnPlayer() {
    const player = state.player;
    const spawn = choosePlayerSpawn();

    player.x = spawn.x;
    player.y = spawn.y;
    player.dir = DIR.UP;
    player.alive = true;
    player.power = 0;
    player.shootDelay = FIRE_DELAYS[0];
    player.shootCooldown = 0;
    player.hitFlash = 0;
    player.spawnFlash = 0;

    state.shield = 100;
    state.respawnTimer = 0;
    sfx.shield();
    updateHud();
  }

  function killPlayer() {
    const player = state.player;
    if (!player || !player.alive) return;

    player.alive = false;
    player.power = 0;
    player.shootDelay = FIRE_DELAYS[0];
    player.shootCooldown = 0;

    state.lives--;
    state.shield = 0;
    state.shake = Math.max(state.shake, 13);

    spawnParticles(player.x, player.y, '#5ff2b3', 28, 1.3);
    spawnParticles(player.x, player.y, '#ffd166', 16, 1);
    sfx.playerDown();

    if (state.lives > 0) {
      state.respawnTimer = 60;
    } else {
      state.respawnTimer = 0;
    }

    updateHud();
  }

  /* ============================================================
     敌人 AI
     ============================================================ */

  function countLiveEnemies() {
    let count = 0;
    for (const enemy of state.enemies) {
      if (enemy.alive) count++;
    }
    return count;
  }

  function pickEnemyType() {
    const fastChance = Math.min(0.34, Math.max(0, (state.level - 1) * 0.08));
    const heavyChance = Math.min(0.22, Math.max(0, (state.level - 2) * 0.05));
    const roll = Math.random();

    if (roll < heavyChance) return 'heavy';
    if (roll < heavyChance + fastChance) return 'fast';
    return 'basic';
  }

  function tanksOverlapAt(x, y) {
    const tanks = [state.player, ...state.enemies];
    for (const tank of tanks) {
      if (!tank || !tank.alive) continue;
      if (rectsOverlap(
        x - COLLISION_HALF, y - COLLISION_HALF,
        COLLISION_HALF * 2, COLLISION_HALF * 2,
        tank.x - tank.collisionHalf, tank.y - tank.collisionHalf,
        tank.collisionHalf * 2, tank.collisionHalf * 2
      )) {
        return true;
      }
    }
    return false;
  }

  function spawnEnemy() {
    if (state.remaining <= 0 || state.enemies.filter((enemy) => enemy.alive).length >= state.maxOnField) {
      return false;
    }

    const columns = [...ENEMY_SPAWN_COLS];
    for (let i = columns.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [columns[i], columns[j]] = [columns[j], columns[i]];
    }

    for (const column of columns) {
      const x = column * TILE + TILE / 2;
      const y = ENEMY_SPAWN_Y;

      if (tanksOverlapAt(x, y)) continue;

      const type = pickEnemyType();
      const enemy = new Tank(x, y, DIR.DOWN, { type });
      state.enemies.push(enemy);
      state.remaining--;
      return true;
    }

    return false;
  }

  function getEnemyTarget(enemy) {
    const player = state.player;
    const base = state.base;

    if (enemy.targetMode === 'player' && player && player.alive) {
      return { x: player.x, y: player.y };
    }

    if (base && base.alive) {
      return { x: base.x + base.w / 2, y: base.y + base.h / 2 };
    }

    if (player && player.alive) {
      return { x: player.x, y: player.y };
    }

    return null;
  }

  function chooseEnemyDirection(enemy) {
    const target = getEnemyTarget(enemy);
    if (!target) return;

    if (Math.random() < 0.1) {
      enemy.dir = Math.floor(Math.random() * 4);
      return;
    }

    const options = [];

    for (let dir = 0; dir < 4; dir++) {
      const aheadX = enemy.x + DX[dir] * TILE;
      const aheadY = enemy.y + DY[dir] * TILE;
      const reason = enemy.blockReasonAt(aheadX, aheadY);
      const distance = Math.abs(target.x - aheadX) + Math.abs(target.y - aheadY);
      const forwardBonus = dir === enemy.dir ? -16 : 0;

      let penalty = 0;
      if (reason === 'steel') penalty = 650;
      else if (reason === 'tank') penalty = 145;
      else if (reason === 'base') penalty = 80;
      else if (reason === 'brick') penalty = 28;

      options.push({
        dir,
        cost: distance + penalty + forwardBonus + Math.random() * 14
      });
    }

    options.sort((a, b) => a.cost - b.cost);
    enemy.dir = options[0].dir;
  }

  function updateEnemy(enemy) {
    enemy.tick();

    if (state.freezeTimer > 0) return;

    if (--enemy.targetTimer <= 0) {
      const player = state.player;
      enemy.targetMode = player && player.alive && Math.random() < 0.56 ? 'player' : 'base';
      enemy.targetTimer = 180 + Math.random() * 240;
      enemy.aiTimer = 0;
    }

    if (--enemy.aiTimer <= 0) {
      chooseEnemyDirection(enemy);
      enemy.aiTimer = 34 + Math.random() * 42;
    }

    const moved = enemy.tryMove(enemy.dir);
    if (moved) {
      enemy.stuck = 0;
    } else {
      enemy.stuck++;
      if (enemy.stuck >= 5) {
        chooseEnemyDirection(enemy);
        enemy.aiTimer = 24 + Math.random() * 28;
        enemy.stuck = 0;
      }
    }

    const target = getEnemyTarget(enemy);
    let shootChance = 0.006;

    if (target) {
      const distanceX = Math.abs(target.x - enemy.x);
      const distanceY = Math.abs(target.y - enemy.y);
      if (distanceX < enemy.size || distanceY < enemy.size) {
        shootChance = 0.028;
      }
    }

    if (!moved) shootChance = Math.max(shootChance, 0.04);

    const aheadReason = enemy.blockReasonAt(
      enemy.x + DX[enemy.dir] * TILE,
      enemy.y + DY[enemy.dir] * TILE
    );
    if (aheadReason === 'brick' || aheadReason === 'base') {
      shootChance = Math.max(shootChance, 0.085);
    }

    if (Math.random() < shootChance) enemy.shoot();
  }

  /* ============================================================
     道具
     ============================================================ */

  function spawnPowerUp(x, y) {
    const type = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
    const cellX = Math.floor(x / TILE) * TILE + TILE / 2;
    const cellY = Math.floor(y / TILE) * TILE + TILE / 2;
    state.powerUps.push(new PowerUp(cellX, cellY, type));
  }

  function applyPowerUp(type) {
    const player = state.player;

    if (type === 'life') {
      state.lives = Math.min(MAX_LIVES, state.lives + 1);
      addPopup(player.x, player.y - 20, '生命 +1', '#5ff2b3');
    } else if (type === 'bomb') {
      destroyAllEnemies();
      addPopup(player.x, player.y - 20, '全屏轰炸', '#ff8b9a');
      state.shake = Math.max(state.shake, 12);
      sfx.bomb();
    } else if (type === 'freeze') {
      state.freezeTimer = Math.max(state.freezeTimer, FREEZE_TIME);
      addPopup(player.x, player.y - 20, '敌军冻结', '#7dd3fc');
      sfx.freeze();
    } else if (type === 'star') {
      if (player && player.power < MAX_FIRE_LEVEL) {
        player.power++;
        player.shootDelay = FIRE_DELAYS[player.power];
        addPopup(player.x, player.y - 20, '火力提升', '#ffd166');
      } else {
        addScore(200);
        addPopup(player.x, player.y - 20, '火力已满 +200', '#ffd166');
      }
    }

    sfx.powerup();
    updateHud();
  }

  /* ============================================================
     伤害 / 击杀
     ============================================================ */

  function damageEnemy(enemy) {
    if (!enemy.alive) return;

    if (enemy.hp > 1) {
      enemy.hp--;
      enemy.hitFlash = 6;
      spawnParticles(enemy.x, enemy.y, '#f2d6ff', 5, 0.7);
      sfx.hit();
      return;
    }

    killEnemy(enemy, true);
  }

  function killEnemy(enemy, allowDrop) {
    if (!enemy.alive) return;

    enemy.alive = false;
    const points = enemy.scoreValue;
    addScore(points);
    addPopup(enemy.x, enemy.y - 8, `+${points}`, '#ffe38a');

    spawnParticles(enemy.x, enemy.y, enemy.color, 18, 1.2);
    spawnParticles(enemy.x, enemy.y, '#ffd166', 10, 0.9);
    state.shake = Math.max(state.shake, enemy.type === 'heavy' ? 8 : 5);
    sfx.explosion();

    if (allowDrop && Math.random() < enemy.dropChance) {
      spawnPowerUp(enemy.x, enemy.y);
    }
  }

  function destroyAllEnemies() {
    const targets = state.enemies.filter((enemy) => enemy.alive);
    for (const enemy of targets) {
      killEnemy(enemy, false);
    }
    updateHud();
  }

  /* ============================================================
     子弹碰撞 / 游戏主更新
     ============================================================ */

  function updateBullets() {
    for (const bullet of state.bullets) {
      if (!bullet.alive) continue;

      bullet.update();
      if (!bullet.alive) continue;

      if (bullet.isPlayer) {
        for (const enemy of state.enemies) {
          if (!enemy.alive) continue;

          if (rectsOverlap(
            bullet.x - bullet.size, bullet.y - bullet.size,
            bullet.size * 2, bullet.size * 2,
            enemy.x - enemy.half, enemy.y - enemy.half,
            enemy.size, enemy.size
          )) {
            bullet.alive = false;
            damageEnemy(enemy);
            break;
          }
        }
      } else {
        const player = state.player;
        if (player && player.alive && rectsOverlap(
          bullet.x - bullet.size, bullet.y - bullet.size,
          bullet.size * 2, bullet.size * 2,
          player.x - player.half, player.y - player.half,
          player.size, player.size
        )) {
          bullet.alive = false;

          if (state.shield > 0) {
            spawnParticles(bullet.x, bullet.y, '#7dd3fc', 4, 0.6);
            sfx.shield();
          } else {
            killPlayer();
          }
        }
      }
    }

    state.bullets = state.bullets.filter((bullet) => bullet.alive);
  }

  function updateSpawning() {
    if (state.freezeTimer > 0) return;

    state.spawnTimer++;

    if (state.spawnTimer >= state.spawnDelay) {
      state.spawnTimer = 0;

      if (state.remaining > 0 && state.enemies.filter((enemy) => enemy.alive).length < state.maxOnField) {
        spawnEnemy();
      }
    }
  }

  function updateGame() {
    state.time = (state.time || 0) + 1;

    if (state.freezeTimer > 0) state.freezeTimer--;
    if (state.shield > 0) state.shield--;

    const player = state.player;

    if (player && player.alive) {
      const dir = getDirectionFromInput();

      if (dir !== null) {
        player.dir = dir;
        player.tryMove(dir);
      }

      player.tick();

      if (isFiring()) player.shoot();
    } else if (state.respawnTimer > 0) {
      state.respawnTimer--;
      if (state.respawnTimer === 0) respawnPlayer();
    }

    updateSpawning();

    for (const enemy of state.enemies) {
      if (enemy.alive) updateEnemy(enemy);
    }

    updateBullets();

    if (state.mode !== 'playing') {
      updateHud();
      return;
    }

    if (!state.base.alive) {
      endGame('base');
      return;
    }

    if (state.lives <= 0) {
      endGame('lives');
      return;
    }

    if (state.remaining <= 0 && countLiveEnemies() === 0) {
      levelClear();
      return;
    }

    for (const powerUp of state.powerUps) {
      if (powerUp.alive) powerUp.update();
    }
    state.powerUps = state.powerUps.filter((powerUp) => powerUp.alive);

    updateEffects();
    updateHud();
  }

  /* ============================================================
     绘制：背景、墙体、基地、子弹、粒子、文字
     ============================================================ */

  function drawBackground(time) {
    ctx.fillStyle = '#070c15';
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(
      W * 0.5, H * 0.44, 40,
      W * 0.5, H * 0.5, H * 0.8
    );
    glow.addColorStop(0, 'rgba(34, 64, 108, 0.25)');
    glow.addColorStop(1, 'rgba(7, 12, 21, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(116, 153, 220, 0.045)';
    for (let c = 0; c <= COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * TILE, 0);
      ctx.lineTo(c * TILE, H);
      ctx.stroke();
    }
    for (let r = 0; r <= ROWS; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * TILE);
      ctx.lineTo(W, r * TILE);
      ctx.stroke();
    }

    // 极淡的扫描线，增强街机感
    ctx.fillStyle = 'rgba(255, 255, 255, 0.012)';
    for (let y = 0; y < H; y += 4) {
      ctx.fillRect(0, y, W, 1);
    }
  }

  function drawWalls() {
    for (const wall of state.walls) {
      if (!wall.active) continue;

      if (wall.type === 'brick') {
        drawBrickWall(wall.x, wall.y);
      } else {
        drawSteelWall(wall.x, wall.y);
      }
    }
  }

  function drawBrickWall(x, y) {
    ctx.fillStyle = '#2a1115';
    roundRectPath(x, y, TILE, TILE, 2);
    ctx.fill();

    const cellX = Math.round(x / TILE);
    const cellY = Math.round(y / TILE);

    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const offset = (row + col + cellX + cellY) % 2;
        const bx = x + 2 + col * 14;
        const by = y + 2 + row * 14;

        ctx.fillStyle = offset === 0 ? '#b83c32' : '#9f2f2b';
        roundRectPath(bx, by, 12, 12, 1.5);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 142, 122, 0.42)';
        ctx.fillRect(bx, by, 12, 1.6);
        ctx.fillStyle = 'rgba(38, 8, 11, 0.38)';
        ctx.fillRect(bx, by + 10.2, 12, 1.8);
      }
    }
  }

  function drawSteelWall(x, y) {
    ctx.fillStyle = '#101b2b';
    roundRectPath(x, y, TILE, TILE, 2);
    ctx.fill();

    const gradient = ctx.createLinearGradient(x, y, x + TILE, y + TILE);
    gradient.addColorStop(0, '#52657f');
    gradient.addColorStop(0.48, '#29384c');
    gradient.addColorStop(1, '#192536');

    ctx.fillStyle = gradient;
    roundRectPath(x + 2, y + 2, TILE - 4, TILE - 4, 5);
    ctx.fill();

    ctx.strokeStyle = 'rgba(174, 199, 235, 0.22)';
    ctx.lineWidth = 1;
    roundRectPath(x + 2.5, y + 2.5, TILE - 5, TILE - 5, 5);
    ctx.stroke();

    ctx.fillStyle = '#b7c9e6';
    for (const [dx, dy] of [[7, 7], [23, 7], [7, 23], [23, 23]]) {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBase(time) {
    const base = state.base;
    if (!base) return;

    if (!base.alive) {
      ctx.fillStyle = '#111927';
      roundRectPath(base.x + 2, base.y + 2, base.w - 4, base.h - 4, 6);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 99, 117, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(base.x + 20, base.y + 7);
      ctx.lineTo(base.x + base.w - 20, base.y + base.h - 7);
      ctx.moveTo(base.x + base.w - 20, base.y + 7);
      ctx.lineTo(base.x + 20, base.y + base.h - 7);
      ctx.stroke();
      return;
    }

    const pulse = 0.5 + 0.5 * Math.sin(time * 3.4);

    ctx.save();
    ctx.shadowColor = 'rgba(255, 209, 102, 0.3)';
    ctx.shadowBlur = 12 + pulse * 6;
    ctx.fillStyle = '#101c2b';
    roundRectPath(base.x + 2, base.y + 2, base.w - 4, base.h - 4, 6);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = `rgba(255, 209, 102, ${0.55 + pulse * 0.25})`;
    ctx.lineWidth = 1.5;
    roundRectPath(base.x + 2.5, base.y + 2.5, base.w - 5, base.h - 5, 6);
    ctx.stroke();

    // 鹰形基地标志
    ctx.save();
    ctx.translate(base.x + base.w / 2, base.y + base.h / 2 + 1);
    ctx.fillStyle = `rgba(255, 209, 102, ${0.85 + pulse * 0.15})`;

    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(4, -3);
    ctx.lineTo(12, -5);
    ctx.lineTo(8, 2);
    ctx.lineTo(10, 8);
    ctx.lineTo(2, 6);
    ctx.lineTo(0, 9);
    ctx.lineTo(-2, 6);
    ctx.lineTo(-10, 8);
    ctx.lineTo(-8, 2);
    ctx.lineTo(-12, -5);
    ctx.lineTo(-4, -3);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#7d5a10';
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBullets() {
    for (const bullet of state.bullets) {
      if (!bullet.alive) continue;

      const color = bullet.isPlayer ? '#ffe27a' : '#ff6b7a';
      const trail = bullet.isPlayer ? 11 : 9;

      ctx.save();
      ctx.lineCap = 'round';

      ctx.strokeStyle = bullet.isPlayer
        ? 'rgba(255, 226, 122, 0.31)'
        : 'rgba(255, 107, 122, 0.26)';
      ctx.lineWidth = bullet.size * 1.8;
      ctx.beginPath();
      ctx.moveTo(bullet.x - DX[bullet.dir] * trail, bullet.y - DY[bullet.dir] * trail);
      ctx.lineTo(bullet.x, bullet.y);
      ctx.stroke();

      ctx.globalAlpha = 0.22;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, bullet.size * 2.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff7d8';
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, bullet.size * 0.76, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, bullet.size * 1.22, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }
  }

  function drawParticles() {
    for (const particle of state.particles) {
      const alpha = clamp(particle.life / 26, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.fillRect(
        particle.x - particle.size / 2,
        particle.y - particle.size / 2,
        particle.size,
        particle.size
      );
    }
    ctx.globalAlpha = 1;
  }

  function drawPopups() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 15px "Cascadia Mono", Consolas, monospace';

    for (const popup of state.popups) {
      const alpha = clamp(popup.life / popup.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(4, 8, 15, 0.65)';
      ctx.fillText(popup.text, popup.x + 1, popup.y + 1);
      ctx.fillStyle = popup.color;
      ctx.fillText(popup.text, popup.x, popup.y);
    }

    ctx.globalAlpha = 1;
    ctx.textBaseline = 'alphabetic';
  }

  function drawFreezeOverlay(time) {
    const seconds = Math.max(0, state.freezeTimer / 60).toFixed(1);

    ctx.save();
    ctx.fillStyle = 'rgba(80, 170, 255, 0.065)';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(6, 18, 33, 0.82)';
    roundRectPath(16, 15, 126, 30, 15);
    ctx.fill();

    ctx.strokeStyle = `rgba(125, 211, 252, ${0.38 + Math.sin(time * 5) * 0.12})`;
    ctx.lineWidth = 1;
    roundRectPath(16.5, 15.5, 125, 29, 14.5);
    ctx.stroke();

    ctx.fillStyle = '#b8ecff';
    ctx.font = '700 12px "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`冰冻 ${seconds}s`, 30, 35);
    ctx.restore();
  }

  function drawVignette() {
    const gradient = ctx.createRadialGradient(
      W / 2, H / 2, H * 0.34,
      W / 2, H / 2, H * 0.82
    );
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);
  }

  function drawRespawnHint() {
    ctx.save();
    ctx.fillStyle = 'rgba(4, 9, 17, 0.72)';
    roundRectPath(W / 2 - 92, H - 47, 184, 30, 15);
    ctx.fill();

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
    ctx.lineWidth = 1;
    roundRectPath(W / 2 - 92, H - 47, 184, 30, 15);
    ctx.stroke();

    ctx.fillStyle = '#bfeaff';
    ctx.font = '700 12px "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('重新部署中...', W / 2, H - 27);
    ctx.restore();
  }

  function draw(time) {
    ctx.clearRect(0, 0, W, H);

    drawBackground(time);

    ctx.save();

    if (state.shake > 0.2) {
      ctx.translate(
        (Math.random() - 0.5) * state.shake,
        (Math.random() - 0.5) * state.shake
      );
    }

    drawWalls();
    drawBase(time);

    for (const powerUp of state.powerUps) {
      powerUp.draw(time);
    }

    for (const enemy of state.enemies) {
      if (enemy.alive) enemy.draw(time);
    }

    if (state.player && state.player.alive) {
      state.player.draw(time);
    }

    drawBullets();
    drawParticles();
    drawPopups();

    if (state.freezeTimer > 0) drawFreezeOverlay(time);

    if (state.mode === 'playing' && state.player && !state.player.alive && state.respawnTimer > 0) {
      drawRespawnHint();
    }

    ctx.restore();

    drawVignette();
  }

  /* ============================================================
     输入
     ============================================================ */

  function handleKeyDown(event) {
    const key = event.key.toLowerCase();
    const isButton = event.target && typeof event.target.closest === 'function'
      ? Boolean(event.target.closest('button'))
      : false;

    if (isButton && (key === 'enter' || key === ' ')) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!GAME_KEYS.has(key)) return;

    event.preventDefault();

    if (event.repeat) return;

    const wasDown = pressed.has(key);
    pressed.add(key);

    if (!wasDown && DIR_KEYS[key] !== undefined) {
      dirOrder.push(key);
    }

    if (key === 'p' || key === 'escape') {
      if (state.mode === 'playing') pauseGame();
      else if (state.mode === 'paused') resumeGame();
      return;
    }

    if (key === 'enter') {
      if (state.mode !== 'playing') {
        ensureAudio();
        handlePrimaryAction();
      }
      return;
    }

    if (key === 'r') {
      startNewGame();
      return;
    }

    if (key === 'n') {
      if (state.mode === 'levelclear') {
        nextLevel();
      }
      return;
    }

    if (key === 'm') {
      toggleMute();
    }
  }

  function handleKeyUp(event) {
    const key = event.key.toLowerCase();

    if (!GAME_KEYS.has(key)) return;

    pressed.delete(key);

    if (DIR_KEYS[key] !== undefined) {
      const index = dirOrder.indexOf(key);
      if (index !== -1) dirOrder.splice(index, 1);
    }
  }

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);

  window.addEventListener('blur', () => {
    clearInput();
    if (state.mode === 'playing') pauseGame();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearInput();
      if (state.mode === 'playing') pauseGame();
    }
  });

  ui.primaryBtn.addEventListener('click', () => {
    ui.primaryBtn.blur();
    ensureAudio();
    handlePrimaryAction();
  });

  ui.secondaryBtn.addEventListener('click', () => {
    ui.secondaryBtn.blur();
    ensureAudio();
    handleSecondaryAction();
  });

  ui.soundBtn.addEventListener('click', () => {
    ui.soundBtn.blur();
    toggleMute();
  });

  /* ============================================================
     主循环
     ============================================================ */

  function frame(now) {
    const delta = Math.min(100, now - state.lastTime);
    state.lastTime = now;

    if (state.mode === 'playing') {
      state.accumulator += delta;
      let steps = 0;

      while (state.accumulator >= STEP && steps < 5 && state.mode === 'playing') {
        updateGame();
        state.accumulator -= STEP;
        steps++;
      }

      if (steps === 5) state.accumulator = 0;
    } else if (state.mode === 'gameover' || state.mode === 'levelclear') {
      state.accumulator += delta;
      let steps = 0;

      while (state.accumulator >= STEP && steps < 3) {
        updateEffects();
        state.accumulator -= STEP;
        steps++;
      }

      if (steps === 3) state.accumulator = 0;
    } else {
      state.accumulator = 0;
    }

    draw(now / 1000);
    requestAnimationFrame(frame);
  }

  /* ============================================================
     画布缩放（高分屏适配）
     ============================================================ */

  function resizeCanvas() {
    const rect = ui.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(rect.width * dpr));
    const pixelHeight = Math.max(1, Math.round(rect.height * dpr));

    if (ui.canvas.width !== pixelWidth || ui.canvas.height !== pixelHeight) {
      ui.canvas.width = pixelWidth;
      ui.canvas.height = pixelHeight;
    }

    ctx.setTransform(
      pixelWidth / W, 0,
      0, pixelHeight / H,
      0, 0
    );
    ctx.imageSmoothingEnabled = true;
  }

  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => resizeCanvas());
    observer.observe(ui.canvas);
  }
  window.addEventListener('resize', resizeCanvas);

  /* ============================================================
     初始化
     ============================================================ */

  function initialize() {
    resizeCanvas();
    updateSoundButton();

    state.mode = 'ready';
    state.score = 0;
    state.lives = 3;
    state.level = 1;
    state.bestAtStart = state.best;

    initLevel(0);
    state.shield = 0;
    state.mode = 'ready';
    updateHud();
    showStartOverlay();

    state.lastTime = performance.now();
    requestAnimationFrame(frame);
  }

  if (new URLSearchParams(location.search).has('debug')) {
    window.__tankBattle = {
      snapshot() {
        return {
          mode: state.mode,
          score: state.score,
          best: state.best,
          lives: state.lives,
          level: state.level,
          remaining: state.remaining,
          enemies: state.enemies.filter((enemy) => enemy.alive).length,
          bullets: state.bullets.length,
          powerUps: state.powerUps.length,
          power: state.player ? state.player.power : null,
          player: state.player
            ? { x: state.player.x, y: state.player.y, alive: state.player.alive }
            : null,
          baseAlive: state.base ? state.base.alive : null,
          freeze: state.freezeTimer,
          shield: state.shield,
          respawn: state.respawnTimer
        };
      },
      start: startNewGame,
      pause: pauseGame,
      resume: resumeGame,
      next: nextLevel,
      end: endGame,
      getState() {
        return state;
      },
      grantPower(type) {
        applyPowerUp(type);
      },
      triggerPlayerDeath() {
        killPlayer();
      }
    };
  }

  initialize();
})();
