// 她的房间 · 3D 公寓（Three.js + 真实 GLB 家具）
// 一室一厅一厨一卫：卧室、客厅、厨房、卫生间，墙体真实开洞开门开窗。
// 家具为 Quaternius「Ultimate House Interior Pack」（CC0，GLB，原始单位 ÷2 = 米）。
// 人物是「鲸鱼娘」风格 Q 版小人，按作息表跨房间换位置换姿势。
import * as THREE from "three";
import { OrbitControls } from "./OrbitControls.js";
import { GLTFLoader } from "./loaders/GLTFLoader.js";

// ---------- 鲸鱼娘配色 ----------
const C = {
  hair: 0x3f6fb5,
  hairDark: 0x2f5693,
  fin: 0x4a7fc1,
  tail: 0x5b8cc9,
  skin: 0xffe3d0,
  iris: 0x2b2b38,
  blush: 0xf6b1b1,
  dress: 0xdce9f7,
  dressBand: 0x4a7fc1,
  sock: 0xf7f9ff,
  shoe: 0x39507e,
};

const WALL_H = 3;
const WALL_T = 0.12;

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
function place(mesh, x, y, z, ry = 0) {
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  return mesh;
}

// 带门洞/窗洞的墙
function wallWithHoles(len, holes, color) {
  const shape = new THREE.Shape();
  shape.moveTo(-len / 2, 0);
  shape.lineTo(len / 2, 0);
  shape.lineTo(len / 2, WALL_H);
  shape.lineTo(-len / 2, WALL_H);
  shape.closePath();
  for (const [a0, a1, y0, y1] of holes) {
    const hole = new THREE.Path();
    hole.moveTo(a0 - len / 2, y0);
    hole.lineTo(a1 - len / 2, y0);
    hole.lineTo(a1 - len / 2, y1);
    hole.lineTo(a0 - len / 2, y1);
    hole.closePath();
    shape.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: WALL_T, bevelEnabled: false });
  geo.translate(0, 0, -WALL_T / 2);
  const mesh = new THREE.Mesh(geo, toon(color));
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
function wallX(xc, z, len, holes, color) {
  const m = wallWithHoles(len, holes, color);
  m.position.set(xc, 0, z);
  return m;
}
function wallZ(zc, x, len, holes, color) {
  const m = wallWithHoles(len, holes, color);
  m.rotation.y = Math.PI / 2;
  m.position.set(x, 0, zc);
  return m;
}

// 窗：玻璃 + 窗框 + 窗台 + 窗帘
function addWindow(parent, cx, cy, cz, w, h, alongX, curtainColor) {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ color: 0x8ec9f0, transparent: true, opacity: 0.55 })
  );
  g.add(glass);
  const frameMat = 0xb98d68;
  const t = 0.06;
  const top = box(w + 2 * t, t, 0.08, frameMat);
  top.position.y = h / 2 + t / 2;
  const bottom = box(w + 2 * t, t, 0.08, frameMat);
  bottom.position.y = -h / 2 - t / 2;
  const left = box(t, h, 0.08, frameMat);
  left.position.x = -w / 2 - t / 2;
  const right = box(t, h, 0.08, frameMat);
  right.position.x = w / 2 + t / 2;
  const mid = box(t * 0.7, h, 0.05, frameMat);
  g.add(top, bottom, left, right, mid);
  const sill = box(w + 0.3, 0.07, 0.22, 0xa67b58);
  sill.position.set(0, -h / 2 - t - 0.02, 0.08);
  g.add(sill);
  for (const s of [-1, 1]) {
    const curtain = box(w * 0.22, h * 0.92, 0.05, curtainColor);
    curtain.position.set(s * (w / 2 - w * 0.1), 0, 0.09);
    g.add(curtain);
  }
  if (!alongX) g.rotation.y = Math.PI / 2;
  g.position.set(cx, cy, cz);
  parent.add(g);
  return glass;
}

// 吸顶灯（灯罩 + 灯泡 + 绳 + 点光源）
function ceilingLamp(parent, x, z, color = 0xe8a15c) {
  const g = new THREE.Group();
  const cord = cyl(0.012, 0.012, 0.5, 0x8a6f57);
  cord.position.y = -0.25;
  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.24, 20, 1, true),
    new THREE.MeshToonMaterial({ color, side: THREE.DoubleSide })
  );
  const bulb = sph(0.06, 0xfff1c4, { emissive: 0xffe9b0 });
  const light = new THREE.PointLight(0xffd9a0, 0, 7, 1.6);
  light.position.y = -0.3;
  g.add(cord, shade, bulb, light);
  g.position.set(x, 2.8, z);
  parent.add(g);
  return { bulb, light };
}

