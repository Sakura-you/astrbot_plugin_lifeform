"""生活系统：作息表、体力状态、主动消息节奏。

它解决的是"这个角色除了回你消息之外，是不是还有自己的时间"这个问题——
回答里带上「我刚洗完澡」「现在困得要死」这类细节，人格才立得住。
"""

from __future__ import annotations

import random
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .settings import Settings

DEFAULT_SCHEDULE: list[dict] = [
    {"from": 0, "to": 7, "activity": "睡得很沉，被子踢到一边", "kind": "sleep"},
    {"from": 7, "to": 8, "activity": "醒了但还赖在床上，刷手机", "kind": "wake"},
    {"from": 8, "to": 9, "activity": "在卫生间洗漱，头发乱糟糟的", "kind": "wash"},
    {"from": 9, "to": 10, "activity": "在厨房煎蛋做早餐，油烟有点大", "kind": "cook"},
    {"from": 10, "to": 12, "activity": "坐在书桌前写东西，偶尔发呆", "kind": "work"},
    {"from": 12, "to": 13, "activity": "在餐桌吃午饭，纠结要不要再来一碗", "kind": "meal"},
    {"from": 13, "to": 14, "activity": "趴在床上睡午觉，睡得很沉", "kind": "nap"},
    {"from": 14, "to": 18, "activity": "继续在书桌前赶东西，脑子有点转不动", "kind": "work"},
    {"from": 18, "to": 19, "activity": "在厨房做晚饭，尝了一口觉得还行", "kind": "cook"},
    {"from": 19, "to": 22, "activity": "窝在沙发上看番，或者在地上打游戏", "kind": "free"},
    {"from": 22, "to": 23, "activity": "在浴缸里泡澡，头发还没干", "kind": "wash"},
    {"from": 23, "to": 24, "activity": "准备睡了，但还舍不得放下手机", "kind": "sleepy"},
]

_ENERGY_HINTS = (
    (80, "精神得能蹦起来"),
    (55, "状态还行"),
    (30, "有点累了"),
    (0, "快没电了，说话都有气无力"),
)


@dataclass
class LifeState:
    energy: float = 70.0
    last_tick: float = field(default_factory=time.time)
    weekday_outfit: str = ""

    def to_dict(self) -> dict:
        return {
            "energy": round(self.energy, 2),
            "last_tick": self.last_tick,
            "weekday_outfit": self.weekday_outfit,
        }

    @classmethod
    def from_dict(cls, data: dict | None) -> "LifeState":
        if not isinstance(data, dict):
            return cls()
        return cls(
            energy=max(0.0, min(100.0, float(data.get("energy", 70.0)))),
            last_tick=float(data.get("last_tick", time.time())),
            weekday_outfit=str(data.get("weekday_outfit", "")),
        )

    def tick(self, asleep: bool, now: float | None = None) -> None:
        now = now or time.time()
        hours = max(0.0, now - self.last_tick) / 3600.0
        if hours <= 0:
            return
        if asleep:
            self.energy = min(100.0, self.energy + 12.0 * hours)
        else:
            self.energy = max(0.0, self.energy - 4.0 * hours)
        self.last_tick = now

    @property
    def energy_hint(self) -> str:
        for threshold, hint in _ENERGY_HINTS:
            if self.energy >= threshold:
                return hint
        return "彻底没电了"


