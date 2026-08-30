/**
 * SpaceInvadersPanel — fully playable retro arcade easter egg.
 * =================================================================================
 *
 * Easter egg (user request): the Space Invaders animated backdrop has a player
 * cannon that patrols the bottom of the screen. Tapping that ship opens this
 * panel fullscreen with a complete, playable Space Invaders game.
 *
 * Theme: the player ship is a pixel-art version of the Trip Dialer robot
 * mascot (robot.svg), and the alien fleet is hiking/nature themed — crows,
 * mosquitoes, marmots — with stone-cairn bunkers and a hot-air balloon bonus
 * UFO. Pixel sprites are drawn from string grids, so no image assets load.
 *
 * Features:
 *   - Full arcade rules: marching + descending alien fleet, player laser,
 *     alien bombs, eroding cairn bunkers, balloon UFO bonus, waves/levels
 *     that speed up, 3 lives, score + persisted hi-score.
 *   - Keyboard (←/→ or A/D move, Space/↑ fire, P pause, Enter start/restart,
 *     M mute) and touch controls (on-screen ◀ ▶ + FIRE, 44px targets).
 *   - Tiny WebAudio synth (laser, explosion, alien step, UFO) with a mute
 *     toggle; audio context created lazily on first user gesture.
 *   - Hi-score persisted via TripDialedStorage under `td_si_hiscore`
 *     (documented owner: SpaceInvadersPanel easter egg).
 *
 * GAS include-pipeline safe — NO `import` statements (matches the other
 * src/panels/*.mjs files inlined into index-shell.html). Window bridge:
 * `window.SpaceInvadersPanel` (allowlisted in
 * scripts/window-namespace-repo-baseline.json).
 */

var SI_PANEL_ID = 'space-invaders';
var SI_HISCORE_KEY = 'td_si_hiscore';

var _siT = typeof window !== 'undefined' && typeof window.globalT === 'function'
  ? function (k, fb) { return window.globalT(k) || fb || k; }
  : function (k, fb) { return fb || k; };

/* ── Pixel sprites (string grids; '.' = transparent) ────────────────────── */
var _siSprite = function (palette, rows) {
  return { palette: palette, rows: rows, w: rows[0].length, h: rows.length };
};

// Player ship — the Trip Dialer robot (teal/cyan screen face, metal body).
var _siRobotSprite = _siSprite({
  '.': null, '1': '#EBF1F5', '2': '#7C8E9E', '3': '#556575', '4': '#00F2FE', '5': '#4FACFE'
}, [
  '.....5.....',
  '....151....',
  '...15551...',
  '..1555551..',
  '.155555551.',
  '14455555441',
  '15555555551',
  '15522222551',
  '.3.5...5.3.',
  '..3.....3..'
]);

// Crow (top row, 30 pts) — dark, fast.
var _siCrowSprite = _siSprite({
  '.': null, '1': '#5B21B6', '2': '#A855F7'
}, [
  '...11...',
  '..1..1..',
  '.111111.',
  '11111111',
  '11111111',
  '1.1111.1',
  '11.11.11',
  '..1..1..'
]);

// Mosquito (middle rows, 20 pts) — lime green.
var _siMosquitoSprite = _siSprite({
  '.': null, '1': '#84CC16', '2': '#3F6212'
}, [
  '...11...',
  '..1..1..',
  '.111111.',
  '11111111',
  '.11..11.',
  '..1..1..',
  '1.1..1.1',
  '..1..1..'
]);

// Marmot (bottom rows, 10 pts) — trail critter.
var _siMarmotSprite = _siSprite({
  '.': null, '1': '#B45309', '2': '#78350F'
}, [
  '..11.11.',
  '.1111111',
  '11111111',
  '11111111',
  '11111111',
  '11.11.11',
  '1..1.1..',
  '1..1.1..'
]);

// Balloon UFO (bonus) — hot-air balloon crossing the top.
var _siBalloonSprite = _siSprite({
  '.': null, '1': '#EF4444', '2': '#7F1D1D', '3': '#FCA5A5'
}, [
  '..1111..',
  '.131131.',
  '11111111',
  '11111111',
  '.1.33.1.',
  '..1..1..',
  '..2222..'
]);

// Stone cairn bunker pixel (drawn 22x12 from this 11x6 grid at 2x).
var _siCairnGrid = [
  '....1111....',
  '...111111...',
  '..11111111..',
  '.1111111111.',
  '111111111111',
  '111111111111'
];

var _siPixelScale = 3; // each sprite cell rendered at 3x3 logical px

