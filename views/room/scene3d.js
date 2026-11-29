// 她的房间 · 3D 场景（Three.js）
// 房间家具全部程序化生成；人物是「鲸鱼娘」风格 Q 版小人（蓝发 + 鱼鳍呆毛 + 小鲸尾），
// 按作息表的 slot.kind 在房间里换位置换姿势；天色、灯光、挂钟由后端时间驱动。
import * as THREE from "three";
import { OrbitControls } from "./OrbitControls.js";

// ---------- 鲸鱼娘配色 ----------
const C = {
  hair: 0x3f6fb5,       // 蓝发
  hairDark: 0x2f5693,
  fin: 0x4a7fc1,       // 鱼鳍呆毛
  tail: 0x5b8cc9,      // 小鲸尾
  skin: 0xffe3d0,
  eye: 0x2b2b38,
  blush: 0xf6b1b1,
  dress: 0xdce9f7,     // 蓝白裙
  dressBand: 0x4a7fc1,
  shoe: 0x39507e,
};

// ---------- 家具站点（与 2D 版一一对应） ----------
const STATION = {
  bed:     { pos: [-2.5, 0.62, -2.0] },       // 床（枕头端靠里）
  bedEdge: { pos: [-2.5, 0.52, -0.85] },      // 床沿
  mirror:  { pos: [2.35, 0, -1.8], rotY: Math.PI / 2 },
  window:  { pos: [-1.4, 0, -2.75], rotY: 0 },
  desk:    { pos: [1.28, 0, -0.35], rotY: Math.PI / 2 },
  table:   { pos: [0.62, 0, 1.6], rotY: Math.PI / 2 },
  rug:     { pos: [0.2, 0, 1.3] },
};

function toon(color, opts = {}) {
  return new THREE.MeshToonMaterial({ color, ...opts });
}

function box(w, h, d, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color, opts));
  m.castShadow = opts.castShadow !== false;
  m.receiveShadow = true;
  return m;
}

function cyl(rt, rb, h, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 20), toon(color, opts));
  m.castShadow = opts.castShadow !== false;
  m.receiveShadow = true;
  return m;
}

function sph(r, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 16), toon(color, opts));
  m.castShadow = opts.castShadow !== false;
  m.receiveShadow = true;
  return m;
}

function capsule(r, len, color, opts = {}) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), toon(color, opts));
  m.castShadow = opts.castShadow !== false;
  return m;
}

