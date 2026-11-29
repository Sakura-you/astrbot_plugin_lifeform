"""纯逻辑测试：不依赖 AstrBot 本体，能直接在插件目录下跑。

    python tests/test_logic.py

覆盖情绪衰减与标签、记忆检索打分、作息表选段、表情包匹配、SQLite 读写。
框架层（钩子注入、消息发送）需要在真实 AstrBot 里验证，见 README「调试」。
"""

from __future__ import annotations

import asyncio
import sys
import tempfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core.emotion import EmotionState, stimulus_from_text  # noqa: E402
from core.life import LifeManager, LifeState, ProactivePlanner  # noqa: E402
from core.memory import relevance  # noqa: E402
from core.settings import Settings  # noqa: E402
from core.sticker import StickerLibrary  # noqa: E402

PASSED = 0
FAILED: list[str] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    global PASSED
    if condition:
        PASSED += 1
        print(f"  ok   {name}")
    else:
        FAILED.append(f"{name} {detail}".strip())
        print(f"  FAIL {name} {detail}")


def test_settings() -> None:
    print("settings")
    s = Settings({"persona": {"name": "阿离"}, "voice": {"probability": 2.0}})
    check("读取人格名", s.name == "阿离")
    check("缺字段走默认值", s.memory_max_recent == 8)
    check("概率被夹到 0~1", s.voice_probability == 1.0)
    # 类型错误不应该抛异常
    bad = Settings({"memory": {"max_recent": "不是数字"}})
    check("脏配置降级为默认值", bad.memory_max_recent == 8)


def test_emotion() -> None:
    print("emotion")
    baseline = (0.2, 0.1, 0.0)
    state = EmotionState(*baseline)
    check("基线标签为开心/有点高兴", state.label in {"开心", "有点高兴"}, state.label)

    stimulus = stimulus_from_text("我好喜欢你，好可爱")
    check("亲和词命中", stimulus is not None)
    state.apply(stimulus, weight=0.5, baseline=baseline)
    check("愉悦上升", state.pleasure > baseline[0], f"{state.pleasure:.2f}")

    angry = EmotionState(*baseline)
    angry.apply(stimulus_from_text("滚，你真没用") or (0, 0, 0), weight=1.0)
    check("辱骂让愉悦转负", angry.pleasure < 0, f"{angry.pleasure:.2f}")

    # 半衰期：经过 180 分钟应该回落一半
    decayed = EmotionState(1.0, 1.0, 1.0, updated_ts=0.0)
    decayed.decay((0.0, 0.0, 0.0), half_life_minutes=180, now=180 * 60)
    check("半衰期回落约一半", abs(decayed.pleasure - 0.5) < 0.02, f"{decayed.pleasure:.3f}")

    check("无关文本无刺激", stimulus_from_text("今天天气还行") is None)


def test_memory_relevance() -> None:
    print("memory")
    high = relevance("我今天面试挂了", "用户今天面试失败，情绪低落")
    low = relevance("我今天面试挂了", "用户养了一只橘猫")
    check("相关事实得分更高", high > low, f"{high:.3f} vs {low:.3f}")
    check("完全不相关为 0", low == 0.0, f"{low:.3f}")


def test_life() -> None:
    print("life")
    settings = Settings({"life": {"wake_hour": 8, "sleep_hour": 23}})
    life = LifeManager(settings)
    slot = life.current_slot(datetime(2026, 1, 1, 10, 0, tzinfo=life.tz))
    check("10 点有对应活动", bool(slot["activity"]))
    check("凌晨算睡着", life.is_asleep(datetime(2026, 1, 1, 3, 0, tzinfo=life.tz)))
    check("中午不算睡着", not life.is_asleep(datetime(2026, 1, 1, 12, 0, tzinfo=life.tz)))

    state = LifeState(energy=50, last_tick=0)
    state.tick(asleep=False, now=3600)
    check("清醒一小时掉 4 点体力", abs(state.energy - 46) < 0.01, f"{state.energy}")

    planner = ProactivePlanner(Settings({"life": {"proactive_enabled": True}}))
    check(
        "白天不处于静默时段",
        not planner.is_quiet(datetime(2026, 1, 1, 12, 0, tzinfo=life.tz)),
    )
    check(
        "凌晨处于静默时段",
        planner.is_quiet(datetime(2026, 1, 1, 3, 0, tzinfo=life.tz)),
    )


def test_sticker() -> None:
    print("sticker")
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        lib = StickerLibrary(root)
        lib.ensure_dirs()
        (root / "happy" / "猫猫点头.gif").write_bytes(b"GIF89a")
        (root / "sad" / "叹气.png").write_bytes(b"\x89PNG")
        check("图库计数", lib.count() == 2, str(lib.count()))
        check("按关键词命中", lib.pick_by_keyword("猫猫") is not None)
        check("按情绪命中", lib.pick_by_emotion("开心") is not None)
        check("关键词不存在返回 None", lib.pick_by_keyword("不存在的词") is None)


async def test_store() -> None:
    print("store")
    from core.store import Store

    with tempfile.TemporaryDirectory() as tmp:
        store = Store(Path(tmp) / "test.db")
        await store.init()

        await store.add_message("umo1", "user", "你好")
        await store.add_message("umo1", "assistant", "在的")
        recent = await store.recent_messages("umo1", 10)
        check("消息顺序", [m["role"] for m in recent] == ["user", "assistant"])

        await store.add_fact("umo1", "用户不吃香菜", 2.0)
        await store.add_fact("umo1", "用户不吃香菜", 2.0)  # 重复只加权重
        facts = await store.all_facts("umo1")
        check("重复事实不新增行", len(facts) == 1, str(len(facts)))
        check("重复事实加权重", facts[0]["weight"] > 2.0, str(facts[0]["weight"]))

        deleted = await store.delete_fact("umo1", "香菜")
        check("按关键词删除", deleted == 1, str(deleted))

        await store.kv_set("k", {"a": 1})
        check("KV 读写", (await store.kv_get("k"))["a"] == 1)

        check("轮次累加", await store.bump_turn("umo1") == 1)
        await store.close()


def main() -> int:
    test_settings()
    test_emotion()
    test_memory_relevance()
    test_life()
    test_sticker()
    asyncio.run(test_store())

    print(f"\n通过 {PASSED} 项", end="")
    if FAILED:
        print(f"，失败 {len(FAILED)} 项：")
        for item in FAILED:
            print(f"  - {item}")
        return 1
    print("，全部通过。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
