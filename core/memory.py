"""长期记忆：写入、检索、事实抽取、对话摘要。

检索没有引入向量库。理由：插件的记忆量级通常是几百条，
中文按字二元组（bigram）做重合度打分，再加时间衰减和权重，
效果已经够用，而且零额外依赖、零额外 API 成本。
"""

from __future__ import annotations

import json
import math
import re
import time
from collections.abc import Awaitable, Callable

from .settings import Settings
from .store import Store

LLMCall = Callable[[str, str], Awaitable[str]]


def _normalize(text: str) -> str:
    return re.sub(r"\s+", "", text or "").lower()


def _bigrams(text: str) -> set[str]:
    """中文没有空格分词，用相邻两字做特征，英文/数字按整词保留。"""
    text = _normalize(text)
    if not text:
        return set()
    grams = {text[i : i + 2] for i in range(len(text) - 1)}
    for word in re.findall(r"[a-zA-Z0-9]{2,}", text):
        grams.add(word)
    return grams


def relevance(query: str, fact: str) -> float:
    """查询与事实的重合度，0 ~ 1。"""
    q, f = _bigrams(query), _bigrams(fact)
    if not q or not f:
        return 0.0
    inter = len(q & f)
    if not inter:
        return 0.0
    # 用查询长度归一化：用户说"我今天面试挂了"时，短事实更容易被选中
    return inter / math.sqrt(len(q) * len(f))


class MemoryManager:
    def __init__(self, store: Store, settings: Settings) -> None:
        self.store = store
        self.settings = settings

    # ------------------------------------------------------------------ 写入
    async def record_user(self, umo: str, text: str) -> None:
        if self.settings.memory_enabled:
            await self.store.add_message(umo, "user", text)

    async def record_assistant(self, umo: str, text: str) -> None:
        if self.settings.memory_enabled:
            await self.store.add_message(umo, "assistant", text)

    # ------------------------------------------------------------------ 检索
    async def recall(self, umo: str, query: str) -> tuple[str, str]:
        """返回 (长期事实文本, 摘要文本)，直接拼进 system prompt。"""
        if not self.settings.memory_enabled:
            return "", ""

        facts = await self.store.all_facts(umo, limit=200)
        chosen: list[dict] = []
        if facts:
            now = time.time()
            scored: list[tuple[float, dict]] = []
            for fact in facts:
                rel = relevance(query, str(fact["content"]))
                # 时间衰减：30 天前的事实权重打七折
                age_days = max(0.0, (now - float(fact["created_ts"])) / 86400)
                recency = math.pow(0.99, age_days)
                score = (rel * 2.0 + 0.35) * float(fact["weight"]) * recency
                scored.append((score, fact))
            scored.sort(key=lambda item: item[0], reverse=True)
            chosen = [fact for _, fact in scored[: self.settings.memory_fact_inject]]
            await self.store.touch_facts([int(f["id"]) for f in chosen])

        fact_lines = [f"- {f['content']}" for f in chosen]
        summary = await self.store.latest_summary(umo) if self.settings.memory_enabled else ""
        return "\n".join(fact_lines), summary

    async def recent_dialogue(self, umo: str) -> str:
        """近期原始对话，作为"刚刚聊过什么"的兜底。"""
        if not self.settings.memory_enabled:
            return ""
        limit = self.settings.memory_max_recent
        messages = await self.store.recent_messages(umo, limit)
        if not messages:
            return ""
        lines: list[str] = []
        for msg in messages:
            role = "用户" if msg["role"] == "user" else "你"
            content = str(msg["content"]).replace("\n", " ").strip()
            if len(content) > 160:
                content = content[:160] + "…"
            lines.append(f"{role}：{content}")
        return "\n".join(lines)

    # ------------------------------------------------------------------ 抽取
    async def maybe_extract(self, umo: str, llm: LLMCall) -> list[str]:
        """每 N 轮把对话压缩成几条长期事实。"""
        every = self.settings.memory_extract_every
        if not self.settings.memory_enabled or every <= 0:
            return []

        turns = await self.store.bump_turn(umo)
        if turns % every != 0:
            return []

        messages = await self.store.recent_messages(umo, max(10, every * 2))
        if not messages:
            return []
        transcript = "\n".join(
            f"{'用户' if m['role'] == 'user' else '你'}：{str(m['content'])[:300]}"
            for m in messages
        )

        system = (
            "你是一个记忆整理器。从对话里抽取关于「用户」的、值得长期记住的事实。"
            "只保留稳定的信息：身份、喜好、习惯、人际关系、重要事件、约定、忌讳。"
            "不要记录寒暄、当下情绪、一次性的闲聊。"
        )
        prompt = (
            "请只输出 JSON，不要解释：\n"
            '{"facts": [{"content": "用户养了一只叫豆豆的橘猫", "weight": 1-5}]}\n'
            "weight 表示这条事实的重要性。最多 3 条，没有可记的就返回 {\"facts\": []}。\n\n"
            f"对话：\n{transcript}"
        )
        try:
            raw = await llm(prompt, system)
        except Exception:
            return []

        data = self._parse_json(raw)
        items = data.get("facts") if isinstance(data, dict) else None
        if not isinstance(items, list):
            return []

        saved: list[str] = []
        for item in items[:3]:
            if isinstance(item, str):
                content, weight = item, 1.0
            elif isinstance(item, dict):
                content = str(item.get("content", "")).strip()
                try:
                    weight = float(item.get("weight", 1.0))
                except (TypeError, ValueError):
                    weight = 1.0
            else:
                continue
            if len(content) < 2 or len(content) > 120:
                continue
            await self.store.add_fact(umo, content, weight=max(0.5, min(5.0, weight)))
            saved.append(content)
        return saved

    async def maybe_summarize(self, umo: str, llm: LLMCall) -> str:
        """每 30 轮生成一次对话摘要，避免上下文无限膨胀。"""
        if not self.settings.memory_enabled:
            return ""
        messages = await self.store.recent_messages(umo, 30)
        if len(messages) < 20:
            return ""
        transcript = "\n".join(
            f"{'用户' if m['role'] == 'user' else '你'}：{str(m['content'])[:200]}"
            for m in messages
        )
        prompt = (
            "把下面这段对话压缩成三句话以内的中文摘要，只保留剧情和情绪走向，"
            "不要评价，不要分点：\n\n" + transcript
        )
        try:
            summary = await llm(prompt, "你是一个对话摘要器。")
        except Exception:
            return ""
        summary = (summary or "").strip()
        if summary:
            await self.store.add_summary(umo, summary[:400])
        return summary

    @staticmethod
    def _parse_json(raw: str) -> dict:
        if not raw:
            return {}
        raw = raw.strip()
        raw = re.sub(r"^```(?:json)?|```$", "", raw, flags=re.M).strip()
        match = re.search(r"\{.*\}", raw, re.S)
        if not match:
            return {}
        try:
            data = json.loads(match.group(0))
        except json.JSONDecodeError:
            return {}
        return data if isinstance(data, dict) else {}