class LifeManager:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._schedule = self._load_schedule()

    # ------------------------------------------------------------------ 作息
    def _load_schedule(self) -> list[dict]:
        custom = self.settings.schedule
        schedule: list[dict] = []
        for item in custom:
            if not isinstance(item, dict):
                continue
            try:
                start = int(item.get("from", 0))
                end = int(item.get("to", 0))
            except (TypeError, ValueError):
                continue
            activity = str(item.get("activity", "")).strip()
            if not activity:
                continue
            schedule.append(
                {
                    "from": max(0, min(24, start)),
                    "to": max(0, min(24, end)),
                    "activity": activity,
                    "kind": str(item.get("kind", "free")),
                }
            )
        return schedule or DEFAULT_SCHEDULE

    @property
    def tz(self) -> ZoneInfo:
        try:
            return ZoneInfo(self.settings.timezone)
        except Exception:
            return ZoneInfo("Asia/Shanghai")

    def now(self) -> datetime:
        return datetime.now(self.tz)

    def is_asleep(self, moment: datetime | None = None) -> bool:
        moment = moment or self.now()
        hour = moment.hour
        wake, sleep = self.settings.wake_hour, self.settings.sleep_hour
        if wake == sleep:
            return False
        if wake < sleep:
            return hour < wake or hour >= sleep
        # 跨零点作息，例如 22 点睡、6 点起
        return sleep <= hour < wake

    @property
    def schedule_slots(self) -> list[dict]:
        """当前生效的作息表（WebUI 时间轴用）。"""
        return [
            {
                "from": int(slot["from"]),
                "to": int(slot["to"]),
                "activity": str(slot["activity"]),
                "kind": str(slot["kind"]),
            }
            for slot in self._schedule
        ]

    def current_slot(self, moment: datetime | None = None) -> dict:
        moment = moment or self.now()
        hour = moment.hour
        for slot in self._schedule:
            start, end = int(slot["from"]), int(slot["to"])
            if start <= end:
                if start <= hour < end:
                    return slot
            elif hour >= start or hour < end:
                return slot
        return {"activity": "在发呆", "kind": "free"}

    def is_quiet_hour(self, moment: datetime | None = None) -> bool:
        """睡觉时间不主动打扰。"""
        return self.is_asleep(moment)

    # ------------------------------------------------------------------ 描述
    def describe(self, state: LifeState, moment: datetime | None = None) -> str:
        moment = moment or self.now()
        slot = self.current_slot(moment)
        weekday = "一二三四五六日"[moment.weekday()]
        clock = moment.strftime("%H:%M")
        return (
            f"角色所在时间：周{weekday} {clock}；正在做的事：{slot['activity']}；"
            f"体力：{state.energy_hint}"
        )

    def activity_text(self, moment: datetime | None = None) -> str:
        return str(self.current_slot(moment).get("activity", "在发呆"))

    def greeting_window(self, moment: datetime | None = None) -> str:
        """给主动消息用的时段标签。"""
        moment = moment or self.now()
        hour = moment.hour
        if 5 <= hour < 9:
            return "清晨"
        if 9 <= hour < 12:
            return "上午"
        if 12 <= hour < 14:
            return "中午"
        if 14 <= hour < 18:
            return "下午"
        if 18 <= hour < 22:
            return "晚上"
        return "深夜"


class ProactivePlanner:
    """决定"什么时候可以主动找用户说话"。

    只做节奏控制，不负责生成内容，避免把 LLM 调用耦合进调度逻辑。
    """

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def state_key(self) -> str:
        return "proactive_state"

    def next_delay_seconds(self) -> float:
        minutes = random.uniform(
            self.settings.proactive_min_minutes,
            self.settings.proactive_max_minutes,
        )
        return minutes * 60

    def reset_day(self, state: dict, today: str) -> dict:
        if state.get("date") != today:
            state = {"date": today, "count": 0, "next_ts": time.time() + self.next_delay_seconds()}
        return state

    def can_send(self, state: dict, moment: datetime) -> bool:
        if not self.settings.proactive_enabled:
            return False
        if state.get("count", 0) >= self.settings.proactive_max_per_day:
            return False
        if time.time() < float(state.get("next_ts", 0)):
            return False
        return not self.is_quiet(moment)

    def is_quiet(self, moment: datetime) -> bool:
        hour = moment.hour
        wake, sleep = self.settings.wake_hour, self.settings.sleep_hour
        if wake == sleep:
            return False
        if wake < sleep:
            return hour < wake + 1 or hour >= sleep
        return sleep <= hour < wake

    def mark_sent(self, state: dict) -> dict:
        state["count"] = int(state.get("count", 0)) + 1
        state["next_ts"] = time.time() + self.next_delay_seconds()
        return state

    @staticmethod
    def today_key(moment: datetime) -> str:
        return moment.strftime("%Y-%m-%d")

    @staticmethod
    def first_delay_seconds(settings: Settings) -> float:
        return random.uniform(60, 300)


def relative_day_bounds(moment: datetime) -> tuple[datetime, datetime]:
    start = moment.replace(hour=0, minute=0, second=0, microsecond=0)
    return start, start + timedelta(days=1)