/* ── Engine ─────────────────────────────────────────────────────────────── */
function _siCreateGame(opts) {
  var o = opts || {};
  return {
    status: 'ready',            // ready | playing | paused | gameover | waveclear
    level: 1,
    score: 0,
    hiScore: typeof o.hiScore === 'number' ? o.hiScore : 0,
    lives: 3,
    player: { x: 0, w: _siRobotSprite.w * _siPixelScale, h: _siRobotSprite.h * _siPixelScale, invuln: 0 },
    playerLaser: null,          // { x, y, w, h }
    bombs: [],                  // alien bombs
    fleet: [],                  // alive aliens
    fleetDir: 1,
    fleetStepMs: 900,           // current step interval
    fleetTimer: 0,
    bunkers: [],
    ufo: null,                  // { x, y, dir, active, timer }
    ufoTimer: 0,
    waveClearTimer: 0,
    fireCooldown: 0,
    overTimer: 0,
    width: 480,
    height: 560,
    groundY: 520
  };
}

function _siSpriteBuffer(sprite, scale) {
  var s = scale || _siPixelScale;
  var rows = sprite.rows;
  var cols = rows[0].length;
  var buf = [];
  for (var y = 0; y < rows.length; y++) {
    for (var x = 0; x < cols; x++) {
      var ch = rows[y][x];
      if (ch === '.' || !sprite.palette[ch]) continue;
      var color = sprite.palette[ch];
      for (var yy = 0; yy < s; yy++) {
        for (var xx = 0; xx < s; xx++) {
          buf.push({ x: x * s + xx, y: y * s + yy, color: color });
        }
      }
    }
  }
  return buf;
}

// Precompute pixel buffers once.
var _siRobotPixels = _siSpriteBuffer(_siRobotSprite);
var _siCrowPixels = _siSpriteBuffer(_siCrowSprite);
var _siMosquitoPixels = _siSpriteBuffer(_siMosquitoSprite);
var _siMarmotPixels = _siSpriteBuffer(_siMarmotSprite);
var _siBalloonPixels = _siSpriteBuffer(_siBalloonSprite);

var _siAlienTypes = [
  { type: 'crow', pts: 30, sprite: _siCrowSprite },
  { type: 'crow', pts: 30, sprite: _siCrowSprite },
  { type: 'mosquito', pts: 20, sprite: _siMosquitoSprite },
  { type: 'marmot', pts: 10, sprite: _siMarmotSprite },
  { type: 'marmot', pts: 10, sprite: _siMarmotSprite }
];

function _siStartWave(state, level) {
  var lvl = level || 1;
  state.level = lvl;
  state.fleet = [];
  state.bombs = [];
  state.playerLaser = null;
  state.ufo = null;
  state.ufoTimer = 3000;
  state.fleetDir = 1;
  state.waveClearTimer = 0;
  // 11 columns x 5 rows, classic grid.
  var cols = 11;
  var cellW = _siCrowSprite.w * _siPixelScale + 8;
  var cellH = _siCrowSprite.h * _siPixelScale + 6;
  var originX = (state.width - (cols * cellW - 8)) / 2;
  var originY = 70;
  for (var row = 0; row < _siAlienTypes.length; row++) {
    var t = _siAlienTypes[row];
    for (var col = 0; col < cols; col++) {
      state.fleet.push({
        type: t.type,
        pts: t.pts,
        sprite: t.sprite,
        row: row,
        col: col,
        alive: true,
        x: originX + col * cellW,
        y: originY + row * cellH
      });
    }
  }
  state.fleetStepMs = Math.max(180, 900 - (lvl - 1) * 90);
  state.fleetTimer = 0;
  state.status = 'playing';
}

function _siPlayerMove(state, dir) {
  var speed = 4.2;
  state.player.x += dir * speed;
  var half = state.player.w / 2;
  if (state.player.x < half) state.player.x = half;
  if (state.player.x > state.width - half) state.player.x = state.width - half;
}

function _siPlayerFire(state) {
  if (state.status !== 'playing' || state.playerLaser) return false;
  if (state.fireCooldown > 0) return false;
  var lw = 3, lh = 18;
  state.playerLaser = {
    x: state.player.x - lw / 2,
    y: state.player.y - lh,
    w: lw, h: lh, speed: 6.5
  };
  state.fireCooldown = 260;
  return true;
}

function _siSpawnBomb(state) {
  // Pick a random column with at least one alive alien; fire from the lowest
  // alien in that column (classic rules).
  var byCol = {};
  var any = false;
  for (var i = 0; i < state.fleet.length; i++) {
    var a = state.fleet[i];
    if (!a.alive) continue;
    any = true;
    if (!byCol[a.col] || a.y > byCol[a.col].y) byCol[a.col] = a;
  }
  if (!any) return null;
  var cols = Object.keys(byCol);
  var src = byCol[cols[Math.floor(Math.random() * cols.length)]];
  var bw = 5, bh = 9;
  state.bombs.push({
    x: src.x + (src.sprite.w * _siPixelScale) / 2 - bw / 2,
    y: src.y + src.sprite.h * _siPixelScale,
    w: bw, h: bh, speed: 2.4 + Math.min(2.2, state.level * 0.25)
  });
  return state.bombs[state.bombs.length - 1];
}

