// 她的房间 —— 房间模型渲染。
// 状态全部来自后端 /room 接口：作息决定她在房间的哪个位置、摆什么姿势；
// 情绪/记忆/素材在侧栏面板展示。无外部依赖。

const bridge = window.AstrBotPluginView;
if (!bridge) {
  document.body.innerHTML =
    '<p style="padding:24px">此页面需要在 AstrBot WebUI 的插件视图中打开。</p>';
} else {
  main();
}

const PALETTE = {
  hair: "#8d7bb8",
  hairDark: "#6f5f9a",
  dress: "#f2a5b5",
  dressDark: "#e893a6",
  skin: "#ffe3d0",
  line: "#4a3f5c",
  shoe: "#6b5b8f",
};

// 每种姿势的落点（SVG 坐标）与气泡锚点（归一化 %）
const POSE_ANCHORS = {
  sleep: { x: 108, y: 348, bubble: [140, 275] },
  phone: { x: 108, y: 348, bubble: [150, 270] },
  "sit-bed": { x: 236, y: 400, bubble: [240, 258] },
  "stand-mirror": { x: 830, y: 398, bubble: [830, 262] },
  "stand-window": { x: 176, y: 398, bubble: [176, 262] },
  "sit-desk": { x: 482, y: 352, bubble: [482, 248] },
  "sit-table": { x: 662, y: 352, bubble: [662, 250] },
  "sit-floor": { x: 460, y: 462, bubble: [460, 360] },
};

const KIND_COLORS = {
  sleep: "#5b6bb0",
  wake: "#d8a05c",
  morning: "#e8c170",
  work: "#7fa3c9",
  meal: "#e2857f",
  nap: "#8f86c9",
  free: "#9ec9a4",
  sleepy: "#b58cc9",
};

let selectedUmo = "";
let timer = null;

async function main() {
  const ctx = await bridge.ready();
  document.getElementById("view-title").textContent =
    bridge.t("views.room.title", "她的房间");
  document.title = document.getElementById("view-title").textContent;

  const sel = document.getElementById("session");
  sel.addEventListener("change", () => {
    selectedUmo = sel.value;
    loadRoom();
  });

  await loadSessions();
  await loadRoom();
  timer = setInterval(loadRoom, 10000);
  window.addEventListener("beforeunload", () => clearInterval(timer));
  void ctx;
}

async function loadSessions() {
  const sel = document.getElementById("session");
  try {
    const data = await bridge.apiGet("sessions");
    const sessions = data.sessions || [];
    sel.innerHTML = "";
    if (!sessions.length) {
      sel.innerHTML = '<option value="">（还没有聊天记录）</option>';
      selectedUmo = "";
      return;
    }
    for (const s of sessions) {
      const opt = document.createElement("option");
      opt.value = s.umo;
      opt.textContent = `${friendlyUmo(s.umo)}（${s.turns} 轮）`;
      sel.appendChild(opt);
    }
    if (![...sel.options].some((o) => o.value === selectedUmo)) {
      selectedUmo = sessions[0].umo;
    }
    sel.value = selectedUmo;
  } catch (err) {
    sel.innerHTML = '<option value="">（会话读取失败）</option>';
    console.error(err.message);
  }
}

function friendlyUmo(umo) {
  const parts = String(umo).split(":");
  if (parts.length >= 3) {
    const platform = parts[0];
    const kind = parts[1].includes("Group") ? "群" : "私聊";
    return `${platform} · ${kind} ${parts[2]}`;
  }
  return umo;
}

async function loadRoom() {
  let state;
  try {
    state = await bridge.apiGet("room", selectedUmo ? { umo: selectedUmo } : {});
  } catch (err) {
    toast(`加载失败：${err.message}`);
    return;
  }
  render(state);
}

/* ================= 渲染 ================= */

function render(state) {
  renderHeader(state);
  renderScene(state);
  renderMood(state);
  renderSchedule(state);
  renderMemory(state);
  renderAssets(state);
}

function renderHeader(state) {
  document.getElementById("subtitle").textContent =
    `${state.name} · ${state.timezone} 周${state.weekday} ${state.now}`;
  const badge = document.getElementById("mood-badge");
  badge.textContent = state.emotion.label;
}

