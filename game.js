const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const currentScoreElement = document.getElementById('currentScore');
const highScoreElement = document.getElementById('highScore');
const gameOverElement = document.getElementById('gameOver');

// Jump physics from Chrome's offline game (60 fps units, tiger is 47 units tall)
const GRAVITY = 0.6;
const JUMP_VELOCITY = 10;
const DROP_VELOCITY = 5;      // upward speed left after releasing the button
const MIN_JUMP_HEIGHT = 30;
const MAX_JUMP_HEIGHT = 63;
const FAST_DROP = 3;          // Down arrow multiplier
const START_SPEED = 6, MAX_SPEED = 30;

// Sound
let audioContext;
function beep(type, from, to, volume, duration) {
    if (!audioContext) return;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const end = audioContext.currentTime + duration;
    osc.type = type;
    osc.frequency.setValueAtTime(from, audioContext.currentTime);
    osc.frequency.exponentialRampToValueAtTime(to, end);
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, end);
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.start();
    osc.stop(end);
}
const jumpSound = () => beep('square', 520, 520, 0.2, 0.15);
const crashSound = () => { beep('sawtooth', 120, 60, 0.4, 0.8); beep('square', 60, 30, 0.4, 0.8); };
const scoreSound = () => beep('sine', 700, 700, 0.3, 0.1);
const pointSound = () => beep('sine', 400, 400, 0.2, 0.05);
function unlockAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!audioContext && Ctx) audioContext = new Ctx();
    if (audioContext && audioContext.state === 'suspended') audioContext.resume();
}

const cacti = [];
let groundY = 0, unit = 1, scaleFactor = 1;
let score = 0, gameSpeed = START_SPEED;
let highScore = 0;
try { highScore = Number(localStorage.getItem('dinoHighScore')) || 0; } catch (e) {}
let running = false, gameOverReady = false, animationId, lastFrameTime, spawnTimer;
const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window);

const tiger = {
    x: 0, y: 0, width: 60, height: 60,
    velocityY: 0, isJumping: false, released: false, fastDrop: false, isCrouching: false,
    reset() {
        this.y = groundY - this.height;
        this.velocityY = 0;
        this.isJumping = this.released = this.fastDrop = false;
        this.isCrouching = false;
    },
    jump() {
        if (this.isJumping || this.isCrouching) return;
        this.isJumping = true;
        this.released = this.fastDrop = false;
        this.velocityY = -(JUMP_VELOCITY + gameSpeed / 10) * unit;
        jumpSound();
    },
    release() { this.released = true; },
    drop() {
        if (!this.isJumping || this.fastDrop) return;
        this.fastDrop = true;
        this.velocityY = unit;
    },
    update(frames) {
        if (!this.isJumping) return;
        const g = GRAVITY * unit;
        const move = this.velocityY * frames + 0.5 * g * frames * frames;
        this.y += this.fastDrop ? move * FAST_DROP : move;
        this.velocityY += g * frames;

        const floor = groundY - this.height;
        const heightAbove = floor - this.y;
        const cut = (this.released && heightAbove >= MIN_JUMP_HEIGHT * unit) ||
                    heightAbove >= MAX_JUMP_HEIGHT * unit;
        if (cut && this.velocityY < -DROP_VELOCITY * unit) {
            this.velocityY = -DROP_VELOCITY * unit;
        }
        if (this.y >= floor) this.reset();
    }
};

const assets = { cactus: new Image() };

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    groundY = canvas.height * 0.85;
    // Size from the smaller side so narrow phones are still playable
    const size = Math.min(canvas.height * 0.1, canvas.width * 0.12);
    tiger.height = size;
    tiger.width = size * 1.55;
    tiger.x = canvas.width * 0.1;
    unit = size / 47;
    scaleFactor = size / 60;
    tiger.reset();
    cacti.forEach(sizeCactus);
    buildScenery();
}

// Every cactus is the same size (tiger is 47 units tall)
const CACTUS_HEIGHT = 60, CACTUS_WIDTH = 38;
function sizeCactus(c) {
    c.width = CACTUS_WIDTH * unit;
    c.height = CACTUS_HEIGHT * unit;
    c.y = groundY - c.height;
}