function _siSpawnUfo(state) {
  var w = _siBalloonSprite.w * _siPixelScale;
  var fromLeft = Math.random() < 0.5;
  state.ufo = {
    x: fromLeft ? -w : state.width,
    y: 40,
    dir: fromLeft ? 1 : -1,
    active: true,
    speed: 1.6,
    w: w, h: _siBalloonSprite.h * _siPixelScale
  };
}

function _siStep(state, dtMs) {
  if (state.status === 'paused' || state.status === 'ready' || state.status === 'gameover') return [];
  var events = [];
  var dt = dtMs;

  if (state.status === 'waveclear') {
    state.waveClearTimer -= dt;
    if (state.waveClearTimer <= 0) _siStartWave(state, state.level + 1);
    return events;
  }

  if (state.status !== 'playing') return events;

  // Fire cooldown tick.
  if (state.fireCooldown > 0) state.fireCooldown -= dt;
  // Player invulnerability tick.
  if (state.player.invuln > 0) state.player.invuln -= dt;

  // Wave-clear check: the LAST alien can be killed by the laser mid-frame,
  // long before the next march step — flip to waveclear immediately so the
  // player sees the wave banner without up to a second of dead air.
  var fleetAlive = 0;
  for (var fc = 0; fc < state.fleet.length; fc++) if (state.fleet[fc].alive) fleetAlive++;
  if (fleetAlive === 0) {
    state.status = 'waveclear';
    state.waveClearTimer = 1200;
    state.score += 100 * state.level; // wave bonus
    return [{ e: 'waveclear' }];
  }

  // Alien fleet marching.
  state.fleetTimer += dt;
  var stepMs = state.fleetStepMs;
  while (state.fleetTimer >= stepMs) {
    state.fleetTimer -= stepMs;
    // Speed up as aliens die (classic: fewer aliens → faster).
    var aliveCount = 0;
    var edge = null;
    for (var i = 0; i < state.fleet.length; i++) {
      var a = state.fleet[i];
      if (!a.alive) continue;
      aliveCount++;
      var aw = a.sprite.w * _siPixelScale;
      if (edge === null) edge = { min: a.x, max: a.x + aw };
      if (a.x < edge.min) edge.min = a.x;
      if (a.x + aw > edge.max) edge.max = a.x + aw;
    }
    if (aliveCount === 0) {
      // Wave cleared.
      state.status = 'waveclear';
      state.waveClearTimer = 1200;
      state.score += 100 * state.level; // wave bonus
      events.push({ e: 'waveclear' });
      break;
    }
    var margin = 14;
    var hitEdge = (state.fleetDir > 0 && edge.max >= state.width - margin) ||
                  (state.fleetDir < 0 && edge.min <= margin);
    if (hitEdge) {
      state.fleetDir *= -1;
      for (var d = 0; d < state.fleet.length; d++) {
        if (state.fleet[d].alive) state.fleet[d].y += 16;
      }
      // Reaching the player row costs a life (classic).
      var ground = state.groundY - state.player.h;
      var reached = false;
      for (var g = 0; g < state.fleet.length; g++) {
        if (state.fleet[g].alive && state.fleet[g].y >= ground - 6) { reached = true; break; }
      }
      if (reached) {
        events.push({ e: 'aliensReached' });
        _siHitPlayer(state, events);
      }
    } else {
      var dx = state.fleetDir * (state.level >= 5 ? 16 : 12);
      for (var m = 0; m < state.fleet.length; m++) {
        if (state.fleet[m].alive) state.fleet[m].x += dx;
      }
    }
    events.push({ e: 'step' });
    // Dynamic speed: base interval shrinks with kills.
    var base = Math.max(180, 900 - (state.level - 1) * 90);
    var speedup = (55 - aliveCount) * 4; // 55 aliens → 0, 1 alien → ~216ms faster
    state.fleetStepMs = Math.max(120, base - speedup);
  }

  // Player laser movement + collision.
  if (state.playerLaser) {
    var pl = state.playerLaser;
    pl.y -= pl.speed * (dt / 16.666);
    if (pl.y + pl.h < 0) {
      state.playerLaser = null;
    } else {
      // vs fleet.
      var killed = null;
      for (var k = 0; k < state.fleet.length; k++) {
        var al = state.fleet[k];
        if (!al.alive) continue;
        var aw2 = al.sprite.w * _siPixelScale, ah2 = al.sprite.h * _siPixelScale;
        if (pl.x < al.x + aw2 && pl.x + pl.w > al.x && pl.y < al.y + ah2 && pl.y + pl.h > al.y) {
          al.alive = false;
          killed = al;
          break;
        }
      }
      if (killed) {
        state.playerLaser = null;
        state.score += killed.pts;
        events.push({ e: 'kill', pts: killed.pts, type: killed.type });
      } else if (state.ufo && state.ufo.active &&
                 pl.x < state.ufo.x + state.ufo.w && pl.x + pl.w > state.ufo.x &&
                 pl.y < state.ufo.y + state.ufo.h && pl.y + pl.h > state.ufo.y) {
        state.playerLaser = null;
        var bonus = 50 + Math.floor(Math.random() * 5) * 50; // 50..250
        state.score += bonus;
        state.ufo.active = false;
        state.ufo = null;
        events.push({ e: 'ufo', pts: bonus });
      } else {
        // vs bunkers.
        if (_siLaserHitsBunker(state, pl)) state.playerLaser = null;
      }
    }
  }

  // Alien bombs.
  if (state.bombs.length > 0 || Math.random() < 0.006 + state.level * 0.0015) {
    if (Math.random() < 0.02 + state.level * 0.003) _siSpawnBomb(state);
  }
  var aliveFleet = 0;
  for (var af = 0; af < state.fleet.length; af++) if (state.fleet[af].alive) aliveFleet++;
  if (aliveFleet > 0 && Math.random() < 0.004 + state.level * 0.002) _siSpawnBomb(state);

  var nextBombs = [];
  for (var b = 0; b < state.bombs.length; b++) {
    var bomb = state.bombs[b];
    bomb.y += bomb.speed * (dt / 16.666);
    if (bomb.y > state.height) continue; // off-screen
    // vs bunkers.
    if (_siBombHitsBunker(state, bomb)) continue;
    // vs player.
    var px = state.player.x - state.player.w / 2;
    if (state.player.invuln <= 0 &&
        bomb.x < px + state.player.w && bomb.x + bomb.w > px &&
        bomb.y < state.player.y + state.player.h && bomb.y + bomb.h > state.player.y) {
      _siHitPlayer(state, events);
      continue;
    }
    nextBombs.push(bomb);
  }
  state.bombs = nextBombs;

  // UFO cruise.
  if (state.ufo && state.ufo.active) {
    state.ufo.x += state.ufo.dir * state.ufo.speed * (dt / 16.666);
    if ((state.ufo.dir > 0 && state.ufo.x > state.width) ||
        (state.ufo.dir < 0 && state.ufo.x + state.ufo.w < 0)) {
      state.ufo = null;
    }
  } else {
    state.ufoTimer -= dt;
    if (state.ufoTimer <= 0) {
      _siSpawnUfo(state);
      state.ufoTimer = 14000 + Math.random() * 8000;
    }
  }

  return events;
}

