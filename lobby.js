// シュロ メモリアルロビー（Web 版）
// Version: v1.2.0 (v1.2.0: ヘイローの輪と雲 3 つを別々の周期で動かす（ParamHaloCloud1〜3。モデル側に無ければ何も起きない） / v1.1.1: タップで水色の波紋。つつきの表情は A＞＜・Cむくれ・Dむー からランダム、「ぎゃっ」は長押しではなく 5 回以上の連打で / v1.1.0: ほっぺをつつくとへこんで「＞＜」、連打・長押しで「ぎゃっ」。POKE_ENABLED=false で外せる / v1.0.3: bgm.m4a が無い・再生できない場合も流れを止めない（play() の失敗を握りつぶす）、クレジットへのリンクの表示切り替え / v1.0.2: BGM 音量 60%、羽織の表示切り替え（フェード・選択を保存） / v1.0.1: v1.0.1: 動きの量を待機モーションの範囲内に抑える。目線は自前で駆動し顔の振れを小さく、撫での体の揺れを減らす)
// カットイン動画 → ロビー（85%→100% ズームアウト）。頭を撫でると目を閉じて顔が揺れ、
// それ以外をドラッグすると青い線が出て目線が指を追う。
import { P2LPlayer } from "./p2l.js";

const VERSION = "v1.2.0";
const BGM_VOLUME = 0.6;                // BGM（カットイン動画の音も）の音量
const HAORI_MESHES = ["ArtMeshTopwear", "ArtMeshTopwear3"];  // 羽織・手前 / 羽織・後ろ
const HAORI_FADE = 0.35;               // 羽織の出し入れの秒数
// 動きの上限（ロビー動画の 30 秒モーションが使っている範囲 AngleX -7.7〜5.5 に収める）
const GAZE_ANGLE = { x: 6, y: 4 };     // ドラッグ時の顔の向き（度）
const GAZE_BODY = 1.0;                 // ドラッグ時の体の向き
const GAZE_EYE = { x: 0.9, y: 0.75 };  // 目玉の動き
const PAT_SWAY_MAX = 6;                // 撫で時の首かしげ（度）
const PAT_BODY = 0.1;                  // 撫で時の体の揺れ（首かしげに対する比）
const BLINK = 1, BREATH = 2, LOOK = 4;
// ほっぺつつき（false にすると追加前の動きに戻る。モデル側の差分は使われないだけ）
const POKE_ENABLED = true;
const POKE_TAPS_GYA = 5;               // 続けてこの回数つつくと「ぎゃっ」（長押しではならない）
const POKE_TAP_GAP = 1.0;              // 前のタップからこの秒数以内なら連打として数える
const POKE_REACT_SEC = 1.1;            // 指を離してから表情を戻し始めるまで（秒）

// リグ座標（2336x1912, 上 160px はヘイロー用の余白）
const HEAD = { x: 1298, y: 430, rx: 330, ry: 210 };   // 撫で判定の楕円（頭頂〜前髪）
const FACE = { x: 1290, y: 712 };                     // 目線の基準点
const GAZE_RANGE = { x: 760, y: 560 };                // この距離で目線が端まで振れる
// ほっぺの判定（L = キャラの左 = 画面右）。lean はつつかれた時に顔が逃げる向き
const CHEEKS = {
  L: { x: 1408, y: 722, rx: 80, ry: 74, lean: -1 },
  R: { x: 1180, y: 798, rx: 84, ry: 70, lean: 1 },
};

const LOBBY_ZOOM = 1 / 0.85, ZOOM_SEC = 1.3, LOBBY_FACE = [0.55, 0.40];
const BGM_AFTER_CUTIN = 10.8;                         // カットイン動画の長さ＝BGM の続きの位置
const HALO_PERIOD = 7.5;
// 雲はそれぞれ周期と位相をずらしてふわふわ（輪とは別に動く）
const HALO_CLOUDS = [
  { id: "ParamHaloCloud1", period: 9.7, phase: 0.8 },
  { id: "ParamHaloCloud2", period: 6.3, phase: 2.3 },
  { id: "ParamHaloCloud3", period: 8.1, phase: 4.1 },
];

