// 她的房间 —— 3D 版。
// 数据来自后端 /room 接口：作息决定她在房间的哪个位置、摆什么姿势；
// 3D 场景（Three.js）负责房间模型与鲸鱼娘小人；侧栏面板展示情绪/记忆/素材。
import { createRoomScene } from "./scene3d.js";

const bridge = window.AstrBotPluginView;
if (!bridge) {
  document.body.innerHTML =
    '<p style="padding:24px">此页面需要在 AstrBot WebUI 的插件视图中打开。</p>';
} else {
  main();
}

let selectedUmo = "";
let timer = null;
let scene = null;

async function main() {
  const ctx = await bridge.ready();
  document.getElementById("view-title").textContent =
    bridge.t("views.room.title", "她的房间");
  document.title = document.getElementById("view-title").textContent;

  // 3D 场景（拖拽旋转 / 滚轮缩放）
  scene = createRoomScene(
    document.getElementById("scene3d"),
    document.getElementById("activity-bubble")
  );

  // 家具模型加载进度
  const caption = document.getElementById("scene-caption");
  scene.onProgress((done, all) => {
    caption.textContent =
      done < all ? `正在把家具搬进房间… ${done}/${all}` : "";
  });

  // 房间镜头切换
  const tabs = document.getElementById("room-tabs");
  if (tabs) {
    tabs.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-room]");
      if (!btn) return;
      scene.focusRoom(btn.dataset.room);
      tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
    });
    const initView = new URLSearchParams(location.search).get("view");
    if (initView && tabs.querySelector(`button[data-room="${initView}"]`)) {
      scene.focusRoom(initView);
      tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.room === initView));
    }
  }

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
  let room = "";
  if (scene) room = (scene.update(state) || {}).room || "";
  document.getElementById("activity-bubble").querySelector("span").textContent =
    state.slot.activity;
  document.getElementById("scene-caption").textContent =
    `${state.name}${state.asleep ? "已经睡着了" : "正在"}${room ? `（${room}）` : ""}${state.asleep ? "" : state.slot.activity} · 体力 ${Math.round(state.energy)}% · 拖动旋转视角`;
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
  const KIND_COLORS = {
    sleep: "#5b6bb0",
    wake: "#d8a05c",
    wash: "#7fc0d8",
    cook: "#e0975c",
    morning: "#e8c170",
    work: "#7fa3c9",
    meal: "#e2857f",
    nap: "#8f86c9",
    free: "#9ec9a4",
    sleepy: "#b58cc9",
  };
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
  const map = {
    sleep: "睡觉",
    wake: "赖床",
    wash: /澡|浴/.test(slot.activity) ? "泡澡" : "洗漱",
    cook: "做饭",
    morning: "洗漱",
    work: "忙",
    meal: "吃饭",
    nap: "午睡",
    free: "自由",
    sleepy: "睡前",
  };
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