// ====================================================================
// 鲸鱼娘 Q 版小人
// ====================================================================
function buildGirl() {
  const root = new THREE.Group();

  const legs = new THREE.Group();
  const legL = capsule(0.055, 0.14, C.sock);
  legL.position.set(-0.06, 0.2, 0);
  const legR = legL.clone();
  legR.position.x = 0.06;
  const shoeL = box(0.11, 0.07, 0.16, C.shoe);
  shoeL.position.set(-0.06, 0.055, 0.02);
  const shoeR = shoeL.clone();
  shoeR.position.x = 0.06;
  legs.add(legL, legR, shoeL, shoeR);
  root.add(legs);

  const dress = cyl(0.13, 0.26, 0.34, C.dress);
  dress.position.y = 0.42;
  root.add(dress);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.022, 8, 24), toon(C.dressBand));
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.26;
  root.add(band);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 20), toon(0xffffff));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.6;
  root.add(collar);

  // 小鲸尾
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

  const head = new THREE.Group();
  head.position.y = 0.66;
  const face = sph(0.21, C.skin);
  face.scale.set(1, 0.96, 0.94);
  head.add(face);

  const hairBack = sph(0.225, C.hair);
  hairBack.scale.set(1, 0.92, 1);
  hairBack.position.set(0, 0.025, -0.025);
  const hairLong = capsule(0.09, 0.22, C.hair);
  hairLong.position.set(0, -0.18, -0.12);
  const hairSkirt = cyl(0.1, 0.2, 0.18, C.hairDark);
  hairSkirt.position.set(0, -0.28, -0.1);
  for (let i = -1; i <= 1; i++) {
    const b = sph(0.1, C.hair);
    b.scale.set(1, 0.62, 0.55);
    b.position.set(i * 0.095, 0.12 - Math.abs(i) * 0.012, 0.135);
    head.add(b);
  }
  for (const side of [-1, 1]) {
    const lock = capsule(0.045, 0.24, C.hairDark);
    lock.position.set(0.19 * side, -0.09, 0.045);
    lock.rotation.z = 0.14 * side;
    head.add(lock);
  }
  head.add(hairBack, hairLong, hairSkirt);

  const ahoge = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.2, 8), toon(C.fin));
  ahoge.position.set(0.02, 0.27, 0);
  ahoge.rotation.z = -0.35;
  ahoge.rotation.x = -0.2;
  ahoge.castShadow = true;
  head.add(ahoge);

  const eyes = [];
  for (const side of [-1, 1]) {
    const eyeG = new THREE.Group();
    eyeG.position.set(0.075 * side, -0.005, 0.175);
    const iris = sph(0.026, C.iris);
    iris.scale.set(1, 1.3, 0.6);
    const sparkle = sph(0.009, 0xffffff, { emissive: 0xffffff });
    sparkle.position.set(0.008, 0.012, 0.016);
    eyeG.add(iris, sparkle);
    eyes.push(eyeG);
    head.add(eyeG);
    const blush = sph(0.035, C.blush);
    blush.scale.set(1, 0.6, 0.4);
    blush.position.set(0.125 * side, -0.055, 0.155);
    head.add(blush);
  }
  const mouth = new THREE.Mesh(
    new THREE.TorusGeometry(0.025, 0.008, 6, 12, Math.PI),
    toon(C.iris)
  );
  mouth.position.set(0, -0.07, 0.19);
  mouth.rotation.z = Math.PI;
  head.add(mouth);

  root.add(head);

  const phone = box(0.09, 0.005, 0.15, 0x5b6b8f, { emissive: 0x2a4a6e });
  phone.position.set(0.06, 0.6, 0.4);
  phone.rotation.x = -1.1;
  phone.visible = false;
  root.add(phone);

  const handheld = new THREE.Group();
  const cBody = box(0.2, 0.03, 0.11, 0x5b6b8f);
  const cScreen = box(0.13, 0.002, 0.08, 0xffffff, { emissive: 0xdff1fb });
  cScreen.position.y = 0.017;
  handheld.add(cBody, cScreen);
  handheld.position.set(0, 0.36, 0.2);
  handheld.visible = false;
  root.add(handheld);

  return { root, legs, dress, band, tail, armL, armR, head, phone, handheld, eyes, ahoge, mouth };
}