function _siLaserHitsBunker(state, laser) {
  for (var i = 0; i < state.bunkers.length; i++) {
    var bu = state.bunkers[i];
    if (bu.alive && laser.x < bu.x + bu.w && laser.x + laser.w > bu.x &&
        laser.y < bu.y + bu.h && laser.y + laser.h > bu.y) {
      _siErodeBunker(bu, laser.x - bu.x, laser.y - bu.y, 3);
      return true;
    }
  }
  return false;
}

function _siBombHitsBunker(state, bomb) {
  for (var i = 0; i < state.bunkers.length; i++) {
    var bu = state.bunkers[i];
    if (bu.alive && bomb.x < bu.x + bu.w && bomb.x + bomb.w > bu.x &&
        bomb.y < bu.y + bu.h && bomb.y + bomb.h > bu.y) {
      _siErodeBunker(bu, bomb.x - bu.x, bomb.y - bu.y, 4);
      return true;
    }
  }
  return false;
}

function _siErodeBunker(bunker, localX, localY, radius) {
  var er = radius || 3;
  var hit = false;
  for (var dy = -er; dy <= er; dy++) {
    for (var dx = -er; dx <= er; dx++) {
      var cx = Math.floor(localX / 2) + dx;
      var cy = Math.floor(localY / 2) + dy;
      if (cx < 0 || cy < 0 || cx >= bunker.grid[0].length || cy >= bunker.grid.length) continue;
      if (bunker.grid[cy][cx]) { bunker.grid[cy][cx] = 0; hit = true; }
    }
  }
  if (hit) {
    var any = false;
    for (var y = 0; y < bunker.grid.length; y++) {
      for (var x = 0; x < bunker.grid[y].length; x++) {
        if (bunker.grid[y][x]) { any = true; break; }
      }
      if (any) break;
    }
    if (!any) bunker.alive = false;
  }
  return hit;
}

function _siHitPlayer(state, events) {
  if (state.player.invuln > 0) return;
  state.lives--;
  state.player.invuln = 2200;
  state.playerLaser = null;
  state.bombs = [];
  events.push({ e: 'playerHit' });
  if (state.lives <= 0) {
    state.status = 'gameover';
    state.overTimer = 0;
    events.push({ e: 'gameover' });
  } else {
    state.player.x = state.width / 2;
  }
}