function addCactus() {
    const cactus = { x: canvas.width };
    sizeCactus(cactus);
    cacti.push(cactus);
}


function reset() {
    cancelAnimationFrame(animationId);
    cacti.length = 0;
    dust.length = 0;
    wasJumping = false;
    shot = null;
    score = 0;
    runTime = 0;
    gameSpeed = START_SPEED;
    spawnTimer = 1000;
    tiger.reset();
    currentScoreElement.textContent = '0';
    highScoreElement.textContent = `HI ${highScore}`;
}

function start() {
    reset();
    gameOverReady = false;
    running = true;
    gameOverElement.style.display = 'none';
    lastFrameTime = performance.now();
    animationId = requestAnimationFrame(gameLoop);
}

function gameLoop(timestamp) {
    // Clamp so a lag spike or tab switch can't teleport anything
    const delta = Math.max(0, Math.min(timestamp - lastFrameTime, 50));
    lastFrameTime = timestamp;
    update(delta);
    draw();
    if (running) animationId = requestAnimationFrame(gameLoop);
}

function update(delta) {
    const frames = delta / (1000 / 60);
    // Gradually accelerate with score, similar to Chrome.
    gameSpeed = Math.min(MAX_SPEED, START_SPEED + score * 0.11 + runTime / 10500);
    tiger.update(frames);
    updateDust(frames);
    scrollX += gameSpeed * Math.max(unit, canvas.width / 600) * frames;
    runTime += delta;

    spawnTimer -= delta;
    if (spawnTimer <= 0) {
        addCactus();
        spawnTimer = Math.max(750, 1400 - score * 8) + Math.random() * 500;
    }


    const pad = 6 * unit; // forgiving hitbox
    for (let i = cacti.length - 1; i >= 0; i--) {
        const c = cacti[i];
        // Chrome's screen is 600 units wide, so wide screens scroll proportionally faster
        c.x -= gameSpeed * Math.max(unit, canvas.width / 600) * frames;

        if (tiger.x + tiger.width * 0.28 < c.x + c.width && tiger.x + tiger.width * 0.85 > c.x &&
            tiger.y + tiger.height - pad > c.y) {
            endGame(c);
            return;
        }

        if (c.x + c.width < 0) {
            cacti.splice(i, 1);
            score++;
            currentScoreElement.textContent = score;
            pointSound();
            if (score % 100 === 0) scoreSound();
        }
    }
}

function showMessage(title, prompt, detail = '') {
    gameOverElement.innerHTML = `<div class="title">${title}</div><div class="line"></div>
        <div class="final">${detail}</div><div id="restartPrompt">${prompt}</div>`;
    gameOverElement.style.display = 'flex';
}

function showStartScreen() {
    const instructions = isTouchDevice
        ? '<div>TAP SCREEN — JUMP</div><div>TAP RESTART — PLAY AGAIN</div>'
        : '<div>SPACE / ↑ — JUMP</div><div>HOLD ↓ — CROUCH</div><div>SPACE / ENTER — RESTART</div>';
    gameOverElement.innerHTML = `<div class="title">TIGER ESCAPE</div><div class="line"></div>
        <div class="instructions">${instructions}
        <div style="font-weight:500;font-size:.82em;margin-top:8px">Help the tiger escape the hunters and survive as long as you can!</div></div>
        <button class="startButton" id="startGameButton" type="button">START GAME</button>`;
    gameOverElement.style.display = 'flex';
    document.getElementById('startGameButton').addEventListener('click', (event) => {
        event.stopPropagation();
        unlockAudio();
        start();
    });
}


// Hunter's shot, played after a crash (times in milliseconds)
const GUN_X = 0.05, GUN_Y = 0.45; // gun tip inside the hunter image (0 to 1)
const FIRE_AT = 200, HIT_AT = 380, SHOT_END = 750;
let shot = null;

function gunshotSound() {
    if (!audioContext) return;
    const length = audioContext.sampleRate * 0.25;
    const buffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 4);
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
    source.start();
}