const $ = (id) => document.getElementById(id);
const stage = $("stage"), world = $("world"), fx = $("fx"), flash = $("flash");
const bgVideo = $("bg"), cutin = $("cutin"), bgm = $("bgm");
const startEl = $("start"), statusEl = $("status"), skipBtn = $("skip"), menu = $("menu");
const creditsEl = $("credits");

// メディアの再生。ファイルが無い（BGM 未配置など）・再生できない場合も例外を出さずに続ける
function safePlay(el) {
  try {
    const p = el.play();
    if (p && p.catch) p.catch((e) => console.warn("再生できない:", el.id, e.name || e));
  } catch (e) {
    console.warn("再生できない:", el.id, e);
  }
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

let player = null;
let mode = "loading";          // loading → ready → cutin → lobby
let introT = Infinity;         // ロビー突入からの秒（ズーム演出）
let time = 0;

// 操作の状態
const gaze = { tx: 0, ty: 0, x: 0, y: 0 };
const pat = { active: false, amount: 0, px: HEAD.x, sway: 0, vel: 0, lastX: HEAD.x, energy: 0 };
let drag = null;               // { id, trail: [{x, y, t}] }
// ほっぺつつき: dent=へこみ（ばね）, expr=表情の強さ, level 1=通常（variant の表情） 2=ぎゃっ
// variant A=＞＜つつかれ C=＞＜むくれ D=むー（目は開けたまま）
const POKE_VARIANTS = {
  A: { closed: true, style: 2, mouth: 1, cheek: 0.7, brow: 0, z: 4, x: 2, eye: 0 },
  C: { closed: true, style: 2, mouth: 2, cheek: 0.65, brow: 0, z: 4, x: 2, eye: 0 },
  D: { closed: false, style: 0, mouth: 2, cheek: 0.6, brow: -0.5, z: 3, x: 1.5, eye: -0.6 },
};
const poke = { id: null, side: "L", pressed: false, pressT: 0, taps: 0, lastTap: -9, until: -1, level: 1, expr: 0,
               variant: "A",
               dent: { L: 0, R: 0 }, vel: { L: 0, R: 0 } };
const haori = { on: localStorage.getItem("shuro.haori") !== "off", alpha: 1, meshes: new Set() };
let behaviorFlags = BLINK | BREATH | LOOK;  // 読み込み後 BLINK | BREATH に切り替える（目線は自前）

// ---------------------------------------------------------------- 読み込み
async function load() {
  try {
    player = await P2LPlayer.create($("live2d"), "p2l_runtime.wasm", "shuro02.p2lrt");
    const baseUpdate = player.update.bind(player);
    player.update = (dt) => { drive(dt); baseUpdate(dt); };
    setBehaviors(BLINK | BREATH);
    hookHaori();
    mode = "ready";
    statusEl.textContent = "タップしてはじめる";
  } catch (e) {
    startEl.classList.add("error");
    statusEl.textContent = "読み込みに失敗しました: " + e + (location.protocol === "file:" ? "（http サーバー経由で開いてください）" : "");
    console.error(e);
  }
}

// ---------------------------------------------------------------- 羽織の表示
// ランタイムが返すメッシュの不透明度に羽織だけ係数を掛ける（wasm の exports は凍結されているので派生オブジェクトで上書き）
function hookHaori() {
  const base = player.rt;
  for (const id of HAORI_MESHES) {
    const i = player.meshIds.indexOf(id);
    if (i >= 0) haori.meshes.add(i); else console.warn("羽織メッシュが見つからない:", id);
  }
  const rt = Object.create(base);
  Object.defineProperty(rt, "p2l_mesh_opacity", {
    value: (rig, m) => {
      const o = base.p2l_mesh_opacity(rig, m);
      return haori.meshes.has(m) ? o * haori.alpha : o;
    },
  });
  player.rt = rt;
  haori.alpha = haori.on ? 1 : 0;
  updateHaoriButton();
}

function setHaori(on) {
  haori.on = on;
  localStorage.setItem("shuro.haori", on ? "on" : "off");
  updateHaoriButton();
}

function updateHaoriButton() {
  const b = $("haori");
  b.classList.toggle("off", !haori.on);
  b.title = haori.on ? "羽織を脱ぐ" : "羽織を着る";
}

// ---------------------------------------------------------------- 毎フレームのパラメータ
function setBehaviors(flags) {
  if (flags !== behaviorFlags) { behaviorFlags = flags; player.behaviors(flags); }
}

function drive(dt) {
  time += dt;
  haori.alpha = approach(haori.alpha, haori.on ? 1 : 0, 4.6 / HAORI_FADE, dt);
  if (Math.abs(haori.alpha - (haori.on ? 1 : 0)) < 0.004) haori.alpha = haori.on ? 1 : 0;
  const p = player;

  // 待機モーション（ロビー動画と同じ周期のヘイロー浮遊など）
  p.setParameter("ParamHaloFloat", Math.sin((2 * Math.PI * time) / HALO_PERIOD));
  for (const c of HALO_CLOUDS) {
    // 2 つの周期を重ねて単調な往復に見えないようにする
    const u = (2 * Math.PI * time) / c.period + c.phase;
    p.setParameter(c.id, clamp(0.8 * Math.sin(u) + 0.2 * Math.sin(2.3 * u + 1.1), -1, 1));
  }
  p.setParameter("ParamAhogeSwing", 0.45 * Math.sin((2 * Math.PI * time) / 2.9));
  p.setParameter("ParamArmBreath", 0.5 + 0.5 * Math.sin((2 * Math.PI * time) / 4.2));
  p.setParameter("ParamBodyAngleZ", 1.2 * Math.sin((2 * Math.PI * time) / 9.0));

  // 撫で：目を閉じ、手の位置に合わせて顔が揺れる
  pat.amount = approach(pat.amount, pat.active ? 1 : 0, pat.active ? 9 : 3.2, dt);
  if (pat.active) {
    const speed = Math.abs(pat.px - pat.lastX) / Math.max(dt, 1e-3);
    pat.energy = approach(pat.energy, clamp(speed / 900, 0, 1), 6, dt);
    pat.lastX = pat.px;
  } else {
    pat.energy = approach(pat.energy, 0, 4, dt);
  }
  const handTarget = clamp((pat.px - HEAD.x) / HEAD.rx, -1, 1) * 4.5 * pat.amount;
  const idleRock = 2 * Math.sin((2 * Math.PI * time) / 1.7) * pat.amount * (0.35 + 0.65 * pat.energy);
  // ばね（少し遅れてついてくる揺れ）
  pat.vel += ((handTarget + idleRock) - pat.sway) * 40 * dt;
  pat.vel *= Math.exp(-7 * dt);
  pat.sway = clamp(pat.sway + pat.vel * dt, -PAT_SWAY_MAX, PAT_SWAY_MAX);

  const a = pat.amount;
  if (a > 0.02) {
    setBehaviors(BREATH);
    const closed = clamp(a * 1.25, 0, 1);
    p.setParameter("ParamEyeLOpen", 1 - closed);
    p.setParameter("ParamEyeROpen", 1 - closed);
    p.setParameter("ParamEyeCloseStyle", closed > 0.6 ? 1 : 0);
    p.setParameter("ParamMouthVariant", closed > 0.6 ? 1 : 0);
    p.setParameter("ParamMouthForm", 0.8 * a);
    p.setParameter("ParamCheek", 0.65 * a);
    p.setParameter("ParamAngleZ", pat.sway);
    p.setParameter("ParamAngleX", pat.sway * 0.45);
    p.setParameter("ParamAngleY", -4 * a);
    p.setParameter("ParamBodyAngleX", pat.sway * PAT_BODY);
    p.setParameter("ParamEyeBallX", 0);
    p.setParameter("ParamEyeBallY", 0);
    gaze.x = gaze.y = 0;
  } else {
    setBehaviors(BLINK | BREATH);
    for (const id of ["ParamEyeCloseStyle", "ParamMouthVariant", "ParamMouthForm", "ParamCheek", "ParamAngleZ"]) p.setParameter(id, 0);
    p.setParameter("ParamEyeLOpen", 1);
    p.setParameter("ParamEyeROpen", 1);
    // 目線：ドラッグ中は指を、離したら正面へゆっくり戻る
    gaze.x = approach(gaze.x, gaze.tx, drag ? 7 : 2.5, dt);
    gaze.y = approach(gaze.y, gaze.ty, drag ? 7 : 2.5, dt);
    // 顔と体は少しだけ、目玉は大きく動かす（LOOK 挙動は振れが大きすぎるので使わない）
    p.setParameter("ParamAngleX", GAZE_ANGLE.x * gaze.x);
    p.setParameter("ParamAngleY", GAZE_ANGLE.y * gaze.y);
    p.setParameter("ParamBodyAngleX", GAZE_BODY * gaze.x);
    p.setParameter("ParamEyeBallX", GAZE_EYE.x * gaze.x);
    p.setParameter("ParamEyeBallY", GAZE_EYE.y * gaze.y);
  }
  if (POKE_ENABLED) drivePoke(dt, a);
}

// ほっぺつつき：へこみのばね、つつかれた表情、顔を少し逃がす
function drivePoke(dt, patAmount) {
  const p = player;
  const reacting = poke.pressed || time < poke.until;
  poke.expr = approach(poke.expr, reacting ? 1 : 0, reacting ? 16 : 5, dt);
  for (const s of ["L", "R"]) {
    const target = poke.pressed && poke.side === s ? 1 : 0;
    poke.vel[s] += (target - poke.dent[s]) * 520 * dt;   // ぷるんと戻る（少し行き過ぎてから止まる）
    poke.vel[s] *= Math.exp(-15 * dt);
    poke.dent[s] = clamp(poke.dent[s] + poke.vel[s] * dt, -0.25, 1.15);
    p.setParameter(`ParamCheekPoke${s}`, clamp(poke.dent[s], 0, 1));
  }
  const e = poke.expr * (1 - patAmount);
  if (e < 0.02) { poke.level = poke.pressed ? poke.level : 1; return; }
  setBehaviors(BREATH);
  const gya = poke.level === 2, on = e > 0.3;
  const v = gya ? { closed: true, style: 3, mouth: 3, cheek: 0.5, brow: 0, z: 6, x: 3, eye: 0 }
                : POKE_VARIANTS[poke.variant];
  const closed = v.closed ? clamp(e * 1.6, 0, 1) : 0;
  p.setParameter("ParamEyeLOpen", 1 - closed);
  p.setParameter("ParamEyeROpen", 1 - closed);
  p.setParameter("ParamEyeCloseStyle", on ? v.style : 0);
  p.setParameter("ParamMouthVariant", on ? v.mouth : 0);
  p.setParameter("ParamMouthForm", 0);
  p.setParameter("ParamCheek", v.cheek * e);
  p.setParameter("ParamCheek2", gya ? 0.6 * e : 0);
  p.setParameter("ParamBrowLAngle", v.brow * e);
  p.setParameter("ParamBrowRAngle", v.brow * e);
  const lean = CHEEKS[poke.side].lean * e;
  p.setParameter("ParamAngleZ", v.z * lean);
  p.setParameter("ParamAngleX", GAZE_ANGLE.x * gaze.x * (1 - e) + v.x * lean);
  p.setParameter("ParamEyeBallX", v.eye * lean);
  p.setParameter("ParamEyeBallY", 0);
}

// ---------------------------------------------------------------- 入力
function inCheek([x, y]) {
  for (const [s, c] of Object.entries(CHEEKS)) {
    const dx = (x - c.x) / c.rx, dy = (y - c.y) / c.ry;
    if (dx * dx + dy * dy <= 1) return s;
  }
  return null;
}

function inHead([x, y]) {
  const dx = (x - HEAD.x) / HEAD.rx, dy = (y - HEAD.y) / HEAD.ry;
  return dx * dx + dy * dy <= 1;
}

function stagePoint(e) {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function setGazeFrom(rig) {
  gaze.tx = clamp((rig[0] - FACE.x) / GAZE_RANGE.x, -1, 1);
  gaze.ty = clamp(-(rig[1] - FACE.y) / GAZE_RANGE.y, -1, 1);
}

stage.addEventListener("pointerdown", (e) => {
  if (mode !== "lobby" || introT < ZOOM_SEC || drag || pat.active || poke.pressed) return;
  stage.setPointerCapture(e.pointerId);
  ripples.push({ ...stagePoint(e), t: performance.now() });
  const rig = player.toRig(e.clientX, e.clientY);
  const cheek = POKE_ENABLED ? inCheek(rig) : null;
  if (cheek) {
    poke.taps = time - poke.lastTap <= POKE_TAP_GAP ? poke.taps + 1 : 1;
    poke.lastTap = time;
    // 表情が戻りかけていたら新しい表情を選ぶ（連打中は同じ表情のまま）。同じものが続かないようにする
    if (poke.expr < 0.3) {
      const next = Object.keys(POKE_VARIANTS).filter((k) => k !== poke.variant);
      poke.variant = next[Math.floor(Math.random() * next.length)];
    }
    poke.level = poke.taps >= POKE_TAPS_GYA ? 2 : 1;
    poke.id = e.pointerId; poke.side = cheek; poke.pressed = true; poke.pressT = time;
    gaze.tx = gaze.ty = 0;
  } else if (inHead(rig)) {
    pat.active = true; pat.id = e.pointerId; pat.px = pat.lastX = rig[0];
  } else {
    const s = stagePoint(e);
    drag = { id: e.pointerId, trail: [{ ...s, t: performance.now() }] };
    setGazeFrom(rig);
  }
});

stage.addEventListener("pointermove", (e) => {
  if (pat.active && e.pointerId === pat.id) {
    pat.px = player.toRig(e.clientX, e.clientY)[0];
  } else if (drag && e.pointerId === drag.id) {
    drag.trail.push({ ...stagePoint(e), t: performance.now() });
    setGazeFrom(player.toRig(e.clientX, e.clientY));
  }
});

function release(e) {
  if (poke.pressed && e.pointerId === poke.id) {
    poke.pressed = false;
    poke.until = time + POKE_REACT_SEC + (poke.level === 2 ? 0.4 : 0);
  }
  if (pat.active && e.pointerId === pat.id) pat.active = false;
  if (drag && e.pointerId === drag.id) {
    fading.push(...drag.trail);
    drag = null;
    gaze.tx = gaze.ty = 0;
  }
}
stage.addEventListener("pointerup", release);
stage.addEventListener("pointercancel", release);

// ---------------------------------------------------------------- 青い線と光の粒
const ctx = fx.getContext("2d");
let fading = [];               // 指を離した後に消えていく線の点
const TRAIL_LIFE = 380;        // ms
// タップの水色の波紋（線より控えめ）
let ripples = [];              // { x, y, t }
const RIPPLE_LIFE = 520;       // ms

const motes = Array.from({ length: 18 }, (_, i) => {
  const ang = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 11;
  return {
    x: Math.random(), y: Math.random(),
    vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 3,   // 1080 幅基準の px/s
    wa: 6 + Math.random() * 16, wf: 0.15 + Math.random() * 0.45, ph: Math.random() * 6.28,
    tf: 1.2 + Math.random() * 2.2, r: 2 + Math.random() * 4.5, warm: i % 3 === 0,
  };
});

function drawTrail(points, now, w) {
  if (points.length < 2) return;
  ctx.lineCap = ctx.lineJoin = "round";
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1], p1 = points[i];
    const life = 1 - (now - p1.t) / TRAIL_LIFE;
    if (life <= 0) continue;
    const k = smooth(life);
    ctx.strokeStyle = `rgba(70,170,255,${0.35 * k})`;
    ctx.lineWidth = w * 0.022 * k;
    ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    ctx.strokeStyle = `rgba(215,240,255,${0.95 * k})`;
    ctx.lineWidth = w * 0.006 * (0.4 + 0.6 * k);
    ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  }
}

