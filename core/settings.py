"""配置读取工具。

AstrBot 会把 ``_conf_schema.json`` 生成的配置以 ``AstrBotConfig``（dict 子类）
的形式传进插件构造函数。这里做一层薄封装：所有读取都带默认值，缺字段、
类型不对都不会让插件抛异常。
"""

from __future__ import annotations

import json
from typing import Any


def dig(config: Any, path: str, default: Any = None) -> Any:
    """按 ``a.b.c`` 的路径取配置，任何一层缺失都返回 ``default``。"""
    node: Any = config
    for part in path.split("."):
        if node is None:
            return default
        if isinstance(node, dict):
            node = node.get(part)
        else:
            node = getattr(node, part, None)
    return default if node is None else node


def dig_float(config: Any, path: str, default: float) -> float:
    try:
        return float(dig(config, path, default))
    except (TypeError, ValueError):
        return default


def dig_int(config: Any, path: str, default: int) -> int:
    try:
        return int(float(dig(config, path, default)))
    except (TypeError, ValueError):
        return default


def dig_bool(config: Any, path: str, default: bool) -> bool:
    value = dig(config, path, default)
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "on"}
    return bool(value)


def dig_str(config: Any, path: str, default: str = "") -> str:
    value = dig(config, path, default)
    if value is None:
        return default
    return str(value)


def dig_json(config: Any, path: str, default: Any) -> Any:
    """读取一个存放 JSON 字符串的配置项。"""
    raw = dig_str(config, path, "")
    if not raw.strip():
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


class Settings:
    """把散落的配置路径收敛成属性，主流程读起来更干净。"""

    def __init__(self, config: Any) -> None:
        self._raw = config

    def reload(self, config: Any) -> None:
        self._raw = config

    # ---- 人格 ----
    @property
    def name(self) -> str:
        return dig_str(self._raw, "persona.name", "小满")

    @property
    def identity(self) -> str:
        return dig_str(self._raw, "persona.identity", "")

    @property
    def personality(self) -> str:
        return dig_str(self._raw, "persona.personality", "")

    @property
    def speech_style(self) -> str:
        return dig_str(self._raw, "persona.speech_style", "")

    @property
    def catchphrase(self) -> str:
        return dig_str(self._raw, "persona.catchphrase", "")

    @property
    def taboo(self) -> str:
        return dig_str(self._raw, "persona.taboo", "")

    @property
    def extra_prompt(self) -> str:
        return dig_str(self._raw, "persona.extra_prompt", "")

    # ---- 记忆 ----
    @property
    def memory_enabled(self) -> bool:
        return dig_bool(self._raw, "memory.enabled", True)

    @property
    def memory_max_recent(self) -> int:
        return max(0, dig_int(self._raw, "memory.max_recent", 8))

    @property
    def memory_fact_inject(self) -> int:
        return max(0, dig_int(self._raw, "memory.fact_inject", 5))

    @property
    def memory_extract_every(self) -> int:
        return max(0, dig_int(self._raw, "memory.extract_every", 6))

    @property
    def memory_record_group_all(self) -> bool:
        return dig_bool(self._raw, "memory.record_group_all", False)

    @property
    def memory_retention_days(self) -> int:
        return max(1, dig_int(self._raw, "memory.retention_days", 180))

    # ---- 情绪 ----
    @property
    def emotion_enabled(self) -> bool:
        return dig_bool(self._raw, "emotion.enabled", True)

    @property
    def emotion_baseline(self) -> tuple[float, float, float]:
        return (
            dig_float(self._raw, "emotion.baseline_pleasure", 0.2),
            dig_float(self._raw, "emotion.baseline_arousal", 0.1),
            dig_float(self._raw, "emotion.baseline_dominance", 0.0),
        )

    @property
    def emotion_half_life_minutes(self) -> int:
        return max(1, dig_int(self._raw, "emotion.decay_half_life_minutes", 180))

    @property
    def emotion_msg_influence(self) -> float:
        return min(1.0, max(0.0, dig_float(self._raw, "emotion.msg_influence", 0.35)))

    @property
    def emotion_llm_appraisal(self) -> bool:
        return dig_bool(self._raw, "emotion.llm_appraisal", False)

    # ---- 生活 ----
    @property
    def life_enabled(self) -> bool:
        return dig_bool(self._raw, "life.enabled", True)

    @property
    def timezone(self) -> str:
        return dig_str(self._raw, "life.timezone", "Asia/Shanghai")

    @property
    def wake_hour(self) -> int:
        return min(23, max(0, dig_int(self._raw, "life.wake_hour", 8)))

    @property
    def sleep_hour(self) -> int:
        return min(23, max(0, dig_int(self._raw, "life.sleep_hour", 23)))

    @property
    def schedule(self) -> list[dict]:
        data = dig_json(self._raw, "life.schedule", [])
        return data if isinstance(data, list) else []

    @property
    def proactive_enabled(self) -> bool:
        return dig_bool(self._raw, "life.proactive_enabled", False)

    @property
    def proactive_min_minutes(self) -> int:
        return max(5, dig_int(self._raw, "life.proactive_min_minutes", 120))

    @property
    def proactive_max_minutes(self) -> int:
        return max(self.proactive_min_minutes, dig_int(self._raw, "life.proactive_max_minutes", 360))

    @property
    def proactive_max_per_day(self) -> int:
        return max(0, dig_int(self._raw, "life.proactive_max_per_day", 3))

    # ---- 语音 ----
    @property
    def voice_enabled(self) -> bool:
        return dig_bool(self._raw, "voice.enabled", False)

    @property
    def voice_mode(self) -> str:
        mode = dig_str(self._raw, "voice.mode", "append").strip().lower()
        return mode if mode in {"append", "replace"} else "append"

    @property
    def voice_probability(self) -> float:
        return min(1.0, max(0.0, dig_float(self._raw, "voice.probability", 0.25)))

    @property
    def voice_max_chars(self) -> int:
        return max(10, dig_int(self._raw, "voice.max_chars", 120))

    # ---- 翻唱 ----
    @property
    def cover_enabled(self) -> bool:
        return dig_bool(self._raw, "cover.enabled", False)

    @property
    def cover_endpoint(self) -> str:
        return dig_str(self._raw, "cover.endpoint", "")

    @property
    def cover_api_key(self) -> str:
        return dig_str(self._raw, "cover.api_key", "")

    @property
    def cover_timeout(self) -> int:
        return max(5, dig_int(self._raw, "cover.timeout", 120))

    # ---- 表情包 ----
    @property
    def sticker_enabled(self) -> bool:
        return dig_bool(self._raw, "sticker.enabled", True)

    @property
    def sticker_probability(self) -> float:
        return min(1.0, max(0.0, dig_float(self._raw, "sticker.probability", 0.15)))

    @property
    def sticker_keyword_probability(self) -> float:
        return min(1.0, max(0.0, dig_float(self._raw, "sticker.keyword_probability", 0.6)))