function shotLoop(timestamp) {
    const t = Math.max(0, timestamp - shot.start);
    // Step back from the tiger, then recoil when firing
    const step = Math.min(1, t / FIRE_AT);
    const recoil = t >= FIRE_AT ? Math.max(0, 1 - (t - FIRE_AT) / 150) * 8 * unit : 0;
    shot.hunter.x = shot.fromX + (shot.toX - shot.fromX) * step + recoil;
    if (t >= FIRE_AT && !shot.fired) {
        shot.fired = true;
        gunshotSound();
    }
    shot.time = t;
    draw();
    if (t < SHOT_END) animationId = requestAnimationFrame(shotLoop);
    else {
        shot = null;
        gameOverReady = true;
        showMessage('GAME OVER', isTouchDevice ? 'TAP RESTART TO PLAY AGAIN' : 'PRESS SPACE / ENTER OR CLICK RESTART', `SCORE ${score} &nbsp; BEST ${highScore}`);
        const restartButton = document.createElement('button');
        restartButton.className = 'startButton';
        restartButton.type = 'button';
        restartButton.textContent = 'RESTART';
        restartButton.addEventListener('click', event => { event.stopPropagation(); unlockAudio(); start(); });
        gameOverElement.appendChild(restartButton);
    }
}

function drawShot() {
    if (!shot || shot.time < FIRE_AT || shot.time >= HIT_AT) return;
    const x = shot.hunter.x + GUN_X * shot.hunter.width;
    const y = shot.hunter.y + GUN_Y * shot.hunter.height;
    const p = (shot.time - FIRE_AT) / (HIT_AT - FIRE_AT);
    const targetX = tiger.x + tiger.width * 0.7, targetY = tiger.y + tiger.height * 0.5;

    // Muzzle flash
    if (p < 0.6) {
        ctx.fillStyle = '#ff9800';
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
            const r = (i % 2 ? 4 : 11) * unit;
            ctx.lineTo(x + r * Math.cos(i * Math.PI / 8), y + r * Math.sin(i * Math.PI / 8));
        }
        ctx.fill();
    }
    // Bullet
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(x + (targetX - x) * p, y + (targetY - y) * p, 3 * unit, 0, Math.PI * 2);
    ctx.fill();
}

function endGame(hunter) {
    running = false;
    shot = {
        hunter, time: 0, fired: false, start: performance.now(),
        fromX: hunter.x, toX: Math.max(hunter.x, tiger.x + tiger.width + 40 * unit)
    };
    animationId = requestAnimationFrame(shotLoop);
    crashSound();
    if (score > highScore) {
        highScore = score;
        try { localStorage.setItem('dinoHighScore', highScore); } catch (e) {}
        highScoreElement.textContent = `HI ${highScore}`;
    }
}

// Bengal tiger, drawn in code on a 100 x 64 grid, facing right
let runTime = 0;