// ====================================================================
// 鲸鱼娘 Q 版小人
// ====================================================================
function buildGirl() {
  const root = new THREE.Group();

  const legs = new THREE.Group();
  const legL = capsule(0.055, 0.16, C.skin);
  legL.position.set(-0.06, 0.2, 0);
  const legR = legL.clone();
  legR.position.x = 0.06;
  const shoeL = box(0.11, 0.07, 0.16, C.shoe);
  shoeL.position.set(-0.06, 0.055, 0.02);
  const shoeR = shoeL.clone();
  shoeR.position.x = 0.06;
  legs.add(legL, legR, shoeL, shoeR);
  root.add(legs);

  // 裙子：上窄下宽
  const dress = cyl(0.13, 0.26, 0.34, C.dress);
  dress.position.y = 0.42;
  root.add(dress);
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.255, 0.022, 8, 24),
    toon(C.dressBand)
  );
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.26;
  root.add(band);

  // 小鲸尾（背后翘起）
  const tail = new THREE.Group();
  const tailStem = cyl(0.02, 0.035, 0.16, C.tail);
  tailStem.rotation.x = -0.7;
  tailStem.position.set(0, 0.02, -0.16);
  const flukeL = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 8), toon(C.tail));
  flukeL.rotation.z = Math.PI / 2.4;
  flukeL.rotation.y = 0.4;
  flukeL.position.set(-0.07, 0.1, -0.24);
  const flukeR = flukeL.clone();
  flukeR.rotation.z = -Math.PI / 2.4;
  flukeR.rotation.y = -0.4;
  flukeR.position.x = 0.07;
  tail.add(tailStem, flukeL, flukeR);
  tail.position.set(0, 0.32, -0.2);
  root.add(tail);

  // 手臂（枢轴在肩，便于打字/举手机）
  function arm(side) {
    const g = new THREE.Group();
    g.position.set(0.15 * side, 0.52, 0);
    const limb = capsule(0.042, 0.16, C.skin);
    limb.position.y = -0.1;
    const hand = sph(0.05, C.skin);
    hand.position.y = -0.2;
    g.add(limb, hand);
    return g;
  }
  const armL = arm(-1);
  const armR = arm(1);
  root.add(armL, armR);

  // 头部
  const head = new THREE.Group();
  head.position.y = 0.66;

  const face = sph(0.21, C.skin);
  head.add(face);

  // 头发：后壳 + 刘海 + 两侧长发
  const hairBack = sph(0.225, C.hair);
  hairBack.scale.set(1, 0.92, 1);
  hairBack.position.set(0, 0.025, -0.025);
  head.add(hairBack);
  const bangs = sph(0.215, C.hair);
  bangs.scale.set(1, 0.5, 0.9);
  bangs.position.set(0, 0.115, 0.028);
  head.add(bangs);
  for (const side of [-1, 1]) {
    const lock = capsule(0.05, 0.2, C.hairDark);
    lock.position.set(0.19 * side, -0.06, 0.05);
    lock.rotation.z = 0.16 * side;
    head.add(lock);
  }

  // 鱼鳍呆毛（鲸鱼娘标志）
  const ahoge = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 8), toon(C.fin));
  ahoge.position.set(0.02, 0.26, 0);
  ahoge.rotation.z = -0.35;
  ahoge.rotation.x = -0.2;
  ahoge.castShadow = true;
  head.add(ahoge);

  // 眼睛 / 腮红 / 嘴
  for (const side of [-1, 1]) {
    const eye = sph(0.024, C.eye);
    eye.scale.set(1, 1.25, 0.6);
    eye.position.set(0.075 * side, -0.005, 0.185);
    head.add(eye);
    const blush = sph(0.035, C.blush);
    blush.scale.set(1, 0.6, 0.4);
    blush.position.set(0.125 * side, -0.055, 0.16);
    head.add(blush);
  }
  const mouth = new THREE.Mesh(
    new THREE.TorusGeometry(0.025, 0.008, 6, 12, Math.PI),
    toon(C.eye)
  );
  mouth.position.set(0, -0.07, 0.195);
  mouth.rotation.z = Math.PI;
  head.add(mouth);

  root.add(head);

  // 手机（睡觉刷手机时亮屏）
  const phone = box(0.09, 0.005, 0.15, 0x5b6b8f, { emissive: 0x2a4a6e });
  phone.position.set(0.06, 0.72, 0.16);
  phone.rotation.x = -1.1;
  phone.visible = false;
  root.add(phone);

  // 游戏掌机（地毯自由活动）
  const console3d = new THREE.Group();
  const cBody = box(0.2, 0.03, 0.11, 0x5b6b8f);
  const cScreen = box(0.13, 0.002, 0.08, 0xffffff, { emissive: 0xdff1fb });
  cScreen.position.y = 0.017;
  console3d.add(cBody, cScreen);
  console3d.position.set(0, 0.36, 0.2);
  console3d.visible = false;
  root.add(console3d);

  return { root, legs, dress, band, tail, armL, armR, head, phone, console3d };
}