// ====================================================================
// 公寓 + 真实 GLB 家具
// ====================================================================
function buildApartment(onProgress) {
  const home = new THREE.Group();
  const gltfLoader = new GLTFLoader();
  const total = { done: 0, all: 0 };

  // GLB 材质统一转 Toon，和程序化部分同风格；底部自动贴地
  function spawn(file, x, y, z, ry = 0, scale = 1, anchor = "bottom") {
    total.all += 1;
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.y = ry;
    home.add(holder);
    gltfLoader.load(
      `./models/${file}.glb`,
      (gltf) => {
        const obj = gltf.scene;
        obj.scale.setScalar(scale * 0.5); // 原始单位 ÷2 = 米
        obj.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(obj);
        const c = b.getCenter(new THREE.Vector3());
        if (anchor === "bottom") {
          obj.position.set(-c.x, -b.min.y, -c.z);
        } else {
          obj.position.set(-c.x, 0, -c.z);
        }
        obj.traverse((n) => {
          if (!n.isMesh) return;
          const old = n.material;
          const list = Array.isArray(old) ? old : [old];
          const conv = list.map(
            (m) =>
              new THREE.MeshToonMaterial({
                color: m && m.color ? m.color.clone() : new THREE.Color(0xcccccc),
                map: (m && m.map) || null,
                vertexColors: !!(m && m.vertexColors),
              })
          );
          n.material = Array.isArray(old) ? conv : conv[0];
          n.castShadow = true;
          n.receiveShadow = true;
        });
        holder.add(obj);
        total.done += 1;
        if (onProgress) onProgress(total.done, total.all);
      },
      undefined,
      (err) => {
        console.warn("家具模型加载失败:", file, err);
        // 兜底：半透明占位盒，避免房间空一块
        const stub = box(0.5, 0.5, 0.5, 0xd9c9b6, { transparent: true, opacity: 0.35 });
        stub.position.y = 0.25;
        holder.add(stub);
        total.done += 1;
        if (onProgress) onProgress(total.done, total.all);
      }
    );
    return holder;
  }

  // ---- 地板（四间分区）----
  const floorBed = box(4.1, 0.1, 4.1, 0xd8b08c);
  floorBed.position.set(-3, -0.05, -2);
  const floorLiving = box(6.1, 0.1, 4.1, 0xcfa884);
  floorLiving.position.set(2, -0.05, -2);
  const floorBath = box(4.1, 0.1, 4.1, 0xb6d2da);
  floorBath.position.set(-3, -0.05, 2);
  const floorKitchen = box(6.1, 0.1, 4.1, 0xd9c8b2);
  floorKitchen.position.set(2, -0.05, 2);
  home.add(floorBed, floorLiving, floorBath, floorKitchen);

  // ---- 墙体（真实开洞）----
  const wallColor = 0xefe3d5;
  const wallColor2 = 0xe8dbcb;
  home.add(wallX(0, -4.06, 10.2, [[-3.8, -2.2, 1.2, 2.6], [0.8, 2.8, 1.2, 2.6]], wallColor));
  home.add(wallX(0, 4.06, 10.2, [], wallColor));
  home.add(wallZ(0, -5.06, 8.2, [], wallColor2));
  home.add(wallZ(0, 5.06, 8.2, [[1.4, 2.4, 1.4, 2.4]], wallColor2));
  home.add(wallX(0, 0, 10.2, [[-3, -1.9, 0, 2.2], [1, 2.1, 0, 2.2]], wallColor2));
  home.add(wallZ(0, -1, 8.2, [[-2.4, -1.3, 0, 2.2], [1.5, 2.6, 0, 2.2]], wallColor2));

  // ---- 窗 ----
  const glasses = [];
  glasses.push(addWindow(home, -3, 1.9, -4.06, 1.6, 1.4, true, 0xf7cdd4));
  glasses.push(addWindow(home, 1.8, 1.9, -4.06, 2, 1.4, true, 0xb9ddc1));
  glasses.push(addWindow(home, 5.06, 1.9, 1.9, 1, 1, false, 0xf0e6c8));

  // ---- 天空板 + 日月星 ----
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x8ec9f0 });
  const skyN = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), skyMat);
  skyN.position.set(0, 5, -9);
  const skyE = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), skyMat);
  skyE.rotation.y = -Math.PI / 2;
  skyE.position.set(9, 5, 0);
  home.add(skyN, skyE);

  const sun = sph(0.55, 0xffd76e, { emissive: 0xffc94a });
  sun.position.set(-3, 5.2, -7);
  const moon = sph(0.42, 0xf4f0d8, { emissive: 0xd8d4bc });
  moon.position.set(2, 5.6, -7);
  home.add(sun, moon);

  function makeStars(cx, cz, rotateY) {
    const g = new THREE.BufferGeometry();
    const pos = [];
    for (let i = 0; i < 90; i++) {
      pos.push(-9 + Math.random() * 18, 2 + Math.random() * 7, -8.5 - Math.random() * 1.5);
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const p = new THREE.Points(
      g,
      new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, transparent: true, opacity: 0 })
    );
    if (rotateY) p.rotation.y = rotateY;
    p.position.set(cx, 0, cz);
    home.add(p);
    return p;
  }
  const stars = makeStars(0, 0, 0);
  const starsE = makeStars(0, 0, -Math.PI / 2);
  starsE.position.set(8.6, 0, 0);

  // ================= 卧室（x -5..-1, z -4..0）================
  // 双人床：1.53 宽(X) × 1.98 长(Z)，床头贴北墙
  spawn("bed_king", -3.4, 0, -2.91, 0, 1.0);
  spawn("night_stand", -2.25, 0, -3.72, 0, 1.0);
  spawn("table_lamp", -2.25, 0.47, -3.72, 0, 1.0);
  spawn("drawer", -4.72, 0, -3.05, Math.PI / 2, 0.75); // 西墙斗柜
  spawn("drawer", -1.34, 0, -0.95, -Math.PI / 2, 0.8); // 书桌
  spawn("chair", -1.98, 0, -0.95, Math.PI / 2, 1.0);
  spawn("rug", -3.2, 0.011, -1.15, 0, 1.25);
  spawn("houseplant", -4.7, 0, -0.45, 0, 1.0);
  spawn("light_ceiling", -3, 3.0, -2, 0, 1.0, "center");

  // 被子（躺床时盖上）
  const blanket = box(1.5, 0.1, 1.15, C.dressBand);
  blanket.position.set(-3.4, 0.62, -2.2);
  const blanketFold = box(1.52, 0.04, 0.45, 0x8fa9d8);
  blanketFold.position.set(-3.4, 0.69, -1.75);
  home.add(blanket, blanketFold);

  // 显示器 + 键盘（书桌上方，工作感）
  const deskSet = new THREE.Group();
  const monitor = box(0.07, 0.36, 0.55, 0x5b6b8f);
  monitor.position.set(0, 0.81, -0.15);
  const screen = box(0.012, 0.28, 0.46, 0xffffff, { emissive: 0xcfe8f7 });
  screen.position.set(-0.045, 0.81, -0.15);
  const keyboard = box(0.16, 0.02, 0.4, 0xf2f2f2);
  keyboard.position.set(0.12, 0.645, -0.05);
  const mug = cyl(0.05, 0.04, 0.09, 0xe8c170);
  mug.position.set(0.14, 0.68, 0.22);
  deskSet.add(monitor, screen, keyboard, mug);
  deskSet.position.set(-1.2, 0, -0.95);
  home.add(deskSet);

  // 卧室海报
  const posterG = new THREE.Group();
  const posterFrame = box(0.05, 0.5, 0.36, 0xa67b58);
  const posterIn = box(0.02, 0.42, 0.28, 0x8fa9d8);
  posterIn.position.x = 0.02;
  posterG.add(posterFrame, posterIn);
  posterG.rotation.y = Math.PI / 2;
  posterG.position.set(-4.98, 1.75, -0.55);
  home.add(posterG);

  // ================= 客厅（x -1..5, z -4..0）================
  spawn("couch_large", 4.42, 0, -2.0, -Math.PI / 2, 1.0); // 靠东墙，面朝西
  spawn("drawer", -0.72, 0, -2.0, Math.PI / 2, 0.75); // 电视柜
  spawn("table_round_small", 2.25, 0, -2.0, 0, 0.8); // 茶几
  spawn("rug", 2.5, 0.011, -2.0, 0, 1.5);
  const shelfLiving = spawn("shelf_large", 1.55, 0, -3.82, Math.PI, 0.9);
  const shelfBack = box(1.45, 1.95, 0.05, 0xd6ddea);
  shelfBack.position.set(0, 1.0, 0.17);
  shelfLiving.add(shelfBack);
  spawn("fireplace", 3.95, 0, -3.72, 0, 0.9);
  spawn("light_stand", 4.72, 0, -0.35, 0, 1.0);
  spawn("houseplant", 4.6, 0, -3.55, 0, 1.0);
  spawn("cactus", 0.0, 0, -3.75, 0, 1.0);
  spawn("trashcan", 0.35, 0, -3.7, 0, 1.0);
  spawn("light_ceiling", 1.8, 3.0, -2, 0, 1.0, "center");

  // 电视（挂在电视柜上方）
  const tvG = new THREE.Group();
  const tvBody = box(0.07, 0.62, 1.1, 0x39445c);
  tvBody.position.y = 1.05;
  const tvScreen = box(0.02, 0.54, 1.0, 0xffffff, { emissive: 0xbfdcf5 });
  tvScreen.position.set(0.045, 1.05, 0);
  tvG.add(tvBody, tvScreen);
  tvG.position.set(-0.85, 0, -2.0);
  home.add(tvG);

  // 地毯边圈

  // 茶几上的杯子
  const cupA = cyl(0.045, 0.035, 0.08, 0xe2857f);
  cupA.position.set(2.2, 0.5, -1.85);
  const remote = box(0.05, 0.02, 0.14, 0x39445c);
  remote.position.set(2.4, 0.49, -2.1);
  home.add(cupA, remote);

  // 挂钟
  const clockG = new THREE.Group();
  const clockFace = cyl(0.2, 0.2, 0.03, 0xfff8ee);
  clockFace.rotation.x = Math.PI / 2;
  const clockRim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.022, 8, 28), toon(0x8a6f57));
  const hourHand = box(0.022, 0.09, 0.015, 0x5b4a3c);
  hourHand.geometry.translate(0, 0.045, 0);
  hourHand.position.z = 0.03;
  const minuteHand = box(0.018, 0.14, 0.012, 0x5b4a3c);
  minuteHand.geometry.translate(0, 0.07, 0);
  minuteHand.position.z = 0.035;
  clockG.add(clockFace, clockRim, hourHand, minuteHand);
  clockG.position.set(4.2, 2.25, -3.9);
  home.add(clockG);

  // ================= 厨房（x -1..5, z 0..4）================
  spawn("kitchen_fridge", 0.22, 0, 0.5, 0, 1.0); // 靠北墙，正面朝房间
  spawn("kitchen_sink", 4.7, 0, 1.0, -Math.PI / 2, 1.0);
  spawn("oven", 4.7, 0, 1.92, -Math.PI / 2, 1.0);
  spawn("table_round_small", 1.9, 0, 2.1, 0, 1.15);
  spawn("chair", 1.9, 0, 3.12, Math.PI, 1.0);
  spawn("chair", 0.85, 0, 2.1, Math.PI / 2, 1.0);
  spawn("trashcan_small", 4.62, 0, 0.5, 0, 1.0);
  spawn("square_plate", 1.9, 0.72, 2.0, 0, 0.9);
  spawn("light_ceiling", 2.4, 3.0, 2.0, 0, 1.0, "center");

  // 厨房台面（连接水槽与烤箱的连续操作台）
  const counter = new THREE.Group();
  const counterTop = box(0.62, 0.05, 1.6, 0xe8e0d2);
  counterTop.position.set(0, 0.92, 0);
  const counterBody = box(0.58, 0.88, 1.56, 0xc9d6e8);
  counterBody.position.set(0, 0.46, 0);
  for (const z of [-0.5, 0.5]) {
    const d = box(0.02, 0.6, 0.66, 0xaebfd8);
    d.position.set(-0.3, 0.5, z);
    const knob = sph(0.02, 0x6e5340);
    knob.position.set(-0.32, 0.5, z + 0.26);
    counter.add(d, knob);
  }
  counter.add(counterTop, counterBody);
  counter.position.set(4.7, 0, 3.1);
  home.add(counter);

  // 灶台 + 锅（做饭冒热气）
  const stoveG = new THREE.Group();
  const stoveTop = box(0.52, 0.03, 0.62, 0x39445c);
  stoveTop.position.set(0, 0.96, 0);
  const burnerA = cyl(0.08, 0.08, 0.015, 0x232838);
  burnerA.position.set(0, 0.98, -0.14);
  const burnerB = burnerA.clone();
  burnerB.position.z = 0.14;
  const soupPot = cyl(0.13, 0.11, 0.14, 0xd8dde8);
  soupPot.position.set(0, 1.05, -0.14);
  const potLid = cyl(0.135, 0.135, 0.02, 0xaeb8c8);
  potLid.position.set(0, 1.13, -0.14);
  stoveG.add(stoveTop, burnerA, burnerB, soupPot, potLid);
  stoveG.position.set(4.68, 0, 3.3);
  home.add(stoveG);

  // ================= 卫生间（x -5..-1, z 0..4）================
  spawn("bathtub", -4.5, 0, 1.55, 0, 1.0);
  spawn("toilet", -3.45, 0, 3.6, Math.PI, 1.0);
  spawn("bathroom_sink", -4.72, 0, 3.25, Math.PI / 2, 1.0);
  spawn("washing_machine", -2.72, 0, 3.74, Math.PI, 1.0);
  spawn("towel_rack", -3.1, 1.55, 3.98, Math.PI, 1.0, "center");
  spawn("toilet_paper_stack", -4.9, 0, 2.95, 0, 1.0);
  spawn("trashcan_small", -2.9, 0, 3.9, 0, 1.0);
  spawn("light_ceiling", -3, 3.0, 2.6, 0, 1.0, "center");

  // 浴缸小黄鸭
  const duck = new THREE.Group();
  const dBody = sph(0.07, 0xf5d447);
  const dHead = sph(0.05, 0xf5d447);
  dHead.position.set(0, 0.07, 0.04);
  const dBeak = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.04, 8), toon(0xe88f3a));
  dBeak.rotation.x = Math.PI / 2;
  dBeak.position.set(0, 0.07, 0.09);
  duck.add(dBody, dHead, dBeak);
  duck.position.set(-4.42, 0.55, 2.1);
  home.add(duck);

  // 卫生间镜子
  const bMirror = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 10, 28), toon(0xa67b58));
  bMirror.rotation.y = Math.PI / 2;
  bMirror.position.set(-4.98, 1.75, 3.25);
  const bMirrorIn = cyl(0.28, 0.28, 0.02, 0xcfe4ea, { emissive: 0x4a6070 });
  bMirrorIn.rotation.z = Math.PI / 2;
  bMirrorIn.position.set(-4.97, 1.75, 3.25);
  home.add(bMirror, bMirrorIn);

  // 地垫
  const bathMat = box(0.6, 0.02, 0.9, 0xe8f0f4);
  place(bathMat, -3.9, 0.02, 2.6);
  home.add(bathMat);

  return {
    home, glasses, sun, moon, stars, starsE,
    blanket, blanketFold, hourHand, minuteHand, duck,
    lampLiving: ceilingLamp(home, 1.8, -2),
    lampKitchen: ceilingLamp(home, 2.6, 2, 0xd8e2ea),
    lampBath: ceilingLamp(home, -3, 2.6, 0xd8e2ea),
    lampBedroom: ceilingLamp(home, -3, -2, 0xe8a15c),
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
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b2244);

  const camera = new THREE.PerspectiveCamera(52, 16 / 10, 0.1, 80);
  // 房间视角：相机贴在房内高处，用广角看全房间（不会穿到墙外被遮挡）
  const VIEWS = {
    overview: { pos: [8.2, 7.4, 9.4], target: [0, 0.6, 0], fov: 52 },
    bedroom: { pos: [-4.72, 2.05, -0.3], target: [-2.35, 0.55, -2.15], fov: 74 },
    living: { pos: [0.15, 1.95, -0.4], target: [3.7, 0.6, -2.05], fov: 72 },
    kitchen: { pos: [0.1, 1.9, 3.55], target: [4.05, 0.65, 3.05], fov: 62 },
    bathroom: { pos: [-1.4, 1.95, 3.68], target: [-3.9, 0.5, 1.9], fov: 72 },
  };
  camera.position.set(...VIEWS.overview.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(...VIEWS.overview.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.6;
  controls.maxDistance = 22;
  controls.maxPolarAngle = 1.45;
  controls.update();

  const hemi = new THREE.HemisphereLight(0xffffff, 0xa89888, 0.95);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xffffff, 0.34);
  scene.add(ambient);
  const sunLight = new THREE.DirectionalLight(0xfff2dd, 1.15);
  sunLight.position.set(-3, 7.5, -6);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -8;
  sunLight.shadow.camera.right = 8;
  sunLight.shadow.camera.top = 8;
  sunLight.shadow.camera.bottom = -8;
  sunLight.shadow.camera.far = 30;
  sunLight.shadow.bias = -0.0006;
  scene.add(sunLight);
  // 补光：从相机方向来的柔和填充，避免背光面全黑
  const fill = new THREE.DirectionalLight(0xdce8ff, 0.45);
  fill.position.set(6, 5, 7);
  scene.add(fill);

  let progressCb = null;
  const A = buildApartment((done, all) => {
    if (progressCb) progressCb(done, all);
  });
  scene.add(A.home);

  const girl = buildGirl();
  const carrier = new THREE.Group();
  carrier.add(girl.root);
  scene.add(carrier);

  // ---- 粒子贴图 ----
  function textTexture(text, color) {
    const cv = document.createElement("canvas");
    cv.width = 64;
    cv.height = 64;
    const c = cv.getContext("2d");
    c.font = "bold 44px serif";
    c.fillStyle = color;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 32, 34);
    return new THREE.CanvasTexture(cv);
  }
  function circleTexture(color) {
    const cv = document.createElement("canvas");
    cv.width = 64;
    cv.height = 64;
    const c = cv.getContext("2d");
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }
  const zzzTex = textTexture("Z", "#8f86c9");
  const steamTex = circleTexture("rgba(255,255,255,0.9)");
  const splashTex = circleTexture("rgba(180,225,255,0.95)");
  const zzzSprites = [];
  const steamSprites = [];
  const splashSprites = [];
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: zzzTex, transparent: true, opacity: 0 }));
    sp.scale.set(0.24, 0.24, 1);
    sp.visible = false;
    scene.add(sp);
    zzzSprites.push(sp);
  }
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, opacity: 0 }));
    sp.scale.set(0.3, 0.3, 1);
    sp.visible = false;
    scene.add(sp);
    steamSprites.push(sp);
  }
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: splashTex, transparent: true, opacity: 0 }));
    sp.scale.set(0.14, 0.14, 1);
    sp.visible = false;
    scene.add(sp);
    splashSprites.push(sp);
  }
  const STOVE_TOP = new THREE.Vector3(4.7, 1.2, 3.0);
  const TUB_CENTER = new THREE.Vector3(-4.42, 0.55, 1.55);

  // ---------------- 姿势 ----------------
  function resetParts() {
    girl.root.rotation.set(0, 0, 0);
    girl.root.position.set(0, 0, 0);
    girl.legs.visible = true;
    girl.dress.visible = true;
    girl.band.visible = true;
    girl.tail.visible = true;
    girl.head.position.set(0, 0.66, 0);
    girl.head.rotation.set(0, 0, 0);
    girl.armL.rotation.set(0, 0, 0.12);
    girl.armR.rotation.set(0, 0, -0.12);
    girl.phone.visible = false;
    girl.handheld.visible = false;
    girl.dress.scale.set(1, 1, 1);
  }

  function sitLegs() {
    // 坐姿：大腿略向前伸，膝盖下垂；root 原点在脚底，屁股约在局部 y=0.3
    const parts = girl.legs.children;
    parts[0].rotation.x = -1.05;
    parts[1].rotation.x = -1.05;
    parts[0].position.set(-0.06, 0.19, 0.07);
    parts[1].position.set(0.06, 0.19, 0.07);
    parts[2].position.set(-0.06, 0.13, 0.14);
    parts[3].position.set(0.06, 0.13, 0.14);
    parts[2].rotation.x = 0;
    parts[3].rotation.x = 0;
  }
  function standLegs() {
    girl.legs.children.forEach((part, i) => {
      part.rotation.x = 0;
      part.position.y = i < 2 ? 0.2 : 0.055;
    });
    girl.legs.children[2].position.set(-0.06, 0.055, 0.02);
    girl.legs.children[3].position.set(0.06, 0.055, 0.02);
  }

  // 床面高度（bed_king 0.61m）
  const BED_Y = 0.62;
  const BED = { x: -3.4, z: -2.75 };

  const POSES = {
    sleep: {
      room: "卧室",
      view: "bedroom",
      apply() {
        carrier.position.set(BED.x, BED_Y, BED.z + 0.1);
        carrier.rotation.y = 0; // 头朝北（-Z，床头）
        girl.root.rotation.x = -Math.PI / 2;
        girl.legs.visible = false;
        girl.dress.visible = false;
        girl.band.visible = false;
        girl.tail.visible = false;
        girl.armL.rotation.set(-0.25, 0, 0.15);
        girl.armR.rotation.set(-0.25, 0, -0.15);
      },
    },
    phone: {
      room: "卧室",
      view: "bedroom",
      apply() {
        POSES.sleep.apply();
        girl.phone.visible = true;
      },
    },
    "sit-bed": {
      room: "卧室",
      view: "bedroom",
      apply() {
        carrier.position.set(-3.4, BED_Y - 0.16, -1.78);
        carrier.rotation.y = Math.PI; // 坐床沿朝南
        sitLegs();
        girl.armL.rotation.set(-0.9, 0, 0.3);
        girl.armR.rotation.set(-0.9, 0, -0.3);
      },
    },
    "sit-desk": {
      room: "卧室",
      view: "bedroom",
      apply() {
        carrier.position.set(-2.02, 0.18, -0.95);
        carrier.rotation.y = Math.PI / 2; // 面向东侧书桌
        sitLegs();
        girl.armL.rotation.set(-1.15, 0, 0.35);
        girl.armR.rotation.set(-1.15, 0, -0.35);
      },
    },
    "sit-sofa": {
      room: "客厅",
      view: "living",
      apply() {
        carrier.position.set(4.42, 0.16, -2.0);
        carrier.rotation.y = -Math.PI / 2; // 面朝电视（西）
        sitLegs();
        girl.armL.rotation.set(-0.6, 0, 0.5);
        girl.armR.rotation.set(-0.6, 0, -0.5);
      },
    },
    "sit-floor": {
      room: "客厅",
      view: "living",
      apply() {
        carrier.position.set(2.5, 0, -2.0);
        carrier.rotation.y = 0.35;
        girl.legs.visible = false;
        girl.dress.scale.set(1.25, 1, 1.25);
        girl.handheld.visible = true;
        girl.armL.rotation.set(-1.0, 0, 0.7);
        girl.armR.rotation.set(-1.0, 0, -0.7);
      },
    },
    "stand-window": {
      room: "客厅",
      view: "living",
      apply() {
        carrier.position.set(1.8, 0, -3.4);
        carrier.rotation.y = Math.PI; // 面朝北窗
        standLegs();
      },
    },
    "sit-table": {
      room: "厨房",
      view: "kitchen",
      apply() {
        carrier.position.set(1.9, 0.17, 3.1);
        carrier.rotation.y = Math.PI; // 面朝餐桌（北）
        sitLegs();
        girl.armR.rotation.set(-1.5, 0, -0.35);
      },
    },
    cook: {
      room: "厨房",
      view: "kitchen",
      apply() {
        carrier.position.set(4.02, 0, 3.3);
        carrier.rotation.y = Math.PI / 2; // 面朝东侧灶台
        standLegs();
        girl.armL.rotation.set(-1.3, 0, 0.35);
        girl.armR.rotation.set(-1.1, 0, -0.35);
      },
    },
    wash: {
      room: "卫生间",
      view: "bathroom",
      apply() {
        carrier.position.set(-4.05, 0, 3.25);
        carrier.rotation.y = -Math.PI / 2; // 面朝洗手台（西）
        standLegs();
        girl.armR.rotation.set(-1.2, 0, -0.4);
      },
    },
    bath: {
      room: "卫生间",
      view: "bathroom",
      apply() {
        carrier.position.set(-4.42, 0.12, 1.55);
        carrier.rotation.y = 0;
        girl.legs.visible = false;
        girl.dress.visible = false;
        girl.band.visible = false;
        girl.armL.rotation.set(-1.2, 0, 0.5);
        girl.armR.rotation.set(-1.2, 0, -0.5);
      },
    },
  };

  let anim = { type: "idle" };
  let currentRoom = "客厅";
  let manualUntil = 0;

  function pickPose(slot, state) {
    const kind = slot.kind;
    const activity = slot.activity || "";
    if (kind === "sleep" || kind === "nap") return "sleep";
    if (kind === "sleepy") return "phone";
    if (kind === "wake") return "sit-bed";
    if (kind === "morning") return "wash";
    if (kind === "wash") return activity.search(/澡|浴/) >= 0 ? "bath" : "wash";
    if (kind === "cook") return "cook";
    if (kind === "work") return "sit-desk";
    if (kind === "meal") return "sit-table";
    if (kind === "free") {
      const sofa = activity.search(/沙发|电视|番|剧|影/);
      const game = activity.search(/游戏|玩|打/);
      const out = activity.search(/散步|出去|外面|买|窗/);
      const first = Math.min(
        ...[sofa, game, out].filter((i) => i >= 0).concat([Number.MAX_SAFE_INTEGER])
      );
      if (first === sofa) return "sit-sofa";
      if (first === game) return "sit-floor";
      if (first === out) return "stand-window";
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
    if (hour >= 6 && hour < 8) return { sky: 0xf7b98f, light: 0xffd9b0, sunI: 0.78, hemiI: 0.72 };
    if (hour >= 8 && hour < 17) return { sky: 0x8ec9f0, light: 0xfff2dd, sunI: 1.12, hemiI: 0.8 };
    if (hour >= 17 && hour < 19) return { sky: 0xe88f6a, light: 0xffc490, sunI: 0.86, hemiI: 0.68 };
    return { sky: 0x1b2244, light: 0x8090c0, sunI: 0.32, hemiI: 0.4 };
  }

  function update(state) {
    currentState = state;
    resetParts();

    const pose = pickPose(state.slot, state);
    const def = POSES[pose] || POSES["sit-floor"];
    def.apply();
    currentRoom = def.room;
    anim = { type: pose };

    const inBed = pose === "sleep" || pose === "phone";
    A.blanket.visible = inBed;
    A.blanketFold.visible = inBed;
    A.blanket.position.z = -2.35;
    A.blanketFold.position.z = -1.85;

    const minuteAngle = (state.minute / 60) * Math.PI * 2;
    const hourAngle = ((state.hour % 12) / 12) * Math.PI * 2 + (state.minute / 60) * (Math.PI / 6);
    A.minuteHand.rotation.z = -minuteAngle;
    A.hourHand.rotation.z = -hourAngle;

    const sc = skyColors(state.hour);
    scene.background.set(sc.sky);
    for (const g of A.glasses) g.material.color.set(sc.sky);
    sunLight.color.set(sc.light);
    sunLight.intensity = sc.sunI;
    hemi.intensity = sc.hemiI;
    const night = isNight(state.hour);
    A.sun.visible = !night;
    A.moon.visible = night;
    A.stars.material.opacity = night ? 0.9 : 0;
    A.starsE.material.opacity = night ? 0.9 : 0;
    const lampOn = night || state.asleep;
    for (const L of [A.lampLiving, A.lampKitchen, A.lampBath, A.lampBedroom]) {
      L.light.intensity = lampOn ? 1.4 : 0;
      L.bulb.material.emissiveIntensity = lampOn ? 1.2 : 0.05;
    }

    // 自动跟随镜头到当前房间（用户手动切过房间时，45 秒内不抢镜头）
    if (performance.now() > manualUntil) {
      const v = VIEWS[def.view] || VIEWS.overview;
      camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
      controls.target.set(v.target[0], v.target[1], v.target[2]);
      if (camera.fov !== v.fov) {
        camera.fov = v.fov;
        camera.updateProjectionMatrix();
      }
      controls.update();
    }

    return { room: currentRoom, pose };
  }

  function focusRoom(name) {
    manualUntil = performance.now() + 45000;
    const v = VIEWS[name] || VIEWS.overview;
    camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
    controls.target.set(v.target[0], v.target[1], v.target[2]);
    camera.fov = v.fov || 52;
    camera.updateProjectionMatrix();
    controls.update();
  }

  function resumeFollow() {
    manualUntil = 0;
  }

  // ---------------- 动画循环 ----------------
  const clock = new THREE.Clock();
  const headWorld = new THREE.Vector3();
  const headNDC = new THREE.Vector3();
  let blinkAt = 2;

  function tick() {
    const t = clock.getElapsedTime();
    const g = girl;

    g.ahoge.rotation.z = -0.35 + Math.sin(t * 2.2) * 0.14;
    g.tail.rotation.y = Math.sin(t * 1.6) * 0.22;

    if (t > blinkAt) {
      const dt = t - blinkAt;
      const k = dt < 0.12 ? 1 - dt / 0.12 : dt < 0.24 ? (dt - 0.12) / 0.12 : 1;
      for (const e of g.eyes) e.scale.y = Math.max(0.05, k);
      if (dt > 0.24) blinkAt = t + 2.2 + Math.random() * 3.5;
    }

    if (anim.type === "sleep" || anim.type === "phone") {
      const b = Math.sin(t * 1.6) * 0.5 + 0.5;
      g.head.position.y = 0.66 + b * 0.012;
      A.blanket.position.y = 0.62 + b * 0.012;
      A.duck.position.y = 0.55 + Math.sin(t * 2.0) * 0.012;
      A.duck.rotation.y = Math.sin(t * 0.8) * 0.4;
      zzzSprites.forEach((sp, i) => {
        const ph = (t * 0.5 + i / 3) % 1;
        g.head.getWorldPosition(headWorld);
        sp.position.set(headWorld.x + 0.15 + ph * 0.18, headWorld.y + 0.25 + ph * 0.45, headWorld.z + 0.05);
        sp.material.opacity = Math.sin(ph * Math.PI) * 0.9;
        sp.visible = true;
      });
    } else {
      zzzSprites.forEach((sp) => (sp.visible = false));
      const b = Math.sin(t * 1.8) * 0.5 + 0.5;
      g.head.position.y = 0.66 + b * 0.008;
      g.head.rotation.z = Math.sin(t * 0.5) * 0.03;
      A.duck.position.y = 0.55 + Math.sin(t * 2.0) * 0.012;
      if (anim.type === "sit-desk") {
        g.armL.rotation.x = -1.15 + Math.sin(t * 9) * 0.09;
        g.armR.rotation.x = -1.15 + Math.cos(t * 9) * 0.09;
      }
      if (anim.type === "sit-floor") {
        g.handheld.rotation.z = Math.sin(t * 5) * 0.1;
        g.handheld.position.y = 0.36 + Math.sin(t * 5) * 0.008;
      }
      if (anim.type === "wash") {
        g.armR.rotation.x = -1.2 + Math.sin(t * 3.2) * 0.22;
      }
      if (anim.type === "cook") {
        g.armL.rotation.x = -1.3 + Math.sin(t * 2.6) * 0.18;
      }
      if (anim.type === "bath") {
        g.head.position.y = 0.66 + Math.sin(t * 1.1) * 0.01;
      }
    }

    // 做饭：冒热气
    if (anim.type === "cook" || anim.type === "sit-table") {
      steamSprites.forEach((sp, i) => {
        const ph = (t * 0.4 + i / 4) % 1;
        sp.position.set(
          STOVE_TOP.x + Math.sin(ph * 6 + i) * 0.06,
          STOVE_TOP.y + ph * 0.7,
          STOVE_TOP.z + Math.cos(ph * 5 + i) * 0.05
        );
        sp.material.opacity = Math.sin(ph * Math.PI) * 0.55;
        sp.scale.setScalar(0.18 + ph * 0.3);
        sp.visible = true;
      });
    } else {
      steamSprites.forEach((sp) => (sp.visible = false));
    }

    // 洗澡：水面飞沫
    if (anim.type === "bath") {
      splashSprites.forEach((sp, i) => {
        const ph = (t * 0.7 + i / 5) % 1;
        const a = (i / 5) * Math.PI * 2;
        sp.position.set(
          TUB_CENTER.x + Math.cos(a) * 0.28,
          TUB_CENTER.y + 0.02 + ph * 0.25,
          TUB_CENTER.z + Math.sin(a) * 0.6
        );
        sp.material.opacity = Math.sin(ph * Math.PI) * 0.75;
        sp.scale.setScalar(0.08 + ph * 0.12);
        sp.visible = true;
      });
    } else {
      splashSprites.forEach((sp) => (sp.visible = false));
    }

    // 吃饭嘴巴
    if (anim.type === "sit-table") {
      g.mouth.scale.set(1, 1 + Math.abs(Math.sin(t * 4)) * 0.9, 1);
    } else {
      g.mouth.scale.set(1, 1, 1);
    }

    for (const L of [A.lampLiving, A.lampKitchen, A.lampBath, A.lampBedroom]) {
      if (L.light.intensity > 0.5) L.light.intensity = 1.4 + Math.sin(t * 3.1 + L.light.position.x) * 0.06;
    }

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

  return {
    update,
    focusRoom,
    resumeFollow,
    camera,
    renderer,
    onProgress(cb) {
      progressCb = cb;
    },
    get currentRoom() {
      return currentRoom;
    },
  };
}