function oval(color, x, y, rx, ry, angle = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    ctx.fill();
}
function line(color, width, points) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.stroke();
}
function tigerLeg(hipX, swing, lift, color) {
    const knee = [hipX + swing * 0.4 - 1, 49 - lift * 0.4], paw = [hipX + swing, 61 - lift];
    line(color, 8, [[hipX, 39], knee]);
    line(color, 6, [knee, paw]);
    oval('#f6e6cc', paw[0] + 2, paw[1], 5, 3);
    line('#24160e', 1.6, [[knee[0] - 3, knee[1]], [knee[0] + 2, knee[1] + 1]]);
}
function paintTiger() {
    const stride = running ? runTime / 55 : 0;
    const leg = (hip, offset, color) => {
        if (tiger.isJumping) tigerLeg(hip, hip > 50 ? 14 : -14, 9, color);
        else tigerLeg(hip, Math.sin(stride + offset) * 11, Math.max(0, Math.cos(stride + offset)) * 7, color);
    };
    const wave = Math.sin(stride * 0.5) * 4;
    // Tail
    ctx.lineCap = 'round';
    for (const [color, width, dash] of [['#e87a16', 7, []], ['#24160e', 7, [3, 7]]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(22, 30);
        ctx.bezierCurveTo(4, 34, 8, 12 + wave, -4, 12 + wave);
        ctx.stroke();
    }
    ctx.setLineDash([]);
    leg(31, 2.4, '#b85a0e');
    leg(69, 5.5, '#b85a0e');
    // Body, haunch and belly
    oval('#e87a16', 47, 32, 30, 15);
    oval('#f08a1f', 30, 33, 14, 15);
    oval('#f6e6cc', 49, 43, 22, 5);
    // Stripes
    [28, 38, 48, 58].forEach((x, i) => {
        line('#24160e', 3, [[x + 2, 19 + (i % 2)], [x - 2, 27], [x, 35 - (i % 2) * 3]]);
    });
    leg(27, 0, '#e87a16');
    leg(65, 3.1, '#e87a16');
    // Neck, ears and head
    oval('#e87a16', 70, 27, 13, 12, -0.6);
    for (const x of [73, 89]) {
        oval('#24160e', x, 7, 5, 6);
        oval('#f6e6cc', x, 8, 2, 3);
    }
    oval('#f08a1f', 81, 20, 15, 14);
    oval('#f6e6cc', 89, 27, 10, 7);
    oval('#f6e6cc', 78, 27, 5, 6);
    [[[79, 6], [81, 13]], [[84, 7], [83, 12]], [[67, 17], [74, 19]], [[67, 24], [75, 24]]].forEach(p => line('#24160e', 2, p));
    for (const x of [80, 90]) {
        oval('#ffd23f', x, 17, 2.8, 2.2);
        oval('#111', x + 0.5, 17, 1, 1.8);
    }
    oval('#3a1d18', 93, 23, 3.2, 2.2);
    line('#3a1d18', 1.2, [[93, 24], [93, 28], [88, 30]]);
    for (const y of [25, 28]) line('#fff', 0.7, [[91, y], [103, y - 2]]);
}

function drawTiger() {
    ctx.save();
    if (shot && shot.time >= HIT_AT) {
        const fall = Math.min(1, (shot.time - HIT_AT) / 250);
        ctx.translate(tiger.x + tiger.width / 2, tiger.y + tiger.height / 2);
        ctx.rotate(-fall * Math.PI / 2);
        ctx.translate(-tiger.width / 2, -tiger.height / 2);
    } else if (tiger.isCrouching && !tiger.isJumping && running) {
        ctx.translate(tiger.x, groundY - tiger.height * 0.62);
        ctx.scale(1, 0.62);
    } else {
        ctx.translate(tiger.x, tiger.y);
    }
    ctx.scale(tiger.width / 100, tiger.height / 64);
    paintTiger();
    ctx.restore();
}

// Scenery is painted once into hidden canvases, then only copied each frame (cheap on old GPUs)
let scrollX = 0, layers = [];

function makeLayer(width, height, paint) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(width);
    c.height = Math.ceil(height);
    paint(c.getContext('2d'), c.width, c.height);
    return c;
}
function fade(g, y0, y1, top, bottom) {
    const f = g.createLinearGradient(0, y0, 0, y1);
    f.addColorStop(0, top);
    f.addColorStop(1, bottom);
    return f;
}
function poly(g, fill, points) {
    g.fillStyle = fill;
    g.beginPath();
    points.forEach(([x, y]) => g.lineTo(x, y));
    g.fill();
}
function disc(g, fill, x, y, r) {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
}
// A jagged ridge whose two ends match, so the tile repeats without a seam
function ridge(g, w, h, base, size, fill) {
    const points = [[0, h]];
    for (let i = 0; i <= 60; i++) {
        const a = i / 60 * Math.PI * 2;
        points.push([i / 60 * w, h - base - size * (Math.sin(a * 2) + 0.5 * Math.sin(a * 5 + 1) + 0.25 * Math.sin(a * 13))]);
    }
    points.push([w, h]);
    poly(g, fill, points);
}