function renderScene(state) {
  const pose = pickPose(state.slot, state);
  applyPose(pose, state);
  applySky(state.hour);
  applyClock(state.hour, state.minute);
  const lampOn = isNight(state.hour) || state.asleep;
  document.getElementById("lamp-glow-circle").setAttribute("opacity", lampOn ? "0.9" : "0");
  document.getElementById("night-overlay").setAttribute(
    "opacity",
    isNight(state.hour) ? "0.16" : "0"
  );
  document.getElementById("scene-caption").textContent =
    `${state.name}${state.asleep ? "已经睡着了" : "正在："}${state.slot.activity} · 体力 ${Math.round(state.energy)}%`;
}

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
    // 文案可能同时写“打游戏”和“出去散步”，按谁先出现选姿势
    const indoors = activity.search(/游戏|看番|打|玩/);
    const outdoors = activity.search(/散步|出去|外面|买/);
    if (indoors >= 0 && (outdoors < 0 || indoors < outdoors)) return "sit-floor";
    if (outdoors >= 0) return "stand-window";
    return "sit-floor";
  }
  if (state.energy < 20) return "sit-bed";
  return "sit-floor";
}

function applyPose(pose, state) {
  const anchor = POSE_ANCHORS[pose] || POSE_ANCHORS["sit-floor"];
  const character = document.getElementById("character");
  character.innerHTML = POSE_BUILDERS[pose](state);
  character.setAttribute("transform", `translate(${anchor.x},${anchor.y})`);

  const bubble = document.getElementById("activity-bubble");
  bubble.querySelector("span").textContent = state.slot.activity;
  bubble.hidden = false;
  bubble.style.left = `${(anchor.bubble[0] / 960) * 100}%`;
  bubble.style.top = `${(anchor.bubble[1] / 540) * 100}%`;
}

function isNight(hour) {
  return hour >= 19 || hour < 6;
}

function applySky(hour) {
  const sky = document.getElementById("sky");
  const stars = document.getElementById("stars");
  const sun = document.getElementById("sun");
  const moon = document.getElementById("moon");
  let grad = "url(#sky-day)";
  if (hour >= 6 && hour < 8) grad = "url(#sky-dawn)";
  else if (hour >= 8 && hour < 17) grad = "url(#sky-day)";
  else if (hour >= 17 && hour < 19) grad = "url(#sky-dusk)";
  else grad = "url(#sky-night)";
  sky.setAttribute("fill", grad);
  const night = isNight(hour);
  stars.setAttribute("opacity", night ? "1" : "0");
  moon.setAttribute("opacity", night ? "1" : "0");
  sun.setAttribute("opacity", night ? "0" : "1");
}

function applyClock(hour, minute) {
  const minuteAngle = (minute / 60) * 360;
  const hourAngle = ((hour % 12) / 12) * 360 + (minute / 60) * 30;
  rotateHand("clock-minute", minuteAngle);
  rotateHand("clock-hour", hourAngle);
}

function rotateHand(id, angle) {
  const el = document.getElementById(id);
  const cx = Number(el.getAttribute("x1"));
  const cy = Number(el.getAttribute("y1"));
  // 时针/分针的起点 (x1,y1) 就是表盘圆心，绕它旋转
  el.setAttribute("transform", `rotate(${angle} ${cx} ${cy})`);
}

function renderMood(state) {
  document.getElementById("emotion-label").textContent =
    `${state.emotion.label} · ${state.slot.activity}`;
  setBar("bar-p", state.emotion.pleasure);
  setBar("bar-a", state.emotion.arousal);
  setBar("bar-d", state.emotion.dominance);
  const energyPct = Math.max(0, Math.min(100, state.energy));
  const energyBar = document.getElementById("bar-energy");
  energyBar.style.left = "0";
  energyBar.style.width = `${energyPct}%`;
  document.getElementById("energy-num").textContent = `${Math.round(state.energy)}%`;
}