// ====================================================================
// 房间
// ====================================================================
function buildRoom() {
  const room = new THREE.Group();

  // 地板 / 墙
  const floor = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.1, 6.6), toon(0xc69a74));
  floor.position.y = -0.05;
  floor.receiveShadow = true;
  room.add(floor);
  const floorTop = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.02, 6.6), toon(0xd8b08c));
  floorTop.position.y = 0.005;
  floorTop.receiveShadow = true;
  room.add(floorTop);

  const wallBack = box(6.6, 3, 0.12, 0xefe3d5);
  wallBack.position.set(0, 1.5, -3.32);
  wallBack.castShadow = false;
  room.add(wallBack);
  const wallLeft = box(0.12, 3, 6.6, 0xe8dbcb);
  wallLeft.position.set(-3.32, 1.5, 0);
  wallLeft.castShadow = false;
  room.add(wallLeft);
  const baseboard = box(6.6, 0.12, 0.14, 0xb78f6e);
  baseboard.position.set(0, 0.06, -3.24);
  room.add(baseboard);

  // 窗（后墙左侧）：窗框 + 可变天色玻璃 + 外景星月
  const winG = new THREE.Group();
  winG.position.set(-1.4, 1.95, -3.24);
  const frame = box(1.7, 1.5, 0.1, 0xb98d68);
  winG.add(frame);
  const skyGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.3),
    new THREE.MeshBasicMaterial({ color: 0x8ec9f0 })
  );
  skyGlass.position.z = 0.06;
  winG.add(skyGlass);
  const mullionV = box(0.06, 1.34, 0.04, 0xb98d68);
  mullionV.position.z = 0.08;
  const mullionH = box(1.54, 0.06, 0.04, 0xb98d68);
  mullionH.position.z = 0.08;
  winG.add(mullionV, mullionH);
  const sill = box(1.8, 0.08, 0.2, 0xa67b58);
  sill.position.set(0, -0.78, 0.12);
  winG.add(sill);
  room.add(winG);

  // 窗外的日月与星星（贴在玻璃前的“窗贴”，透过实心墙也能看到）
  const sun = sph(0.16, 0xffd76e, { emissive: 0xffc94a });
  sun.position.set(-1.78, 2.18, -3.12);
  room.add(sun);
  const moon = sph(0.13, 0xf4f0d8, { emissive: 0xd8d4bc });
  moon.position.set(-1.05, 2.28, -3.12);
  room.add(moon);
  const starGeo = new THREE.BufferGeometry();
  const starPos = [];
  for (let i = 0; i < 40; i++) {
    starPos.push(-2.05 + Math.random() * 1.35, 1.5 + Math.random() * 0.95, -3.13);
  }
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: 0xffffff, size: 0.035, transparent: true, opacity: 0 })
  );
  room.add(stars);

  // 床（左墙）
  const bedG = new THREE.Group();
  const bedFrame = box(1.3, 0.28, 2.3, 0xa67b58);
  bedFrame.position.set(0, 0.2, 0);
  const mattress = box(1.24, 0.16, 2.2, 0xf2e6d8);
  mattress.position.set(0, 0.42, 0);
  const pillow = box(0.66, 0.12, 0.42, 0xffffff);
  pillow.position.set(0, 0.53, -0.82);
  const blanket = box(1.3, 0.14, 1.35, C.dressBand);
  blanket.position.set(0, 0.52, 0.42);
  const blanketFold = box(1.32, 0.05, 0.5, 0x8fa9d8);
  blanketFold.position.set(0, 0.61, 0.42);
  bedG.add(bedFrame, mattress, pillow, blanket, blanketFold);
  bedG.position.set(-2.62, 0, -1.95);
  room.add(bedG);

  // 书桌 + 椅（右墙）
  const deskG = new THREE.Group();
  const deskTop = box(0.8, 0.07, 1.7, 0xb98d68);
  deskTop.position.set(0, 0.75, 0);
  const deskLeg1 = box(0.08, 0.72, 0.08, 0xa67b58);
  deskLeg1.position.set(-0.3, 0.36, -0.7);
  const deskLeg2 = deskLeg1.clone();
  deskLeg2.position.z = 0.7;
  const deskLeg3 = deskLeg1.clone();
  deskLeg3.position.x = 0.3;
  const deskLeg4 = deskLeg3.clone();
  deskLeg4.position.z = 0.7;
  const monitor = box(0.06, 0.36, 0.56, 0x5b6b8f);
  monitor.position.set(0.18, 0.98, -0.2);
  const screen = box(0.012, 0.28, 0.46, 0xffffff, { emissive: 0xcfe8f7 });
  screen.position.set(0.145, 0.98, -0.2);
  const mug = cyl(0.05, 0.04, 0.09, 0xe8c170);
  mug.position.set(0.1, 0.83, 0.55);
  deskG.add(deskTop, deskLeg1, deskLeg2, deskLeg3, deskLeg4, monitor, screen, mug);
  deskG.position.set(2.85, 0, -0.35);
  room.add(deskG);

  const chairG = new THREE.Group();
  const seat = box(0.5, 0.07, 0.5, 0x8a6f57);
  seat.position.y = 0.46;
  const chairBack = box(0.08, 0.5, 0.5, 0x8a6f57);
  chairBack.position.set(-0.24, 0.75, 0);
  const cLeg1 = box(0.06, 0.44, 0.06, 0x8a6f57);
  cLeg1.position.set(-0.18, 0.22, -0.18);
  const cLeg2 = cLeg1.clone();
  cLeg2.position.x = 0.18;
  const cLeg3 = cLeg1.clone();
  cLeg3.position.z = 0.18;
  const cLeg4 = cLeg3.clone();
  cLeg4.position.x = 0.18;
  chairG.add(seat, chairBack, cLeg1, cLeg2, cLeg3, cLeg4);
  chairG.position.set(1.9, 0, -0.35);
  room.add(chairG);

  // 餐桌 + 小凳（右前）
  const tableG = new THREE.Group();
  const tTop = cyl(0.5, 0.5, 0.07, 0xb98d68);
  tTop.position.y = 0.72;
  const tStem = cyl(0.07, 0.09, 0.68, 0xa67b58);
  tStem.position.y = 0.36;
  const tBase = cyl(0.3, 0.34, 0.06, 0xa67b58);
  tBase.position.y = 0.03;
  const plate = cyl(0.16, 0.16, 0.02, 0xffffff);
  plate.position.set(0, 0.765, 0);
  const food = sph(0.07, 0xf0b95c);
  food.position.set(0, 0.79, 0);
  const cup = cyl(0.045, 0.035, 0.1, 0x8fa9d8);
  cup.position.set(0.25, 0.8, 0.12);
  tableG.add(tTop, tStem, tBase, plate, food, cup);
  tableG.position.set(1.7, 0, 1.6);
  room.add(tableG);

  const stoolG = new THREE.Group();
  const sTop = cyl(0.26, 0.26, 0.06, 0x8a6f57);
  sTop.position.y = 0.48;
  const sLeg1 = box(0.05, 0.45, 0.05, 0x8a6f57);
  sLeg1.position.set(-0.14, 0.23, -0.14);
  const sLeg2 = sLeg1.clone();
  sLeg2.position.x = 0.14;
  const sLeg3 = sLeg1.clone();
  sLeg3.position.z = 0.14;
  const sLeg4 = sLeg3.clone();
  sLeg4.position.x = 0.14;
  stoolG.add(sTop, sLeg1, sLeg2, sLeg3, sLeg4);
  stoolG.position.set(0.62, 0, 1.6);
  room.add(stoolG);

  // 立式镜（右墙，镜面法向朝房间 -x）
  const mirrorG = new THREE.Group();
  const mirrorDisc = cyl(0.42, 0.42, 0.03, 0xcfe4ea, { emissive: 0x4a6070 });
  mirrorDisc.rotation.z = Math.PI / 2; // 圆柱轴向 → x
  const mirrorRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.045, 10, 32),
    toon(0xa67b58)
  );
  mirrorRim.rotation.y = Math.PI / 2; // 环面法向 → x
  const mStand = box(0.2, 0.1, 0.14, 0xa67b58);
  mStand.position.y = -0.85;
  mirrorG.add(mirrorDisc, mirrorRim, mStand);
  mirrorG.position.set(3.2, 1.45, -1.8);
  room.add(mirrorG);

  // 书架（后墙右侧）
  const shelfG = new THREE.Group();
  const shelfBoard1 = box(1.3, 0.06, 0.35, 0xa67b58);
  shelfBoard1.position.y = 1.7;
  const shelfBoard2 = shelfBoard1.clone();
  shelfBoard2.position.y = 1.15;
  const bookColors = [0xe2857f, 0x8fa9d8, 0xe8c170, 0x9ec9a4, 0xc9a06d, 0x8f86c9];
  let bi = 0;
  for (const y of [1.23, 1.78]) {
    for (let i = 0; i < 5; i++) {
      const bk = box(0.09, 0.34 + Math.random() * 0.06, 0.24, bookColors[bi++ % bookColors.length]);
      bk.position.set(-0.5 + i * 0.22, y, 0);
      shelfG.add(bk);
    }
  }
  shelfG.add(shelfBoard1, shelfBoard2);
  shelfG.position.set(1.9, 0, -3.1);
  room.add(shelfG);

  // 地毯（中前）
  const rug = cyl(1.15, 1.15, 0.02, 0xd8e6d9);
  rug.position.set(0.2, 0.02, 1.3);
  rug.castShadow = false;
  const rugRim = new THREE.Mesh(
    new THREE.TorusGeometry(1.02, 0.035, 8, 40),
    toon(0xb7d0ba)
  );
  rugRim.rotation.x = Math.PI / 2;
  rugRim.position.set(0.2, 0.03, 1.3);
  room.add(rug, rugRim);

  // 盆栽（右前角落）
  const plantG = new THREE.Group();
  const pot = cyl(0.16, 0.12, 0.26, 0xc98544);
  pot.position.y = 0.13;
  const leaf1 = sph(0.22, 0x7fa886);
  leaf1.position.y = 0.48;
  leaf1.scale.set(1, 1.25, 1);
  const leaf2 = sph(0.14, 0x5f8268);
  leaf2.position.set(0.14, 0.62, 0.05);
  plantG.add(pot, leaf1, leaf2);
  plantG.position.set(2.95, 0, 2.9);
  room.add(plantG);

  // 吊灯
  const lampG = new THREE.Group();
  const cord = cyl(0.012, 0.012, 0.5, 0x8a6f57);
  cord.position.y = -0.25;
  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.3, 0.26, 20, 1, true),
    new THREE.MeshToonMaterial({ color: 0xe8a15c, side: THREE.DoubleSide })
  );
  const bulb = sph(0.07, 0xfff1c4, { emissive: 0xffe9b0 });
  lampG.add(cord, shade, bulb);
  lampG.position.set(0, 2.78, 0);
  room.add(lampG);

  // 挂钟（后墙）
  const clockG = new THREE.Group();
  const clockFace = cyl(0.2, 0.2, 0.03, 0xfff8ee);
  clockFace.rotation.x = Math.PI / 2;
  const clockRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.2, 0.022, 8, 28),
    toon(0x8a6f57)
  );
  const hourHand = box(0.022, 0.09, 0.015, 0x5b4a3c);
  hourHand.geometry.translate(0, 0.045, 0);
  hourHand.position.z = 0.03;
  const minuteHand = box(0.018, 0.14, 0.012, 0x5b4a3c);
  minuteHand.geometry.translate(0, 0.07, 0);
  minuteHand.position.z = 0.035;
  clockG.add(clockFace, clockRim, hourHand, minuteHand);
  clockG.position.set(0.6, 2.25, -3.2);
  room.add(clockG);

  return {
    room, skyGlass, sun, moon, stars, blanket, blanketFold,
    hourHand, minuteHand, bulb,
  };
}