function buildScenery() {
    const W = canvas.width, H = groundY, s = Math.min(H / 500, W / 500);

    const sky = makeLayer(W, H, g => {
        g.fillStyle = fade(g, 0, H, '#5b6f9e', '#ffd59a');
        g.fillRect(0, 0, W, H);
        // Soft atmospheric cloud bands and distant haze.
        for (let i = 0; i < 8; i++) {
            const cx = W * (0.06 + i * 0.135), cy = H * (0.13 + (i % 3) * 0.075);
            g.fillStyle = 'rgba(255,245,226,0.15)';
            g.beginPath();
            g.ellipse(cx, cy, 48 * s, 10 * s, -0.08, 0, Math.PI * 2);
            g.ellipse(cx + 24 * s, cy - 4 * s, 34 * s, 12 * s, 0, 0, Math.PI * 2);
            g.fill();
        }
    });

    const mountains = makeLayer(900 * s, H, (g, w, h) => {
        ridge(g, w, h, 150 * s, 35 * s, 'rgba(110,125,165,0.65)');
        const at = (x, y) => [x * s, h - y * s];
        [[40, 270, 340], [300, 370, 430], [620, 250, 280]].forEach(([left, tall, wide]) => {
            const mid = left + wide / 2;
            poly(g, fade(g, h - tall * s, h, '#5d6782', '#46604f'), [at(left, 0), at(mid, tall), at(left + wide, 0)]);
            // Snow cap
            const edge = wide / 2 * 0.28, low = tall * 0.72;
            poly(g, '#f4f7fb', [at(mid, tall), at(mid + edge, low), at(mid + edge * 0.4, low + 18), at(mid, low - 8), at(mid - edge * 0.45, low + 14), at(mid - edge, low)]);
        });
    });

    // Natural mixed woodland: rounded broadleaf crowns, branching trunks and
    // overlapping distant/near trees replace the old palm-like silhouettes.
    const forest = makeLayer(900 * s, H, (g, w, h) => {
        ridge(g, w, h, 48 * s, 13 * s, fade(g, h - 100 * s, h, '#71834a', '#354d32'));
        for (let i = 0; i < 30; i++) {
            const x = (i * 30 + 15) * s, tall = (95 + (i * 37) % 70) * s;
            for (let j = 0; j < 3; j++) {
                const top = h - tall + j * tall * 0.22, half = (14 + j * 7) * s;
                poly(g, i % 2 ? '#22442f' : '#2c5138', [[x - half, top + tall * 0.38], [x, top], [x + half, top + tall * 0.38]]);
            }
        }
        const trees = [
            [45, 145, 0], [132, 105, 1], [220, 178, 2], [330, 122, 1],
            [430, 158, 0], [535, 112, 2], [635, 185, 1], [750, 132, 0], [850, 160, 2]
        ];
        trees.forEach(([px, tall, kind], index) => {
            const x = px * s, top = h - tall * s;
            const trunkW = (7 + (index % 3) * 2) * s;
            const trunk = kind === 1 ? '#493b2d' : '#604532';
            // Slightly tapered trunk with visible branching.
            poly(g, trunk, [[x - trunkW, h], [x - trunkW * .45, top + 22 * s], [x + trunkW * .55, top + 22 * s], [x + trunkW, h]]);
            g.strokeStyle = trunk;
            g.lineWidth = Math.max(2, 4 * s);
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(x, top + 48 * s); g.lineTo(x - 25 * s, top + 15 * s);
            g.moveTo(x + 2 * s, top + 42 * s); g.lineTo(x + 28 * s, top + 12 * s);
            g.stroke();
            const palettes = [
                ['#294d35', '#37633b', '#527744'],
                ['#35583a', '#477044', '#66834a'],
                ['#29483a', '#3e6546', '#58794b']
            ][kind];
            const crownY = top + (kind === 1 ? 12 : 0) * s;
            const crownR = (kind === 1 ? 34 : 40) * s;
            // Several overlapping canopy masses create a fuller, natural crown.
            [[-27, 8, .78], [0, -8, 1], [28, 5, .82], [-13, -29, .72], [18, -27, .68], [0, 20, .78]].forEach(([dx, dy, scale], j) => {
                disc(g, palettes[(j + index) % palettes.length], x + dx * s, crownY + dy * s, crownR * scale);
            });
            // Soft sunlit leaf clusters add depth without looking like palm fronds.
            [[-18, -22], [10, -31], [28, -7], [-31, 3]].forEach(([dx, dy], j) =>
                disc(g, 'rgba(150,174,103,0.20)', x + dx * s, crownY + dy * s, (8 + j % 2 * 3) * s));
        });
        // Low shrubs and grasses connect the tree line to the ground.
        for (let i = 0; i < 42; i++) {
            const x = (i * 23 + 8) * s, y = h - (18 + (i % 4) * 7) * s;
            disc(g, i % 2 ? 'rgba(35,65,39,0.95)' : 'rgba(67,91,48,0.95)', x, y, (12 + (i % 3) * 3) * s);
            disc(g, 'rgba(153,170,103,0.16)', x - 3 * s, y - 4 * s, 5 * s);
        }
    });

    const ground = makeLayer(512, canvas.height - H, (g, w, h) => {
        g.fillStyle = fade(g, 0, h, '#7f9a45', '#5a3f25');
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#8a6a43';
        g.fillRect(0, 0, w, 3);
        for (let i = 0; i < 350; i++) {
            const r = 1 + Math.random() * 2;
            disc(g, Math.random() < 0.5 ? 'rgba(70,45,25,0.5)' : 'rgba(255,225,170,0.4)', r + Math.random() * (w - 2 * r), 4 + Math.random() * h, r);
        }
        // Fine soil grain, small stones and dry grass.
        for (let i = 0; i < 95; i++) {
            const x = Math.random() * w, y = 7 + Math.random() * h;
            g.strokeStyle = i % 3 ? 'rgba(64,43,27,0.30)' : 'rgba(235,196,137,0.35)';
            g.lineWidth = Math.max(0.6, s);
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + (Math.random() - 0.5) * 10, y + (Math.random() - 0.5) * 3);
            g.stroke();
        }
    });

    layers = [
        { image: sky, speed: 0, y: 0 },
        { image: mountains, speed: 0.08, y: 0 },
        { image: forest, speed: 0.35, y: 0 },
        { image: ground, speed: 1, y: H }
    ];
}