function _siBuildBunkers(state) {
  var bunkers = [];
  var bw = _siCairnGrid[0].length * 2;
  var bh = _siCairnGrid.length * 2;
  var gap = (state.width - 4 * bw) / 5;
  for (var i = 0; i < 4; i++) {
    var x = gap + i * (bw + gap);
    var y = state.groundY - 84;
    var grid = [];
    for (var gy = 0; gy < _siCairnGrid.length; gy++) {
      var row = [];
      for (var gx = 0; gx < _siCairnGrid[gy].length; gx++) {
        row.push(_siCairnGrid[gy][gx] === '1' ? 1 : 0);
      }
      grid.push(row);
    }
    bunkers.push({ x: x, y: y, w: bw, h: bh, grid: grid, alive: true });
  }
  state.bunkers = bunkers;
}

function _siStartGame(state) {
  state.score = 0;
  state.lives = 3;
  state.player.invuln = 0;
  state.player.x = state.width / 2;
  state.ufoTimer = 3000;
  _siBuildBunkers(state);
  _siStartWave(state, 1);
}

/* ── Panel shell HTML (mount + getContent) ──────────────────────────────── */
function _siBuildHtml() {
  return ''
    + '<div class="si-game" data-si-game>'
    +   '<div class="si-game-canvas-wrap">'
    +     '<canvas class="si-game-canvas" width="480" height="560" aria-label="' + _siEscAttr(_siT('panel.spaceInvaders.aria', 'Trail Invaders arcade game')) + '"></canvas>'
    +   '</div>'
    +   '<div class="si-game-controls">'
    +     '<button type="button" class="si-btn si-btn--move" data-si-move="-1" aria-label="' + _siEscAttr(_siT('panel.spaceInvaders.moveLeft', 'Move left')) + '">◀</button>'
    +     '<button type="button" class="si-btn si-btn--fire" data-si-fire="1" aria-label="' + _siEscAttr(_siT('panel.spaceInvaders.fire', 'Fire')) + '">' + _siEscHtml(_siT('panel.spaceInvaders.fireLabel', 'FIRE')) + '</button>'
    +     '<button type="button" class="si-btn si-btn--move" data-si-move="1" aria-label="' + _siEscAttr(_siT('panel.spaceInvaders.moveRight', 'Move right')) + '">▶</button>'
    +     '<button type="button" class="si-btn si-btn--mute" data-si-mute="1" aria-label="' + _siEscAttr(_siT('panel.spaceInvaders.mute', 'Mute sound')) + '" title="' + _siEscAttr(_siT('panel.spaceInvaders.mute', 'Mute sound')) + '">🔊</button>'
    +   '</div>'
    +   '<div class="si-game-hint" data-si-hint>' + _siEscHtml(_siT('panel.spaceInvaders.hint', '← → move · SPACE fire · P pause · ENTER start')) + '</div>'
    + '</div>';
}

function _siEscHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}
function _siEscAttr(s) { return _siEscHtml(s); }

var _siRafId = null;
var _siActiveGame = null;
var _siKeys = { left: false, right: false };
var _siMuted = false;
var _siAudioCtx = null;
var _siLastTs = 0;
var _siCanvas = null;
var _siCtx = null;
var _siPendingStart = false;

function _siReadHiScore() {
  try {
    if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
      var v = window.TripDialedStorage.get(SI_HISCORE_KEY, 0);
      return typeof v === 'number' ? v : (parseInt(v, 10) || 0);
    }
  } catch (_) {}
  return 0;
}

function _siWriteHiScore(score) {
  try {
    if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
      window.TripDialedStorage.set(SI_HISCORE_KEY, score, { migrate: true });
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SI_HISCORE_KEY, String(score));
    }
  } catch (_) { /* private mode */ }
}

/* ── Sound (tiny WebAudio synth, lazy context) ──────────────────────────── */
function _siAudio() {
  if (_siMuted) return null;
  if (typeof window === 'undefined' || !window.AudioContext || typeof AudioContext === 'undefined') return null;
  if (!_siAudioCtx) {
    try { _siAudioCtx = new AudioContext(); } catch (_) { return null; }
  }
  return _siAudioCtx;
}

function _siTone(freq, dur, type, vol, slideTo) {
  var ctx = _siAudio();
  if (!ctx) return;
  try {
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    gain.gain.setValueAtTime(vol || 0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + dur);
  } catch (_) { /* audio is best-effort */ }
}

function _siSfx(eventName) {
  if (_siMuted) return;
  switch (eventName) {
    case 'shoot': _siTone(880, 0.12, 'square', 0.05, 220); break;
    case 'step': _siTone(120 + Math.random() * 30, 0.05, 'square', 0.02); break;
    case 'kill': _siTone(200, 0.16, 'sawtooth', 0.06, 60); break;
    case 'ufo': _siTone(500, 0.22, 'sine', 0.05, 900); break;
    case 'playerHit': _siTone(160, 0.3, 'sawtooth', 0.08, 40); break;
    case 'gameover': _siTone(300, 0.4, 'sawtooth', 0.07, 60); break;
    case 'waveclear': _siTone(400, 0.4, 'triangle', 0.06, 900); break;
  }
}