// ====================================================================
// 场景控制器
// ====================================================================
export function createRoomScene(canvas, bubbleEl) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b2244);
  scene.fog = new THREE.Fog(0x1b2244, 14, 24);

  const camera = new THREE.PerspectiveCamera(46, 16 / 10, 0.1, 60);
  camera.position.set(4.8, 3.8, 5.6);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.7, -0.2);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2.5;
  controls.maxDistance = 14;
  controls.maxPolarAngle = 1.45;
  controls.update();

  const hemi = new THREE.HemisphereLight(0xffffff, 0x9a8a78, 0.55);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xfff2dd, 1.1);
  sunLight.position.set(-2.5, 5, -6);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.left = -5;
  sunLight.shadow.camera.right = 5;
  sunLight.shadow.camera.top = 5;
  sunLight.shadow.camera.bottom = -5;
  scene.add(sunLight);
  const lampLight = new THREE.PointLight(0xffd9a0, 0, 7, 1.6);
  lampLight.position.set(0, 2.45, 0);
  scene.add(lampLight);

  const R = buildRoom();
  scene.add(R.room);

  const girl = buildGirl();
  scene.add(girl.root);

  // Zzz 粒子（睡觉时头顶冒）
  const zzzCanvas = document.createElement("canvas");
  zzzCanvas.width = 64;
  zzzCanvas.height = 64;
  const zctx = zzzCanvas.getContext("2d");
  zctx.font = "bold 44px serif";
  zctx.fillStyle = "#8f86c9";
  zctx.textAlign = "center";
  zctx.textBaseline = "middle";
  zctx.fillText("Z", 32, 34);
  const zzzTex = new THREE.CanvasTexture(zzzCanvas);
  const zzzSprites = [];
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: zzzTex, transparent: true, opacity: 0 })
    );
    sp.scale.set(0.22, 0.22, 1);
    sp.visible = false;
    scene.add(sp);
    zzzSprites.push(sp);
  }

  // ---------------- 姿势 ----------------
  function resetParts() {
    girl.root.rotation.set(0, 0, 0);
    girl.legs.visible = true;
    girl.dress.visible = true;
    girl.band.visible = true;
    girl.tail.visible = true;
    girl.head.position.set(0, 0.66, 0);
    girl.head.rotation.set(0, 0, 0);
    girl.armL.rotation.set(0, 0, 0.12);
    girl.armR.rotation.set(0, 0, -0.12);
    girl.phone.visible = false;
    girl.console3d.visible = false;
    girl.root.scale.set(1, 1, 1);
  }

  function sitLegs() {
    girl.legs.children.forEach((part) => {
      part.rotation.x = -1.35;
      part.position.y = 0.3;
    });
    girl.legs.children[2].position.set(-0.06, 0.2, 0.13);
    girl.legs.children[3].position.set(0.06, 0.2, 0.13);
  }

  function standLegs() {
    girl.legs.children.forEach((part, i) => {
      part.rotation.x = 0;
      part.position.y = i < 2 ? 0.2 : 0.055;
    });
    girl.legs.children[2].position.set(-0.06, 0.055, 0.02);
    girl.legs.children[3].position.set(0.06, 0.055, 0.02);
  }

  const POSES = {
    sleep: () => {
      // 躺平：绕 X 轴转 90°，脸朝上，头枕在枕头上（床组 z=-1.95，枕头在 z≈-2.77）
      girl.root.rotation.x = -Math.PI / 2;
      girl.root.position.set(-2.5, 0.74, -2.11);
      girl.legs.visible = false;
      girl.dress.visible = false;
      girl.band.visible = false;
      girl.tail.visible = false;
      girl.armL.rotation.set(-0.25, 0, 0.15);
      girl.armR.rotation.set(-0.25, 0, -0.15);
    },
    phone: () => {
      POSES.sleep();
      girl.phone.visible = true;
      girl.phone.position.set(0.06, 0.6, 0.4);
    },
    "sit-bed": () => {
      const s = STATION.bedEdge;
      girl.root.position.set(s.pos[0], s.pos[1], s.pos[2]);
      girl.root.rotation.y = 0;
      sitLegs();
      girl.armL.rotation.set(-0.9, 0, 0.3);
      girl.armR.rotation.set(-0.9, 0, -0.3);
    },
    "stand-mirror": () => {
      const s = STATION.mirror;
      girl.root.position.set(s.pos[0], s.pos[1], s.pos[2]);
      girl.root.rotation.y = s.rotY;
      standLegs();
    },
    "stand-window": () => {
      const s = STATION.window;
      girl.root.position.set(s.pos[0], s.pos[1], s.pos[2]);
      girl.root.rotation.y = Math.PI;
      standLegs();
    },
    "sit-desk": () => {
      const s = STATION.desk;
      girl.root.position.set(s.pos[0], 0.5, s.pos[2]);
      girl.root.rotation.y = s.rotY;
      sitLegs();
      girl.armL.rotation.set(-1.15, 0, 0.35);
      girl.armR.rotation.set(-1.15, 0, -0.35);
    },
    "sit-table": () => {
      const s = STATION.table;
      girl.root.position.set(s.pos[0], 0.5, s.pos[2]);
      girl.root.rotation.y = s.rotY;
      sitLegs();
      girl.armR.rotation.set(-1.5, 0, -0.35);
    },
    "sit-floor": () => {
      const s = STATION.rug;
      girl.root.position.set(s.pos[0], s.pos[1], s.pos[2]);
      girl.root.rotation.y = 0.25;
      girl.legs.visible = false;
      girl.dress.scale.set(1.25, 1, 1.25);
      girl.console3d.visible = true;
      girl.armL.rotation.set(-1.0, 0, 0.7);
      girl.armR.rotation.set(-1.0, 0, -0.7);
    },
  };

  let anim = { type: "idle", phase: 0 };

  function pickPose(slot, state) {
    const kind = slot.kind;
    const activity = slot.activity || "";
    if (kind === "sleep" || kind === "nap") return "sleep";
    if (kind === "sleepy") return "phone";
    if (kind === "wake") return "sit-bed";
    if (kind === "morning") return "stand-mirror";
    if (kind === "work") return "sit-desk";
    if (kind === "meal") return "sit-table";
    if (kind === "free") {
      const indoors = activity.search(/游戏|看番|打|玩/);
      const outdoors = activity.search(/散步|出去|外面|买/);
      if (indoors >= 0 && (outdoors < 0 || indoors < outdoors)) return "sit-floor";
      if (outdoors >= 0) return "stand-window";
      return "sit-floor";
    }
    if (state.energy < 20) return "sit-bed";
    return "sit-floor";
  }

  let currentState = null;

  function isNight(hour) {
    return hour >= 19 || hour < 6;
  }

  function skyColors(hour) {
    if (hour >= 6 && hour < 8) return { sky: 0xf7b98f, light: 0xffd9b0, sunI: 0.7, hemiI: 0.5 };
    if (hour >= 8 && hour < 17) return { sky: 0x8ec9f0, light: 0xfff2dd, sunI: 1.15, hemiI: 0.6 };
    if (hour >= 17 && hour < 19) return { sky: 0xe88f6a, light: 0xffc490, sunI: 0.75, hemiI: 0.5 };
    return { sky: 0x1b2244, light: 0x8090c0, sunI: 0.28, hemiI: 0.34 };
  }

  function update(state) {
    currentState = state;
    resetParts();
    girl.dress.scale.set(1, 1, 1);

    const pose = pickPose(state.slot, state);
    (POSES[pose] || POSES["sit-floor"])();
    anim = { type: pose, phase: 0 };

    // 被子：睡觉/刷手机时盖住身体
    const inBed = pose === "sleep" || pose === "phone";
    R.blanket.visible = true;
    R.blanketFold.visible = inBed;
    R.blanket.position.z = inBed ? 0.02 : 0.42;
    R.blanket.scale.z = inBed ? 1.62 : 1;

    // 挂钟
    const minuteAngle = (state.minute / 60) * Math.PI * 2;
    const hourAngle = ((state.hour % 12) / 12) * Math.PI * 2 + (state.minute / 60) * (Math.PI / 6);
    R.minuteHand.rotation.z = -minuteAngle;
    R.hourHand.rotation.z = -hourAngle;

    // 天色与灯光
    const sc = skyColors(state.hour);
    scene.background.set(sc.sky);
    scene.fog.color.set(sc.sky);
    R.skyGlass.material.color.set(sc.sky);
    sunLight.color.set(sc.light);
    sunLight.intensity = sc.sunI;
    hemi.intensity = sc.hemiI;
    const night = isNight(state.hour);
    R.sun.visible = !night;
    R.moon.visible = night;
    R.stars.material.opacity = night ? 0.9 : 0;
    const lampOn = night || state.asleep;
    lampLight.intensity = lampOn ? 1.35 : 0;
    R.bulb.material.emissiveIntensity = lampOn ? 1.2 : 0.05;
  }

  // ---------------- 动画循环 ----------------
  const clock = new THREE.Clock();
  const headWorld = new THREE.Vector3();
  const headNDC = new THREE.Vector3();

  function tick() {
    const t = clock.getElapsedTime();
    const g = girl;

    if (anim.type === "sleep" || anim.type === "phone") {
      // 呼吸：被子轻微起伏（整体缩放模拟）
      const b = Math.sin(t * 1.6) * 0.5 + 0.5;
      g.head.position.y = 0.66 + b * 0.012;
      R.blanket.position.y = 0.52 + b * 0.012;
      // Zzz 粒子
      zzzSprites.forEach((sp, i) => {
        const ph = (t * 0.5 + i / 3) % 1;
        g.head.getWorldPosition(headWorld);
        sp.position.set(
          headWorld.x + 0.15 + ph * 0.18,
          headWorld.y + 0.25 + ph * 0.45,
          headWorld.z + 0.05
        );
        sp.material.opacity = Math.sin(ph * Math.PI) * 0.9;
        sp.visible = true;
      });
    } else {
      zzzSprites.forEach((sp) => (sp.visible = false));
      // 站/坐时的呼吸起伏
      const b = Math.sin(t * 1.8) * 0.5 + 0.5;
      g.head.position.y = (anim.type === "sleep" ? 0.78 : 0.66) + b * 0.008;
      if (anim.type === "sit-desk") {
        // 打字：手臂小幅摆动
        g.armL.rotation.x = -1.15 + Math.sin(t * 9) * 0.09;
        g.armR.rotation.x = -1.15 + Math.cos(t * 9) * 0.09;
      }
      if (anim.type === "sit-floor") {
        // 游戏：掌机小幅晃动
        g.console3d.rotation.z = Math.sin(t * 5) * 0.1;
        g.console3d.position.y = 0.36 + Math.sin(t * 5) * 0.008;
      }
    }

    // 灯光微闪（夜间）
    if (lampLight.intensity > 0.5) {
      lampLight.intensity = 1.35 + Math.sin(t * 3.1) * 0.06;
    }

    // 活动气泡跟随头顶
    if (bubbleEl && currentState) {
      g.head.getWorldPosition(headWorld);
      headNDC.copy(headWorld).add(new THREE.Vector3(0, 0.34, 0));
      headNDC.project(camera);
      bubbleEl.style.left = `${(headNDC.x * 0.5 + 0.5) * 100}%`;
      bubbleEl.style.top = `${(-headNDC.y * 0.5 + 0.5) * 100}%`;
    }

    controls.update();
    renderer.render(scene, camera);
  }

  // 渲染循环 + 自适应尺寸
  function loop() {
    tick();
    requestAnimationFrame(loop);
  }
  loop();

  function resize() {
    const parent = canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    if (w < 2 || h < 2) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  if (canvas.parentElement) {
    new ResizeObserver(resize).observe(canvas.parentElement);
  }
  resize();

  return { update, camera, renderer };
}