function drawBackground() {
    for (const { image, speed, y } of layers) {
        for (let x = -Math.floor((scrollX * speed) % image.width); x < canvas.width; x += image.width) {
            ctx.drawImage(image, x, Math.floor(y));
        }
        if (speed === 0.35) {
            drawRiver();
        }
    }
}

// Smooth day/night cycle inspired by Chrome.
// One complete day-to-night-to-day cycle takes 90 seconds of active play.
function drawDayNightCycle() {
    const cycle = 90000;
    const phase = (runTime % cycle) / cycle * Math.PI * 2;
    const night = (1 - Math.cos(phase)) / 2;

    // Dim the landscape as evening turns into night.
    ctx.save();
    ctx.fillStyle = `rgba(5, 11, 30, ${0.76 * night})`;
    ctx.fillRect(0, 0, canvas.width, groundY);

    const skyX = canvas.width * 0.18, skyY = groundY * 0.17;
    const sunR = Math.max(20, Math.min(40, canvas.width * 0.035));
    if (night < 0.5) {
        ctx.globalAlpha = 1 - night;
        for (let i = 0; i < 12; i++) {
            const a = i * Math.PI / 6 + runTime / 4000;
            line('#ffd23f', 4, [[skyX + Math.cos(a) * sunR * 1.35, skyY + Math.sin(a) * sunR * 1.35],
                [skyX + Math.cos(a) * sunR * 1.8, skyY + Math.sin(a) * sunR * 1.8]]);
        }
        oval('#ffe35a', skyX, skyY, sunR, sunR);
    }

    // Stars fade in after sunset.
    ctx.globalAlpha = night * 0.98;
    for (let i = 0; i < 58; i++) {
        const x = ((i * 137.5 + 29) % Math.max(1, canvas.width));
        const y = 18 + ((i * 71.3 + 17) % Math.max(1, groundY * 0.48));
        const radius = (i % 5 === 0 ? 2 : 1.25) * Math.max(0.7, unit);
        ctx.fillStyle = i % 4 === 0 ? '#fff2c2' : '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    }

    if (night >= 0.5) {
        ctx.globalAlpha = night;
        oval('#f4f1d9', skyX, skyY, sunR, sunR);
        oval('#101a36', skyX + sunR * 0.48, skyY - sunR * 0.18, sunR * 0.88, sunR * 0.88);
    }

    ctx.restore();

    const scoreColor = night > 0.48 ? '#fff4d6' : '#0e0c0c';
    currentScoreElement.style.color = scoreColor;
    highScoreElement.style.color = scoreColor;
}

// Small flying wildlife: birds by day and bats after dark.
function drawSkyCreatures() {
    const cycle = 90000;
    const phase = (runTime % cycle) / cycle * Math.PI * 2;
    const night = (1 - Math.cos(phase)) / 2;
    const t = runTime / 1000;
    const count = 5;
    const skyHeight = Math.max(90, groundY * 0.48);
    const scale = Math.max(0.65, unit);

    for (let i = 0; i < count; i++) {
        const x = ((t * (night > 0.5 ? 34 : 25) + i * canvas.width / count + 80) % (canvas.width + 100)) - 50;
        const y = skyHeight * (0.25 + (i % 3) * 0.19) + Math.sin(t * 1.7 + i * 2.1) * 9 * scale;
        const flap = Math.sin(t * (night > 0.5 ? 9 : 6) + i * 1.8);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale * (night > 0.5 ? 1.18 : 1), scale * (night > 0.5 ? 1.18 : 1));
        ctx.globalAlpha = night > 0.5 ? Math.min(1, 0.82 + night * 0.18) : (1 - night);
        ctx.strokeStyle = night > 0.5 ? '#f0f2fa' : '#343a35';
        ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = night > 0.5 ? 2.8 : 2.3;

        if (night > 0.5) {
            // Bat silhouette with pointed wings and a small body.
            ctx.beginPath();
            ctx.moveTo(-13, 0);
            ctx.quadraticCurveTo(-21, -16 - flap * 7, -30, -7);
            ctx.lineTo(-25, 5);
            ctx.lineTo(-17, 1);
            ctx.lineTo(-12, 7);
            ctx.lineTo(-5, 3);
            ctx.lineTo(0, 5);
            ctx.lineTo(5, 3);
            ctx.lineTo(12, 7);
            ctx.lineTo(17, 1);
            ctx.lineTo(25, 5);
            ctx.lineTo(28, -5);
            ctx.quadraticCurveTo(21, -16 - flap * 7, 13, 0);
            ctx.quadraticCurveTo(0, 10, -13, 0);
            ctx.fill();
        } else {
            // Simple bird silhouette with gently flapping wings.
            ctx.beginPath();
            ctx.moveTo(-17, flap * 5);
            ctx.quadraticCurveTo(-9, -9 - flap * 5, 0, 0);
            ctx.quadraticCurveTo(9, -9 - flap * 5, 17, flap * 5);
            ctx.stroke();
        }
        ctx.restore();
    }
}