/* ── Renderer ───────────────────────────────────────────────────────────── */
function _siDrawPixels(ctx, pixels, ox, oy) {
  for (var i = 0; i < pixels.length; i++) {
    var p = pixels[i];
    ctx.fillStyle = p.color;
    ctx.fillRect(ox + p.x, oy + p.y, 1, 1);
  }
}

function _siRender(state) {
  if (!_siCtx) return;
  var ctx = _siCtx;
  var w = state.width, h = state.height;
  // Night sky.
  ctx.fillStyle = '#050711';
  ctx.fillRect(0, 0, w, h);
  // Starfield (deterministic pseudo-random so it doesn't flicker).
  for (var s = 0; s < 60; s++) {
    var sx = (s * 137) % w;
    var sy = (s * 89) % 220;
    ctx.fillStyle = (s % 5 === 0) ? '#a855f7' : (s % 3 === 0 ? '#06b6d4' : '#ffffff');
    ctx.globalAlpha = 0.5 + (s % 4) * 0.12;
    ctx.fillRect(sx, sy, 1, 1);
  }
  ctx.globalAlpha = 1;

  // HUD.
  ctx.font = '10px monospace';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#22c55e';
  ctx.fillText(_siT('panel.spaceInvaders.score', 'SCORE') + ' ' + _siPad(state.score, 5), 10, 8);
  ctx.fillStyle = '#ef4444';
  ctx.fillText(_siT('panel.spaceInvaders.hiscore', 'HI-SCORE') + ' ' + _siPad(Math.max(state.score, state.hiScore), 5), w / 2 - 70, 8);
  ctx.fillStyle = '#22c55e';
  ctx.fillText(_siT('panel.spaceInvaders.level', 'LV') + ' ' + state.level, w - 60, 8);

  // Fleet.
  for (var i = 0; i < state.fleet.length; i++) {
    var a = state.fleet[i];
    if (!a.alive) continue;
    var flash = a.row === 0 && (state.fleetTimer < state.fleetStepMs / 2);
    ctx.globalAlpha = flash ? 0.85 : 1;
    _siDrawPixels(ctx, a.type === 'crow' ? _siCrowPixels : (a.type === 'mosquito' ? _siMosquitoPixels : _siMarmotPixels), a.x, a.y);
    ctx.globalAlpha = 1;
  }

  // Bunkers (cairns).
  for (var b = 0; b < state.bunkers.length; b++) {
    var bu = state.bunkers[b];
    if (!bu.alive) continue;
    for (var gy = 0; gy < bu.grid.length; gy++) {
      for (var gx = 0; gx < bu.grid[gy].length; gx++) {
        if (bu.grid[gy][gx]) {
          ctx.fillStyle = (gy < 2) ? '#94a3b8' : (gy < 4 ? '#64748b' : '#475569');
          ctx.fillRect(bu.x + gx * 2, bu.y + gy * 2, 2, 2);
        }
      }
    }
  }

  // Player ship (blink while invulnerable).
  if (state.status === 'playing' || state.status === 'ready') {
    if (state.player.invuln <= 0 || Math.floor(state.player.invuln / 120) % 2 === 0) {
      _siDrawPixels(ctx, _siRobotPixels, state.player.x - state.player.w / 2, state.player.y - state.player.h);
    }
  }

  // Player laser.
  if (state.playerLaser) {
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(state.playerLaser.x, state.playerLaser.y, state.playerLaser.w, state.playerLaser.h);
    ctx.fillStyle = 'rgba(34,197,94,0.35)';
    ctx.fillRect(state.playerLaser.x - 2, state.playerLaser.y - 4, state.playerLaser.w + 4, state.playerLaser.h + 4);
  }

  // Alien bombs.
  for (var bb = 0; bb < state.bombs.length; bb++) {
    var bomb = state.bombs[bb];
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(bomb.x, bomb.y, bomb.w, bomb.h);
    ctx.fillStyle = 'rgba(239,68,68,0.3)';
    ctx.fillRect(bomb.x - 1, bomb.y - 2, bomb.w + 2, bomb.h + 4);
  }

  // UFO balloon.
  if (state.ufo && state.ufo.active) {
    _siDrawPixels(ctx, _siBalloonPixels, state.ufo.x, state.ufo.y);
  }

  // Ground line.
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(0, state.groundY, w, 2);

  // Overlay text.
  if (state.status === 'ready') {
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.title', 'TRAIL INVADERS'), 200, '#22c55e', '13px');
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.start', 'PRESS START'), 240, '#ef4444', '11px');
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.tagline', 'The robot defends the trail!'), 262, '#94a3b8', '8px');
  } else if (state.status === 'paused') {
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.paused', 'PAUSED'), 240, '#22c55e', '13px');
  } else if (state.status === 'gameover') {
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.gameover', 'GAME OVER'), 200, '#ef4444', '14px');
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.finalScore', 'SCORE') + ' ' + state.score, 230, '#f8fafc', '11px');
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.hiscore', 'HI-SCORE') + ' ' + Math.max(state.score, state.hiScore), 248, '#fbbf24', '11px');
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.playAgain', 'PLAY AGAIN?'), 280, '#22c55e', '10px');
  } else if (state.status === 'waveclear') {
    _siCenterText(ctx, w, _siT('panel.spaceInvaders.waveClear', 'WAVE CLEAR!'), 220, '#fbbf24', '13px');
  }
}