function setBar(id, value) {
  const el = document.getElementById(id);
  const pct = ((value + 1) / 2) * 100;
  if (pct >= 50) {
    el.style.left = "50%";
    el.style.width = `${pct - 50}%`;
  } else {
    el.style.left = `${pct}%`;
    el.style.width = `${50 - pct}%`;
  }
}

function renderSchedule(state) {
  const timeline = document.getElementById("timeline");
  timeline.innerHTML = "";
  for (const slot of state.schedule) {
    const from = slot.from;
    const to = slot.to <= from ? 24 : slot.to;
    const div = document.createElement("div");
    div.className = "slot";
    div.style.width = `${((to - from) / 24) * 100}%`;
    div.style.background = KIND_COLORS[slot.kind] || "#999";
    div.title = `${pad2(from)}-${pad2(to)} ${slot.activity}`;
    div.textContent = shortLabel(slot);
    timeline.appendChild(div);
  }
  const marker = document.createElement("div");
  marker.className = "now-marker";
  marker.style.left = `${((state.hour + state.minute / 60) / 24) * 100}%`;
  timeline.appendChild(marker);

  let hours = timeline.parentElement.querySelector(".timeline-hours");
  if (!hours) {
    hours = document.createElement("div");
    hours.className = "timeline-hours";
    timeline.after(hours);
  }
  hours.innerHTML = "";
  for (const h of [0, 6, 12, 18]) {
    const span = document.createElement("span");
    span.textContent = `${pad2(h)}:00`;
    hours.appendChild(span);
  }
  document.getElementById("activity-text").textContent = state.slot.activity;
}

function shortLabel(slot) {
  const map = { sleep: "睡觉", wake: "赖床", morning: "洗漱", work: "忙", meal: "吃饭", nap: "午睡", free: "自由", sleepy: "睡前" };
  return map[slot.kind] || "";
}

function renderMemory(state) {
  document.getElementById("count-messages").textContent = state.counts.messages;
  document.getElementById("count-facts").textContent = state.counts.facts;
  document.getElementById("count-summaries").textContent = state.counts.summaries;
  const ul = document.getElementById("facts");
  ul.innerHTML = "";
  if (!state.facts.length) {
    ul.innerHTML = '<li class="empty-hint">还没有长期记忆，先去和她说几句话吧。</li>';
    return;
  }
  for (const fact of state.facts) {
    const li = document.createElement("li");
    const content = document.createElement("span");
    content.textContent = fact.content;
    const weight = document.createElement("span");
    weight.className = "w";
    weight.textContent = `×${fact.weight}`;
    li.append(content, weight);
    ul.appendChild(li);
  }
}

function renderAssets(state) {
  const chips = document.getElementById("sticker-chips");
  chips.innerHTML = "";
  const entries = Object.entries(state.stickers || {});
  if (!entries.length) {
    chips.innerHTML = '<span class="chip">表情包库为空</span>';
  } else {
    for (const [name, count] of entries) {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = `${name} ×${count}`;
      chips.appendChild(chip);
    }
  }
  const featureChips = document.getElementById("feature-chips");
  featureChips.innerHTML = "";
  const featureNames = {
    memory: "记忆",
    emotion: "情绪",
    life: "生活",
    voice: "语音",
    cover: "翻唱",
    proactive: "主动消息",
  };
  for (const [key, label] of Object.entries(featureNames)) {
    const chip = document.createElement("span");
    const on = Boolean(state.features[key]);
    chip.className = `chip ${on ? "on" : ""}`;
    chip.textContent = on ? `${label} ✓` : `${label} ✗`;
    featureChips.appendChild(chip);
  }
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.hidden = false;
  setTimeout(() => {
    el.hidden = true;
  }, 2500);
}

/* ================= 人物绘制 ================= */