// Flowing water: a river behind the track
function waterScale() { return Math.min(groundY / 500, canvas.width / 500); }

function drawRiver() {
    const s = waterScale(), height = 42 * s, top = groundY - height;
    ctx.fillStyle = fade(ctx, top, groundY, '#7cc4d8', '#1f6684');
    ctx.fillRect(0, top, canvas.width, height);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (let row = 0; row < 4; row++) {
        const gap = (70 + row * 18) * s;
        const move = (runTime * (0.03 + row * 0.012) * s + scrollX * 0.45) % gap;
        for (let x = -move; x < canvas.width; x += gap) {
            const y = top + (6 + row * 9) * s + Math.sin(runTime / 250 + x / 60) * 2 * s;
            ctx.fillRect(x, y, (22 + row * 5) * s, Math.max(1, 2 * s));
        }
    }
}

// Dust kicked up by running and landing (capped to stay light)
const dust = [];
let wasJumping = false;
function addDust(count) {
    for (let i = 0; i < count && dust.length < 30; i++) {
        dust.push({ x: tiger.x + tiger.width * 0.3, y: groundY - 2, vx: -(1 + Math.random() * 3), vy: -Math.random() * 1.5, life: 1 });
    }
}
function updateDust(frames) {
    if (wasJumping && !tiger.isJumping) addDust(10);
    else if (!tiger.isJumping && Math.random() < 0.25 * frames) addDust(1);
    wasJumping = tiger.isJumping;
    for (let i = dust.length - 1; i >= 0; i--) {
        const p = dust[i];
        p.x += p.vx * unit * frames;
        p.y += p.vy * unit * frames;
        p.life -= 0.04 * frames;
        if (p.life <= 0) dust.splice(i, 1);
    }
}
function drawDust() {
    for (const p of dust) disc(ctx, `rgba(150,110,70,${Math.max(0, p.life * 0.5)})`, p.x, p.y, (6 - p.life * 3) * unit);
}
function drawShadow(obj) {
    const height = Math.max(0, groundY - obj.y - obj.height);
    const size = Math.max(0.4, 1 - height / (obj.height * 3));
    ctx.fillStyle = `rgba(50,30,15,${0.35 * size})`;
    ctx.save();
    ctx.translate(obj.x + obj.width / 2, groundY + 3);
    ctx.scale(1, 0.18);
    ctx.beginPath();
    ctx.arc(0, 0, obj.width * 0.55 * size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}



function draw() {
    drawBackground();
    drawDayNightCycle();
    drawSkyCreatures();
    ctx.save();
    // Camera shake when the shot lands
    const since = shot ? shot.time - HIT_AT : -1;
    if (since >= 0 && since < 250) {
        const power = (1 - since / 250) * 7 * unit;
        ctx.translate((Math.random() - 0.5) * power, (Math.random() - 0.5) * power);
    }
    drawShadow(tiger);
    cacti.forEach(drawShadow);
    drawDust();
    drawTiger();
    for (const c of cacti) {
        // Make the hunter/obstacle stand out clearly from the scenery.
        ctx.save();
        ctx.shadowColor = 'rgba(10, 8, 5, 0.78)';
        ctx.shadowBlur = 13 * unit;
        ctx.shadowOffsetX = 3 * unit;
        ctx.shadowOffsetY = 5 * unit;
        ctx.filter = 'contrast(1.32) saturate(1.22) brightness(1.12)';
        ctx.drawImage(assets.cactus, c.x, c.y, c.width, c.height);
        ctx.restore();
    }
    drawShot();
    ctx.restore();
}

function press() {
    unlockAudio();
    if (shot && shot.time < SHOT_END) return; // let the game-over animation finish
    if (running) tiger.jump();
    else if (gameOverReady) start();
}

window.addEventListener('keydown', e => {
    if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) press();
    } else if (e.code === 'ArrowDown' && !isTouchDevice) {
        e.preventDefault();
        if (running && !tiger.isJumping) tiger.isCrouching = true;
        else if (running) tiger.drop();
    } else if ((e.code === 'ArrowUp' || e.code === 'Enter') && !e.repeat) {
        e.preventDefault();
        press();
    }
});
window.addEventListener('keyup', e => {
    if (e.code === 'Space') tiger.release();
    if (e.code === 'ArrowDown' && !isTouchDevice) tiger.isCrouching = false;
});
canvas.addEventListener('touchstart', e => { e.preventDefault(); press(); }, { passive: false });
// The game-over panel covers the canvas, so it also needs to accept restart taps/clicks.
gameOverElement.addEventListener('pointerdown', e => {
    if (!gameOverReady || e.target.closest('button')) return;
    e.preventDefault();
    press();
});
window.addEventListener('touchend', () => tiger.release());
window.addEventListener('touchcancel', () => tiger.release());
canvas.addEventListener('mousedown', e => { e.preventDefault(); press(); });
window.addEventListener('mouseup', () => tiger.release());