function _siPad(n, len) {
  var s = String(n);
  while (s.length < len) s = '0' + s;
  return s;
}

function _siCenterText(ctx, w, text, y, color, font) {
  ctx.font = (font || '11px') + ' monospace';
  ctx.fillStyle = color || '#f8fafc';
  var tw = ctx.measureText(text).width;
  ctx.fillText(text, (w - tw) / 2, y);
}

function _siLoop(ts) {
  _siRafId = null;
  if (!_siActiveGame) return;
  if (!_siLastTs) _siLastTs = ts;
  var dt = Math.min(50, ts - _siLastTs);
  _siLastTs = ts;
  if (_siActiveGame.status === 'ready' && _siPendingStart) {
    _siPendingStart = false;
    _siStartGame(_siActiveGame);
    _siSfx('shoot');
  }
  if (_siActiveGame.status === 'gameover') {
    _siActiveGame.overTimer += dt;
    if (_siActiveGame.overTimer > 900 && (_siKeys.left || _siKeys.right)) {
      _siStartGame(_siActiveGame);
      _siKeys.left = _siKeys.right = false;
    }
  }
  var evts = _siStep(_siActiveGame, dt);
  for (var i = 0; i < evts.length; i++) _siSfx(evts[i].e);
  if (evts.length > 0) {
    // Persist hi-score whenever it changes.
    if (_siActiveGame.score > _siActiveGame.hiScore) {
      _siActiveGame.hiScore = _siActiveGame.score;
      _siWriteHiScore(_siActiveGame.hiScore);
    }
  }
  _siRender(_siActiveGame);
  _siRafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(_siLoop) : null;
}

