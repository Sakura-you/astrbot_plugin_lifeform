"""情绪系统：PAD 三维模型 + 中文情绪词典。

为什么用 PAD 而不是「开心/难过/生气」几个离散档位：
离散档位在真实对话里会频繁抖动（一句话就从"开心"跳到"生气"），
而 PAD 可以连续累积、随时间回落，给人的感觉更像"这个人今天心情如何"。
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass, field


def _clamp(value: float, low: float = -1.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


@dataclass
class EmotionState:
    """愉悦（pleasure）、激活（arousal）、掌控（dominance），取值 -1 ~ 1。"""

    pleasure: float = 0.2
    arousal: float = 0.1
    dominance: float = 0.0
    updated_ts: float = field(default_factory=time.time)

    # ---------------------------------------------------------------- 序列化
    def to_dict(self) -> dict:
        return {
            "pleasure": round(self.pleasure, 4),
            "arousal": round(self.arousal, 4),
            "dominance": round(self.dominance, 4),
            "updated_ts": self.updated_ts,
        }

    @classmethod
    def from_dict(cls, data: dict | None, baseline: tuple[float, float, float]) -> "EmotionState":
        if not isinstance(data, dict):
            return cls(*baseline)
        return cls(
            pleasure=_clamp(float(data.get("pleasure", baseline[0]))),
            arousal=_clamp(float(data.get("arousal", baseline[1]))),
            dominance=_clamp(float(data.get("dominance", baseline[2]))),
            updated_ts=float(data.get("updated_ts", time.time())),
        )

    # ---------------------------------------------------------------- 演化
    def decay(
        self,
        baseline: tuple[float, float, float],
        half_life_minutes: int,
        now: float | None = None,
    ) -> None:
        """按半衰期向基线回落。长时间没人说话，情绪会慢慢归于平静。"""
        now = now or time.time()
        elapsed = max(0.0, now - self.updated_ts) / 60.0
        if elapsed <= 0:
            return
        factor = math.pow(0.5, elapsed / max(1, half_life_minutes))
        self.pleasure = baseline[0] + (self.pleasure - baseline[0]) * factor
        self.arousal = baseline[1] + (self.arousal - baseline[1]) * factor
        self.dominance = baseline[2] + (self.dominance - baseline[2]) * factor
        self.updated_ts = now

    def apply(
        self,
        delta: tuple[float, float, float],
        weight: float = 1.0,
        baseline: tuple[float, float, float] | None = None,
    ) -> None:
        dp, da, dd = delta
        self.pleasure = _clamp(self.pleasure + dp * weight)
        self.arousal = _clamp(self.arousal + da * weight)
        self.dominance = _clamp(self.dominance + dd * weight)
        self.updated_ts = time.time()

    # ---------------------------------------------------------------- 表达
    @property
    def label(self) -> str:
        p, a = self.pleasure, self.arousal
        if p >= 0.45 and a >= 0.3:
            return "兴奋"
        if p >= 0.45:
            return "开心"
        if p >= 0.18:
            return "有点高兴"
        if p <= -0.45 and a >= 0.3:
            return "生气"
        if p <= -0.45 and a <= -0.1:
            return "低落"
        if p <= -0.45:
            return "委屈"
        if p <= -0.18 and a >= 0.3:
            return "不安"
        if p <= -0.18:
            return "有点低落"
        return "平静"

    @property
    def energy_word(self) -> str:
        """给语气用的激活度描述，避免每轮都写「我很开心」。"""
        if self.arousal >= 0.45:
            return "精神很好，话有点多"
        if self.arousal >= 0.15:
            return "状态正常"
        if self.arousal >= -0.2:
            return "有点懒散"
        return "没什么力气，回复会短一些"

    def describe(self) -> str:
        return (
            f"当前心情：{self.label}"
            f"（愉悦 {self.pleasure:+.2f}，激活 {self.arousal:+.2f}，"
            f"掌控 {self.dominance:+.2f}）；{self.energy_word}"
        )


# (愉悦, 激活, 掌控) 三元组增量
_LEXICON: dict[str, tuple[float, float, float]] = {
    # 亲昵、夸奖 —— 开心且害羞（掌控感略微下降）
    "喜欢你": (0.35, 0.20, -0.10),
    "爱你": (0.40, 0.22, -0.12),
    "想你": (0.30, 0.15, -0.05),
    "抱抱": (0.30, 0.12, -0.08),
    "摸摸": (0.25, 0.05, -0.05),
    "亲亲": (0.35, 0.25, -0.15),
    "可爱": (0.30, 0.18, -0.10),
    "好棒": (0.30, 0.20, 0.10),
    "厉害": (0.28, 0.18, 0.08),
    "谢谢": (0.18, 0.02, 0.02),
    "乖": (0.22, 0.05, -0.06),
    "宝贝": (0.30, 0.15, -0.10),
    "老婆": (0.35, 0.25, -0.15),
    # 惊讶 —— 高激活
    "哇": (0.10, 0.35, -0.05),
    "真的假的": (0.05, 0.35, 0.00),
    "天啊": (0.00, 0.35, -0.05),
    "居然": (0.02, 0.28, 0.00),
    # 冷淡、敷衍 —— 愉悦下降
    "随便": (-0.18, -0.05, 0.00),
    "无所谓": (-0.22, -0.08, 0.00),
    "懒得": (-0.15, -0.10, 0.00),
    "哦": (-0.08, -0.10, 0.00),
    "嗯": (-0.05, -0.08, 0.00),
    "闭嘴": (-0.35, 0.30, -0.10),
    # 指责、攻击 —— 生气（愉悦降、激活升）
    "笨": (-0.25, 0.20, -0.10),
    "蠢": (-0.35, 0.28, -0.15),
    "滚": (-0.50, 0.40, -0.20),
    "讨厌": (-0.35, 0.25, -0.15),
    "垃圾": (-0.45, 0.35, -0.20),
    "没用": (-0.40, 0.20, -0.25),
    "恶心": (-0.50, 0.30, -0.15),
    # 低落话题 —— 共情，愉悦降、激活降
    "难过": (-0.30, -0.15, 0.00),
    "累": (-0.20, -0.18, 0.00),
    "想哭": (-0.35, -0.20, -0.05),
    "压力": (-0.22, -0.10, -0.05),
    "分手": (-0.40, -0.10, 0.00),
    "崩溃": (-0.45, 0.15, -0.15),
    # 久别重逢
    "好久不见": (0.30, 0.25, 0.00),
}


def stimulus_from_text(text: str) -> tuple[float, float, float] | None:
    """从一条用户消息里提取情绪冲击。命中越多越强，但做上限截断。"""
    if not text:
        return None
    hits: list[tuple[float, float, float]] = []
    for word, delta in _LEXICON.items():
        if word in text:
            hits.append(delta)
            if len(hits) >= 3:
                break
    if not hits:
        return None
    # 取平均而不是累加：一句话里出现三个负面词不至于让情绪瞬间崩到底
    dp = sum(h[0] for h in hits) / len(hits) * min(1.5, 0.6 + 0.2 * len(hits))
    da = sum(h[1] for h in hits) / len(hits) * min(1.5, 0.6 + 0.2 * len(hits))
    dd = sum(h[2] for h in hits) / len(hits) * min(1.5, 0.6 + 0.2 * len(hits))
    return dp, da, dd


def appraisal_prompt(text: str) -> str:
    """让 LLM 给这句话的情绪打分，返回结构化要求。"""
    return (
        "你在为一句聊天消息做情绪评估。请只输出一个 JSON 对象，不要任何解释。\n"
        '格式：{"pleasure": -1~1, "arousal": -1~1, "dominance": -1~1}\n'
        "其中 pleasure 表示这句话让人愉悦还是不适，"
        "arousal 表示被激起情绪的强度，dominance 表示说话者/听者的掌控感。\n"
        f"消息：{text}"
    )


def parse_appraisal(raw: str) -> tuple[float, float, float] | None:
    """从 LLM 输出里抠出三元组，容忍代码块包裹与多余文字。"""
    if not raw:
        return None
    import json
    import re

    match = re.search(r"\{[^{}]*\}", raw, re.S)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    try:
        return (
            _clamp(float(data["pleasure"])),
            _clamp(float(data["arousal"])),
            _clamp(float(data["dominance"])),
        )
    except (KeyError, TypeError, ValueError):
        return None