// Mobile: tap the play area to jump. No on-screen buttons and no crouch.
const touchOnly = window.matchMedia('(pointer: coarse)').matches ||
    navigator.maxTouchPoints > 0;

if (touchOnly) {
    canvas.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse') return;
        event.preventDefault();
        unlockAudio();
        if (running) {
            tiger.jump();
        }
    }, { passive: false });

    // Tapping the start/game-over overlay background also starts/restarts.
    gameOverElement.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse' || event.target.closest('button')) return;
        event.preventDefault();
        unlockAudio();
        if (!running && (!shot || gameOverReady)) start();
    }, { passive: false });
}

window.addEventListener('resize', () => { resizeCanvas(); draw(); });
window.addEventListener('orientationchange', () => {
    setTimeout(() => { resizeCanvas(); draw(); }, 250);
});
if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => { resizeCanvas(); draw(); });
}


// Load images, then wait for the first press
let loaded = 0;
for (const img of Object.values(assets)) {
    img.onload = () => {
        if (++loaded < 1) return;
        resizeCanvas();
        reset();
        draw();
        document.getElementById('controlsHint').textContent = isTouchDevice ? 'TAP SCREEN TO JUMP' : 'SPACE / ↑: JUMP  •  HOLD ↓: CROUCH';
        showStartScreen();
    };
}
assets.cactus.src = 'https://iili.io/3rkwpFs.png';