/* ── Panel contract ─────────────────────────────────────────────────────── */
function spaceInvadersPanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _siBuildHtml();
  _siCanvas = slotEl.querySelector('.si-game-canvas');
  _siCtx = _siCanvas ? _siCanvas.getContext('2d') : null;
  _siActiveGame = _siCreateGame({ hiScore: _siReadHiScore() });
  _siActiveGame.player.y = _siActiveGame.groundY - 10;
  _siActiveGame.player.x = _siActiveGame.width / 2;
  _siBuildBunkers(_siActiveGame);
  _siLastTs = 0;
  _siPendingStart = false;
  _siKeys.left = _siKeys.right = false;

  // Resize canvas to fit its wrapper while keeping aspect ratio.
  var wrap = slotEl.querySelector('.si-game-canvas-wrap');
  var fit = function () {
    if (!_siCanvas || !wrap) return;
    var rect = wrap.getBoundingClientRect();
    if (!rect || !rect.width) return;
    var scale = Math.min(rect.width / 480, rect.height / 560);
    _siCanvas.style.width = Math.floor(480 * scale) + 'px';
    _siCanvas.style.height = Math.floor(560 * scale) + 'px';
  };
  fit();
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', fit);
  }
  _siFit = fit;

  // Touch controls.
  var heldMove = 0;
  var moveTimer = null;
  var setMove = function (dir, on) {
    if (on) {
      heldMove += dir;
      clearInterval(moveTimer);
      moveTimer = setInterval(function () {
        if (_siActiveGame) _siPlayerMove(_siActiveGame, dir);
      }, 16);
    } else {
      heldMove -= dir;
      if (heldMove === 0) clearInterval(moveTimer);
    }
  };
  slotEl.querySelectorAll('[data-si-move]').forEach(function (btn) {
    var dir = parseInt(btn.getAttribute('data-si-move'), 10) || 0;
    var start = function (e) { e.preventDefault(); setMove(dir, true); };
    var stop = function (e) { e.preventDefault(); setMove(dir, false); };
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointerleave', stop);
    btn.addEventListener('pointercancel', stop);
  });
  var fireBtn = slotEl.querySelector('[data-si-fire]');
  if (fireBtn) fireBtn.addEventListener('click', function () {
    if (!_siActiveGame) return;
    if (_siActiveGame.status === 'ready' || _siActiveGame.status === 'gameover') {
      _siPendingStart = true;
    } else if (_siActiveGame.status === 'playing') {
      if (_siPlayerFire(_siActiveGame)) _siSfx('shoot');
    } else if (_siActiveGame.status === 'paused') {
      _siActiveGame.status = 'playing';
    }
  });
  var muteBtn = slotEl.querySelector('[data-si-mute]');
  if (muteBtn) muteBtn.addEventListener('click', function () {
    _siMuted = !_siMuted;
    muteBtn.textContent = _siMuted ? '🔇' : '🔊';
    muteBtn.setAttribute('aria-label', _siMuted
      ? _siT('panel.spaceInvaders.unmute', 'Unmute sound')
      : _siT('panel.spaceInvaders.mute', 'Mute sound'));
  });

  // Keyboard.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    _siOnKeyDown = function (e) {
      var k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') { _siKeys.left = true; e.preventDefault(); }
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') { _siKeys.right = true; e.preventDefault(); }
      else if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') {
        e.preventDefault();
        if (!_siActiveGame) return;
        if (_siActiveGame.status === 'ready' || _siActiveGame.status === 'gameover') {
          _siPendingStart = true;
        } else if (_siActiveGame.status === 'playing') {
          if (_siPlayerFire(_siActiveGame)) _siSfx('shoot');
        } else if (_siActiveGame.status === 'paused') {
          _siActiveGame.status = 'playing';
        }
      } else if (k === 'p' || k === 'P') {
        if (_siActiveGame && _siActiveGame.status === 'playing') _siActiveGame.status = 'paused';
        else if (_siActiveGame && _siActiveGame.status === 'paused') _siActiveGame.status = 'playing';
      } else if (k === 'Enter') {
        if (_siActiveGame && (_siActiveGame.status === 'ready' || _siActiveGame.status === 'gameover')) {
          _siPendingStart = true;
          e.preventDefault();
        }
      } else if (k === 'm' || k === 'M') {
        if (muteBtn) muteBtn.click();
      }
    };
    _siOnKeyUp = function (e) {
      var k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') _siKeys.left = false;
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') _siKeys.right = false;
    };
    window.addEventListener('keydown', _siOnKeyDown);
    window.addEventListener('keyup', _siOnKeyUp);
  }

  // Game loop.
  _siLastTs = 0;
  _siRafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(_siLoop) : null;

  // Move the player each frame from held keys (via a light interval).
  if (typeof window !== 'undefined' && typeof window.setInterval === 'function') {
    _siKeyMoveTimer = setInterval(function () {
      if (!_siActiveGame || _siActiveGame.status !== 'playing') return;
      if (_siKeys.left) _siPlayerMove(_siActiveGame, -1);
      if (_siKeys.right) _siPlayerMove(_siActiveGame, 1);
    }, 16);
  }

  _siRender(_siActiveGame);
}

var _siFit = null;
var _siOnKeyDown = null;
var _siOnKeyUp = null;
var _siKeyMoveTimer = null;

function spaceInvadersPanelRefresh(slotEl, props) {
  spaceInvadersPanelUnmount();
  spaceInvadersPanelMount(slotEl, props);
}

function spaceInvadersPanelUnmount() {
  if (_siRafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(_siRafId);
  _siRafId = null;
  if (_siKeyMoveTimer !== null && typeof clearInterval === 'function') clearInterval(_siKeyMoveTimer);
  _siKeyMoveTimer = null;
  if (typeof window !== 'undefined') {
    if (_siOnKeyDown) window.removeEventListener('keydown', _siOnKeyDown);
    if (_siOnKeyUp) window.removeEventListener('keyup', _siOnKeyUp);
    if (_siFit) window.removeEventListener('resize', _siFit);
  }
  _siOnKeyDown = _siOnKeyUp = _siFit = null;
  // Persist hi-score on close.
  if (_siActiveGame && _siActiveGame.score > _siActiveGame.hiScore) {
    _siWriteHiScore(_siActiveGame.score);
  }
  _siActiveGame = null;
  _siCanvas = null;
  _siCtx = null;
  _siKeys.left = _siKeys.right = false;
}

var SpaceInvadersPanel = {
  id: SI_PANEL_ID,
  mount: spaceInvadersPanelMount,
  refresh: spaceInvadersPanelRefresh,
  unmount: spaceInvadersPanelUnmount,
  getContent: function () { return _siBuildHtml(); },
  // Test seams (engine is DOM-free so unit tests can drive it in a VM sandbox).
  _test: {
    createGame: _siCreateGame,
    startWave: _siStartWave,
    startGame: _siStartGame,
    step: _siStep,
    playerMove: _siPlayerMove,
    playerFire: _siPlayerFire,
    hitPlayer: _siHitPlayer,
    buildBunkers: _siBuildBunkers,
    robotPixels: _siRobotPixels
  }
};

if (typeof window !== 'undefined') {
  window.SpaceInvadersPanel = SpaceInvadersPanel;
}