// 共用部件：头（正面/侧面）
function headFront({ eyes = "open", mouth = "smile", extra = "" } = {}) {
  const eye =
    eyes === "closed"
      ? `<path d="M -9 -95 q 3 3 6 0 M 5 -95 q 3 3 6 0" stroke="${PALETTE.line}" fill="none" stroke-width="1.8" stroke-linecap="round"/>`
      : `<ellipse cx="-6" cy="-95" rx="2.4" ry="3.4" fill="${PALETTE.line}"/><ellipse cx="8" cy="-95" rx="2.4" ry="3.4" fill="${PALETTE.line}"/>`;
  const mouthPath =
    mouth === "flat"
      ? `<path d="M -3 -86 h 6" stroke="${PALETTE.line}" fill="none" stroke-width="1.6" stroke-linecap="round"/>`
      : `<path d="M -3 -87 q 3 3 6 0" stroke="${PALETTE.line}" fill="none" stroke-width="1.6" stroke-linecap="round"/>`;
  return `
    <path d="M -25 -101 A 25 25 0 0 1 25 -101 L 27 -74 Q 0 -66 -27 -74 Z" fill="${PALETTE.hair}"/>
    <path d="M -24 -97 Q -12 -115 12 -111 Q 22 -107 24 -96 Q 10 -105 -2 -100 Q -13 -99 -24 -97 Z" fill="${PALETTE.hairDark}"/>
    <circle cx="0" cy="-94" r="22" fill="${PALETTE.skin}"/>
    ${eye}
    <ellipse cx="-12" cy="-87" rx="4" ry="2.4" fill="#f6b1b1" opacity="0.75"/>
    <ellipse cx="14" cy="-87" rx="4" ry="2.4" fill="#f6b1b1" opacity="0.75"/>
    ${mouthPath}
    ${extra}
  `;
}

function bodyFront() {
  return `
    <path d="M -17 -70 Q -21 -46 -14 -26 L 14 -26 Q 21 -46 17 -70 Q 0 -78 -17 -70 Z" fill="${PALETTE.dress}"/>
    <path d="M -14 -26 L 14 -26 L 12 -20 L -12 -20 Z" fill="${PALETTE.dressDark}"/>
  `;
}

function legsFront(len = 26) {
  return `
    <rect x="-9" y="-${len}" width="7" height="${len}" rx="3" fill="${PALETTE.skin}"/>
    <rect x="3" y="-${len}" width="7" height="${len}" rx="3" fill="${PALETTE.skin}"/>
    <rect x="-13" y="-9" width="13" height="9" rx="4" fill="${PALETTE.shoe}"/>
    <rect x="0" y="-9" width="13" height="9" rx="4" fill="${PALETTE.shoe}"/>
  `;
}

function legsCrossed() {
  return `
    <path d="M -18 -14 Q 0 -2 18 -14 Q 8 -6 2 -6 L -2 -6 Q -8 -6 -18 -14 Z" fill="${PALETTE.skin}"/>
    <rect x="-20" y="-14" width="40" height="9" rx="4.5" fill="${PALETTE.skin}"/>
    <rect x="-22" y="-10" width="16" height="8" rx="4" fill="${PALETTE.shoe}"/>
    <rect x="6" y="-10" width="16" height="8" rx="4" fill="${PALETTE.shoe}"/>
  `;
}