function drawRipples(now, w) {
  for (const r of ripples) {
    const u = (now - r.t) / RIPPLE_LIFE;            // 0→1
    const grow = 1 - (1 - u) ** 3;                   // 早く広がって止まる
    const k = 1 - smooth(u);
    const rad = w * (0.008 + 0.03 * grow);
    ctx.strokeStyle = `rgba(90,185,255,${0.22 * k})`;
    ctx.lineWidth = w * 0.009 * k;
    ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = `rgba(200,236,255,${0.55 * k})`;
    ctx.lineWidth = w * 0.0022;
    ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, Math.PI * 2); ctx.stroke();
  }
}

let lastFx = performance.now();
function fxFrame(now) {
  const dt = Math.min((now - lastFx) / 1000, 0.1);
  lastFx = now;
  const ratio = window.devicePixelRatio || 1;
  const w = stage.clientWidth, h = stage.clientHeight;
  if (fx.width !== Math.round(w * ratio) || fx.height !== Math.round(h * ratio)) {
    fx.width = Math.round(w * ratio); fx.height = Math.round(h * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (mode === "lobby") {
    introStep(dt);
    // 前景の光の粒（それぞれ別方向に漂い、明滅する）
    const s = w / 1080, t = now / 1000;
    ctx.globalCompositeOperation = "lighter";
    for (const m of motes) {
      m.x = (m.x + (m.vx * s * dt) / w + 1) % 1;
      m.y = (m.y + (m.vy * s * dt) / h + 1) % 1;
      const x = m.x * w + Math.sin(t * m.wf * 6.28 + m.ph) * m.wa * s;
      const y = m.y * h + Math.cos(t * m.wf * 5.1 + m.ph) * m.wa * 0.6 * s;
      const a = 0.18 + 0.32 * (0.5 + 0.5 * Math.sin(t * m.tf + m.ph));
      const r = m.r * s * 3;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const c = m.warm ? "255,226,170" : "220,236,255";
      g.addColorStop(0, `rgba(${c},${a})`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.globalCompositeOperation = "source-over";

    // ドラッグの青い線
    if (drag) {
      drag.trail = drag.trail.filter((p) => now - p.t < TRAIL_LIFE);
      drag.trail.push({ ...drag.trail[drag.trail.length - 1] ?? { x: 0, y: 0 }, t: now });
      drawTrail(drag.trail, now, w);
    }
    fading = fading.filter((p) => now - p.t < TRAIL_LIFE);
    drawTrail(fading, now, w);
    ripples = ripples.filter((r) => now - r.t < RIPPLE_LIFE);
    drawRipples(now, w);
  }
  requestAnimationFrame(fxFrame);
}
requestAnimationFrame(fxFrame);

// ---------------------------------------------------------------- 画面の流れ
function introStep(dt) {
  if (introT >= ZOOM_SEC + 0.7) return;
  introT += dt;
  const k = 1 - (1 - smooth(introT / ZOOM_SEC)) ** 2;
  const z = LOBBY_ZOOM + (1 - LOBBY_ZOOM) * k;
  const half = 0.5 / z;
  const cx = clamp(LOBBY_FACE[0] + (0.5 - LOBBY_FACE[0]) * k, half, 1 - half);
  const cy = clamp(LOBBY_FACE[1] + (0.5 - LOBBY_FACE[1]) * k, half, 1 - half);
  const W = stage.clientWidth, H = stage.clientHeight;
  world.style.transform = k >= 1 ? "" : `translate(${-(cx - half) * W * z}px, ${-(cy - half) * H * z}px) scale(${z})`;
  flash.style.opacity = String(clamp(1 - introT / 0.6, 0, 1) * 0.85);
}

function playCutin() {
  mode = "cutin";
  bgm.pause();
  bgVideo.pause();
  menu.hidden = true;
  if (creditsEl) creditsEl.hidden = true;
  cutin.style.display = "block";
  skipBtn.hidden = false;
  cutin.currentTime = 0;
  safePlay(cutin);
}

function enterLobby() {
  if (mode === "lobby") return;
  const at = cutin.ended ? BGM_AFTER_CUTIN : Math.min(cutin.currentTime, BGM_AFTER_CUTIN);
  cutin.pause();
  cutin.style.display = "none";
  skipBtn.hidden = true;
  menu.hidden = false;
  if (creditsEl) creditsEl.hidden = false;
  mode = "lobby";
  introT = 0;
  bgVideo.currentTime = 0;
  safePlay(bgVideo);
  try { bgm.currentTime = at; } catch (e) { /* BGM 未読み込み */ }
  safePlay(bgm);
}

startEl.addEventListener("click", () => {
  if (mode !== "ready") return;
  startEl.style.opacity = "0";
  setTimeout(() => (startEl.style.display = "none"), 500);
  playCutin();
});
cutin.addEventListener("ended", enterLobby);
skipBtn.addEventListener("click", enterLobby);
$("replay").addEventListener("click", playCutin);
$("haori").addEventListener("click", () => setHaori(!haori.on));
$("mute").addEventListener("click", (e) => {
  const m = !bgm.muted;
  bgm.muted = cutin.muted = m;
  e.currentTarget.classList.toggle("off", m);
});

bgm.volume = cutin.volume = BGM_VOLUME;
console.info(`シュロ メモリアルロビー ${VERSION}`);
load();