const POSE_BUILDERS = {
  // 躺在床上（被 blanket 盖住身体，只露头和一只手）
  sleep: () => `
    <g class="breathe">
      <path d="M -26 -6 Q -34 18 -18 26 L 20 26 Q 32 16 24 -6 Q 0 -14 -26 -6 Z" fill="${PALETTE.hair}"/>
      <circle cx="-2" cy="4" r="20" fill="${PALETTE.skin}"/>
      <path d="M -22 -4 Q -10 -20 12 -16 Q 22 -12 22 0 Q 8 -8 -4 -4 Q -14 -4 -22 -4 Z" fill="${PALETTE.hairDark}"/>
      <path d="M -9 2 q 3 3 6 0 M 4 2 q 3 3 6 0" stroke="${PALETTE.line}" fill="none" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M -3 10 q 3 2.4 6 0" stroke="${PALETTE.line}" fill="none" stroke-width="1.5" stroke-linecap="round"/>
      <ellipse cx="-13" cy="8" rx="3.6" ry="2.2" fill="#f6b1b1" opacity="0.75"/>
      <rect x="14" y="2" width="20" height="7" rx="3.5" fill="${PALETTE.skin}"/>
      <g fill="#8f86c9" font-size="15" font-family="serif">
        <text class="zzz" x="18" y="-22">z</text>
        <text class="zzz z2" x="30" y="-32">z</text>
        <text class="zzz z3" x="42" y="-44">z</text>
      </g>
    </g>
  `,

  // 躺着刷手机（屏幕微光照脸）
  phone: () => `
    <g class="breathe">
      <path d="M -26 -6 Q -34 18 -18 26 L 20 26 Q 32 16 24 -6 Q 0 -14 -26 -6 Z" fill="${PALETTE.hair}"/>
      <circle cx="-2" cy="4" r="20" fill="${PALETTE.skin}"/>
      <path d="M -22 -4 Q -10 -20 12 -16 Q 22 -12 22 0 Q 8 -8 -4 -4 Q -14 -4 -22 -4 Z" fill="${PALETTE.hairDark}"/>
      <ellipse cx="-8" cy="2" rx="2.2" ry="3" fill="${PALETTE.line}"/>
      <ellipse cx="6" cy="2" rx="2.2" ry="3" fill="${PALETTE.line}"/>
      <path d="M -3 10 q 3 2.4 6 0" stroke="${PALETTE.line}" fill="none" stroke-width="1.5" stroke-linecap="round"/>
      <ellipse cx="-13" cy="8" rx="3.6" ry="2.2" fill="#f6b1b1" opacity="0.8"/>
      <rect x="8" y="-2" width="26" height="6" rx="3" fill="${PALETTE.skin}"/>
      <g>
        <rect x="26" y="-16" width="16" height="24" rx="3" fill="#5b6b8f"/>
        <rect class="phone-glow" x="28.5" y="-13" width="11" height="18" rx="1.5" fill="#dff1fb"/>
      </g>
    </g>
  `,

  // 坐在床沿，揉眼睛
  "sit-bed": () => `
    <g>
      ${legsFront(34)}
      ${bodyFront()}
      ${headFront({ eyes: "closed" })}
      <circle cx="-8" cy="-95" r="5" fill="${PALETTE.skin}"/>
      <circle cx="10" cy="-95" r="5" fill="${PALETTE.skin}"/>
      <path d="M -8 -95 q 2 1.6 4 0 M 8 -95 q 2 1.6 4 0" stroke="${PALETTE.line}" fill="none" stroke-width="1.4" stroke-linecap="round"/>
    </g>
  `,

  // 站在镜子前（正面）
  "stand-mirror": () => `
    <g class="breathe">
      ${legsFront()}
      ${bodyFront()}
      <rect x="-26" y="-70" width="7" height="32" rx="3.5" fill="${PALETTE.skin}" transform="rotate(-8)"/>
      <rect x="19" y="-70" width="7" height="32" rx="3.5" fill="${PALETTE.skin}" transform="rotate(8)"/>
      ${headFront()}
    </g>
  `,

  // 站在窗边（背面，看窗外）
  "stand-window": () => `
    <g class="breathe">
      ${legsFront()}
      <path d="M -17 -70 Q -21 -46 -14 -26 L 14 -26 Q 21 -46 17 -70 Q 0 -78 -17 -70 Z" fill="${PALETTE.dress}"/>
      <rect x="-26" y="-70" width="7" height="32" rx="3.5" fill="${PALETTE.skin}" transform="rotate(-10)"/>
      <rect x="19" y="-70" width="7" height="32" rx="3.5" fill="${PALETTE.skin}" transform="rotate(10)"/>
      <circle cx="0" cy="-94" r="22" fill="${PALETTE.skin}"/>
      <path d="M -25 -100 A 25 25 0 0 1 25 -100 L 30 -60 Q 0 -50 -30 -60 Z" fill="${PALETTE.hair}"/>
      <path d="M -24 -98 Q -12 -114 12 -111 Q 22 -107 24 -96 Q 10 -104 -2 -100 Q -13 -99 -24 -98 Z" fill="${PALETTE.hairDark}"/>
      <path d="M -20 -70 L 20 -70" stroke="${PALETTE.dressDark}" stroke-width="3" stroke-linecap="round"/>
    </g>
  `,

  // 坐在书桌前打字（侧面朝左）
  "sit-desk": () => `
    <g>
      <path d="M 2 -34 Q -30 -28 -38 -6 Q -36 0 -28 0 L -10 0 Q 6 -6 8 -20 Z" fill="${PALETTE.dress}"/>
      <rect x="-34" y="-4" width="9" height="22" rx="4" fill="${PALETTE.skin}"/>
      <rect x="-16" y="-4" width="9" height="22" rx="4" fill="${PALETTE.skin}"/>
      <rect x="-37" y="14" width="14" height="8" rx="3" fill="${PALETTE.shoe}"/>
      <rect x="-19" y="14" width="14" height="8" rx="3" fill="${PALETTE.shoe}"/>
      <rect x="0" y="-56" width="26" height="9" rx="4" fill="${PALETTE.skin}" transform="rotate(-24 0 -56)"/>
      <circle cx="-8" cy="-72" r="20" fill="${PALETTE.skin}"/>
      <path d="M -30 -76 A 22 22 0 0 1 12 -80 L 20 -50 Q -2 -44 -20 -56 Z" fill="${PALETTE.hair}"/>
      <circle cx="30" cy="-84" r="8" fill="${PALETTE.hairDark}"/>
      <ellipse cx="-16" cy="-72" rx="2.2" ry="3" fill="${PALETTE.line}"/>
      <path d="M -20 -64 q 3 2.6 6 0" stroke="${PALETTE.line}" fill="none" stroke-width="1.5" stroke-linecap="round"/>
      <ellipse cx="-22" cy="-66" rx="3.4" ry="2" fill="#f6b1b1" opacity="0.75"/>
    </g>
  `,

  // 坐在小凳吃饭（侧面朝右）
  "sit-table": () => `
    <g>
      <path d="M -2 -34 Q 30 -28 38 -6 Q 36 0 28 0 L 10 0 Q -6 -6 -8 -20 Z" fill="${PALETTE.dress}"/>
      <rect x="25" y="-4" width="9" height="22" rx="4" fill="${PALETTE.skin}"/>
      <rect x="7" y="-4" width="9" height="22" rx="4" fill="${PALETTE.skin}"/>
      <rect x="23" y="14" width="14" height="8" rx="3" fill="${PALETTE.shoe}"/>
      <rect x="5" y="14" width="14" height="8" rx="3" fill="${PALETTE.shoe}"/>
      <rect x="-26" y="-56" width="26" height="9" rx="4" fill="${PALETTE.skin}" transform="rotate(24 0 -56)"/>
      <circle cx="8" cy="-72" r="20" fill="${PALETTE.skin}"/>
      <path d="M -12 -80 A 22 22 0 0 1 30 -76 L 20 -50 Q -2 -44 -16 -58 Z" fill="${PALETTE.hair}"/>
      <circle cx="-14" cy="-84" r="8" fill="${PALETTE.hairDark}"/>
      <ellipse cx="17" cy="-72" rx="2.2" ry="3" fill="${PALETTE.line}"/>
      <path d="M 14 -64 q 3 2.6 6 0" stroke="${PALETTE.line}" fill="none" stroke-width="1.5" stroke-linecap="round"/>
      <ellipse cx="23" cy="-66" rx="3.4" ry="2" fill="#f6b1b1" opacity="0.75"/>
    </g>
  `,

  // 坐在地毯上打游戏（正面，盘腿）
  "sit-floor": () => `
    <g class="breathe">
      ${legsCrossed()}
      <path d="M -16 -64 Q -20 -44 -13 -22 L 13 -22 Q 20 -44 16 -64 Q 0 -72 -16 -64 Z" fill="${PALETTE.dress}"/>
      <rect x="-26" y="-58" width="8" height="30" rx="4" fill="${PALETTE.skin}" transform="rotate(28 -26 -58)"/>
      <rect x="18" y="-58" width="8" height="30" rx="4" fill="${PALETTE.skin}" transform="rotate(-28 18 -58)"/>
      ${headFront({ eyes: "open" })}
      <g>
        <rect x="-13" y="-46" width="26" height="14" rx="4" fill="#5b6b8f"/>
        <rect class="phone-glow" x="-10" y="-43" width="20" height="8" rx="1.5" fill="#dff1fb"/>
      </g>
    </g>
  `,
};
