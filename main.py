"""生命体 · LifeForm

给机器人一套「会过日子」的人格系统：长期记忆、会回落的情绪、作息与体力、
语音、翻唱和表情包。所有状态写在 ``data/plugin_data/astrbot_plugin_lifeform``，
插件目录只放代码。
"""

from __future__ import annotations

import asyncio
import random
import time
from pathlib import Path
from typing import Any

import astrbot.api.message_components as Comp
from astrbot.api import AstrBotConfig, logger
from astrbot.api.event import AstrMessageEvent, MessageChain, filter
from astrbot.api.provider import LLMResponse, ProviderRequest
from astrbot.api.star import Context, Star, StarTools
from astrbot.api.web import error_response, json_response, request

from .core import cover as cover_mod
from .core import emotion as emotion_mod
from .core import life as life_mod
from .core import memory as memory_mod
from .core import sticker as sticker_mod
from .core import voice as voice_mod
from .core.settings import Settings
from .core.store import Store

PLUGIN_NAME = "astrbot_plugin_lifeform"

HELP_TEXT = """生命体 · LifeForm

/人格            看看她现在是谁
/心情            她此刻的情绪值
/记忆            她记住的关于你的事
/记住 <内容>     手动让她记住一条
/忘记 <关键词>   删掉相关的记忆
/在干嘛          她现在在做什么
/表情 [关键词]   随机（或按关键词）来张表情包
/翻唱 <歌名>     让她唱一段（需配置翻唱服务）
/生命体          查看这份帮助"""


class LifeForm(Star):
    def __init__(self, context: Context, config: AstrBotConfig | None = None) -> None:
        super().__init__(context, config)
        self.config = config or {}
        self.settings = Settings(self.config)

        self.data_dir: Path = StarTools.get_data_dir(PLUGIN_NAME)
        self.store = Store(self.data_dir / "lifeform.db")
        self.memory = memory_mod.MemoryManager(self.store, self.settings)
        self.life = life_mod.LifeManager(self.settings)
        self.planner = life_mod.ProactivePlanner(self.settings)
        self.stickers = sticker_mod.StickerLibrary(self.data_dir / "stickers")

        self._ready = False
        self._background: asyncio.Task | None = None
        self._state_lock = asyncio.Lock()

        # WebUI 插件页面（views/room）的后端接口
        self.context.register_web_api(
            f"/{PLUGIN_NAME}/sessions", self.web_sessions, ["GET"], "生活体：会话列表"
        )
        self.context.register_web_api(
            f"/{PLUGIN_NAME}/room", self.web_room, ["GET"], "生活体：房间状态"
        )

    # ------------------------------------------------------------------ 生命周期
    async def initialize(self) -> None:
        try:
            await self.store.init()
            self.stickers.ensure_dirs()
            self._ready = True
            await self.store.prune_messages(self.settings.memory_retention_days)
        except Exception as exc:  # 初始化失败不能让整个 bot 起不来
            self._ready = False
            logger.error(f"[lifeform] 初始化失败：{exc}")

        if self.settings.proactive_enabled:
            self._background = asyncio.create_task(self._proactive_loop())

    async def terminate(self) -> None:
        if self._background:
            self._background.cancel()
            self._background = None
        try:
            await self.store.close()
        except Exception:
            pass

    # ------------------------------------------------------------------ 状态读写
    async def _emotion(self, umo: str) -> emotion_mod.EmotionState:
        raw = await self.store.kv_get(f"emotion:{umo}", None)
        state = emotion_mod.EmotionState.from_dict(raw, self.settings.emotion_baseline)
        state.decay(
            self.settings.emotion_baseline,
            self.settings.emotion_half_life_minutes,
        )
        return state

    async def _save_emotion(self, umo: str, state: emotion_mod.EmotionState) -> None:
        await self.store.kv_set(f"emotion:{umo}", state.to_dict())

    async def _life_state(self, umo: str) -> life_mod.LifeState:
        raw = await self.store.kv_get(f"life:{umo}", None)
        state = life_mod.LifeState.from_dict(raw)
        state.tick(self.life.is_asleep())
        return state

    async def _save_life(self, umo: str, state: life_mod.LifeState) -> None:
        await self.store.kv_set(f"life:{umo}", state.to_dict())

    # ------------------------------------------------------------------ LLM
    async def _llm(self, prompt: str, system: str = "", umo: str = "") -> str:
        provider_id = await self.context.get_current_chat_provider_id(umo)
        resp = await self.context.llm_generate(
            chat_provider_id=provider_id,
            prompt=prompt,
            system_prompt=system or None,
        )
        return (resp.completion_text or "").strip()

    # ------------------------------------------------------------------ 提示词
    def _persona_block(self) -> str:
        s = self.settings
        parts = [
            f"你现在扮演「{s.name}」。",
            f"【身份】{s.identity}" if s.identity else "",
            f"【性格】{s.personality}" if s.personality else "",
            f"【说话方式】{s.speech_style}" if s.speech_style else "",
            f"【口头禅】{s.catchphrase}（偶尔用，不要每句都带）" if s.catchphrase else "",
            f"【边界】{s.taboo}" if s.taboo else "",
            s.extra_prompt,
        ]
        return "\n".join(p for p in parts if p)

    async def _build_system_block(self, umo: str, user_text: str) -> str:
        chunks: list[str] = [self._persona_block()]

        if self.settings.emotion_enabled:
            emotion = await self._emotion(umo)
            chunks.append("【此刻的状态】" + emotion.describe())

        if self.settings.life_enabled:
            life_state = await self._life_state(umo)
            chunks.append("【生活】" + self.life.describe(life_state))

        facts, summary = await self.memory.recall(umo, user_text)
        if facts:
            chunks.append("【你记得的事】\n" + facts)
        if summary:
            chunks.append("【之前的进展】" + summary)
        recent = await self.memory.recent_dialogue(umo)
        if recent:
            chunks.append("【刚才的对话】\n" + recent)

        chunks.append(
            "【要求】用第一人称、口语化地回复，像真人在聊天。"
            "不要复述以上设定，不要提到「系统提示」「记忆库」。"
        )
        return "\n\n".join(chunks)

    # ------------------------------------------------------------------ 钩子
    @filter.on_llm_request()
    async def inject_persona(
        self,
        event: AstrMessageEvent,
        req: ProviderRequest,
    ) -> None:
        if not self._ready:
            return
        try:
            block = await self._build_system_block(event.unified_msg_origin, req.prompt or "")
            req.system_prompt = f"{req.system_prompt}\n\n{block}".strip()
        except Exception as exc:
            logger.warning(f"[lifeform] 注入人格失败：{exc}")

    @filter.event_message_type(filter.EventMessageType.ALL, priority=100)
    async def on_message(self, event: AstrMessageEvent) -> None:
        """记录消息 + 更新情绪。不拦截事件，回复仍走 AstrBot 主流程。"""
        if not self._ready:
            return
        umo = event.unified_msg_origin
        text = (event.message_str or "").strip()
        if not text:
            return

        # 群里未被叫到时默认不记录，避免把整个群的聊天都吞进记忆
        targeted = event.is_wake_up() or event.is_private_chat()
        if not targeted and not self.settings.memory_record_group_all:
            return

        try:
            if self.settings.memory_enabled:
                await self.memory.record_user(umo, text)

            if self.settings.emotion_enabled:
                async with self._state_lock:
                    emotion = await self._emotion(umo)
                    stimulus = emotion_mod.stimulus_from_text(text)
                    if stimulus is None and self.settings.emotion_llm_appraisal:
                        raw = await self._llm(
                            emotion_mod.appraisal_prompt(text),
                            "你是情绪评估器，只输出 JSON。",
                            umo,
                        )
                        stimulus = emotion_mod.parse_appraisal(raw)
                    if stimulus is not None:
                        emotion.apply(
                            stimulus,
                            weight=self.settings.emotion_msg_influence,
                            baseline=self.settings.emotion_baseline,
                        )
                    await self._save_emotion(umo, emotion)
        except Exception as exc:
            logger.warning(f"[lifeform] 记录消息失败：{exc}")

    @filter.on_llm_response()
    async def on_response(self, event: AstrMessageEvent, response: LLMResponse) -> None:
        if not self._ready:
            return
        text = (response.completion_text or "").strip()
        if not text:
            return
        umo = event.unified_msg_origin
        try:
            await self.memory.record_assistant(umo, text)
        except Exception as exc:
            logger.warning(f"[lifeform] 记录回复失败：{exc}")
            return

        # 事实抽取/摘要要调 LLM，放后台跑，别拖慢用户看到的回复
        if self.settings.memory_enabled and self.settings.memory_extract_every > 0:
            asyncio.create_task(self._maintain_memory(umo))

    async def _maintain_memory(self, umo: str) -> None:
        try:
            await self.memory.maybe_extract(umo, self._llm_for_memory)
            await self.memory.maybe_summarize(umo, self._llm_for_memory)
        except Exception as exc:
            logger.debug(f"[lifeform] 记忆维护跳过：{exc}")

    async def _llm_for_memory(self, prompt: str, system: str) -> str:
        # 记忆整理不依赖具体会话的模型偏好，直接用默认 provider
        return await self._llm(prompt, system, "")

    @filter.on_decorating_result()
    async def decorate(self, event: AstrMessageEvent) -> None:
        """发送前装饰：转语音、贴表情包。"""
        if not self._ready:
            return
        if event.get_extra("lifeform_skip_decorate"):
            return
        result = event.get_result()
        if not result or not result.chain:
            return

        text = "".join(
            getattr(component, "text", "")
            for component in result.chain
            if isinstance(component, Comp.Plain)
        ).strip()
        if not text:
            return

        umo = event.unified_msg_origin

        # 表情包
        if self.settings.sticker_enabled and self.stickers.count() > 0:
            keyword = self._match_sticker_keyword(text)
            chance = (
                self.settings.sticker_keyword_probability
                if keyword
                else self.settings.sticker_probability
            )
            if random.random() < chance:
                try:
                    emotion = await self._emotion(umo)
                    path = (
                        self.stickers.pick_by_keyword(keyword)
                        if keyword
                        else self.stickers.pick_by_emotion(emotion.label)
                    )
                    if path:
                        result.chain.append(Comp.Image.fromFileSystem(str(path)))
                except Exception as exc:
                    logger.debug(f"[lifeform] 表情包跳过：{exc}")

        # 语音
        if self.settings.voice_enabled and len(text) >= 4:
            if random.random() < self.settings.voice_probability:
                try:
                    audio = await voice_mod.synthesize(
                        self.context,
                        umo,
                        text,
                        self.settings.voice_max_chars,
                    )
                    if audio:
                        if self.settings.voice_mode == "replace":
                            result.chain = [Comp.Record(file=audio)]
                        else:
                            result.chain.append(Comp.Record(file=audio))
                except Exception as exc:
                    logger.debug(f"[lifeform] 语音跳过：{exc}")

    def _match_sticker_keyword(self, text: str) -> str | None:
        lowered = text.lower()
        for path, tags in self.stickers._scan():  # noqa: SLF001 - 同包内部工具
            for tag in tags:
                if len(tag) >= 2 and tag in lowered:
                    return tag
        return None

    # ------------------------------------------------------------------ 指令
    @filter.command("生命体")
    async def help(self, event: AstrMessageEvent):
        yield event.plain_result(HELP_TEXT)

    @filter.command("人格", alias={"persona"})
    async def persona_card(self, event: AstrMessageEvent):
        s = self.settings
        lines = [
            f"名字：{s.name}",
            f"身份：{s.identity or '（未设置）'}",
            f"性格：{s.personality or '（未设置）'}",
            f"说话方式：{s.speech_style or '（未设置）'}",
        ]
        if s.catchphrase:
            lines.append(f"口头禅：{s.catchphrase}")
        yield event.plain_result("\n".join(lines))

    @filter.command("心情", alias={"mood"})
    async def mood(self, event: AstrMessageEvent):
        if not self.settings.emotion_enabled:
            yield event.plain_result("情绪系统没开。")
            return
        emotion = await self._emotion(event.unified_msg_origin)
        yield event.plain_result(
            f"现在是「{emotion.label}」。\n{emotion.describe()}"
        )

    @filter.command("记忆", alias={"memory"})
    async def memory_list(self, event: AstrMessageEvent):
        if not self.settings.memory_enabled:
            yield event.plain_result("记忆系统没开。")
            return
        facts = await self.store.all_facts(event.unified_msg_origin, limit=20)
        if not facts:
            yield event.plain_result("还没记住关于你的事。可以 /记住 一条告诉我。")
            return
        lines = ["我记住的这些："]
        for index, fact in enumerate(facts, start=1):
            lines.append(f"{index}. {fact['content']}")
        yield event.plain_result("\n".join(lines))

    @filter.command("记住", alias={"remember"})
    async def remember(self, event: AstrMessageEvent):
        content = self._command_arg(event)
        if not content:
            yield event.plain_result("要记住什么呢？用法：/记住 我不吃香菜")
            return
        await self.store.add_fact(event.unified_msg_origin, content, weight=2.0)
        yield event.plain_result(f"记住了：{content}")

    @filter.command("忘记", alias={"forget"})
    async def forget(self, event: AstrMessageEvent):
        keyword = self._command_arg(event)
        if not keyword:
            yield event.plain_result("要忘掉哪条？用法：/忘记 香菜")
            return
        deleted = await self.store.delete_fact(event.unified_msg_origin, keyword)
        if deleted:
            yield event.plain_result(f"忘掉了 {deleted} 条和「{keyword}」有关的记忆。")
        else:
            yield event.plain_result(f"没有找到和「{keyword}」有关的记忆。")

    @filter.command("在干嘛", alias={"life"})
    async def what_doing(self, event: AstrMessageEvent):
        if not self.settings.life_enabled:
            yield event.plain_result("生活系统没开。")
            return
        umo = event.unified_msg_origin
        state = await self._life_state(umo)
        await self._save_life(umo, state)
        moment = self.life.now()
        yield event.plain_result(
            f"{moment.strftime('%H:%M')}，{self.life.activity_text(moment)}。"
            f"（{state.energy_hint}）"
        )

    @filter.command("表情", alias={"sticker"})
    async def sticker(self, event: AstrMessageEvent):
        if not self.settings.sticker_enabled:
            yield event.plain_result("表情包没开。")
            return
        keyword = self._command_arg(event)
        path = (
            self.stickers.pick_by_keyword(keyword)
            if keyword
            else self.stickers.random_pick()
        )
        if not path:
            hint = "图库里还没有表情包。"
            if keyword:
                hint = f"没找到和「{keyword}」有关的表情包。"
            yield event.plain_result(
                hint + "把图片放进 data/plugin_data/astrbot_plugin_lifeform/stickers/ 就行。"
            )
            return
        event.set_extra("lifeform_skip_decorate", True)
        yield event.chain_result([Comp.Image.fromFileSystem(str(path))])

    @filter.command("翻唱", alias={"cover", "点歌"})
    async def cover(self, event: AstrMessageEvent):
        if not self.settings.cover_enabled:
            yield event.plain_result(
                "翻唱功能还没开。在插件配置里填好 cover.endpoint 再来点歌吧。"
            )
            return
        song = self._command_arg(event)
        if not song:
            yield event.plain_result("想听什么？用法：/翻唱 起风了")
            return
        event.set_extra("lifeform_skip_decorate", True)
        yield event.plain_result(f"我去唱《{song}》，等我一下…")
        try:
            audio = await cover_mod.request_cover(
                endpoint=self.settings.cover_endpoint,
                api_key=self.settings.cover_api_key,
                song=song,
                timeout=self.settings.cover_timeout,
                save_dir=self.data_dir / "covers",
            )
        except cover_mod.CoverError as exc:
            yield event.plain_result(str(exc))
            return
        except Exception as exc:
            logger.warning(f"[lifeform] 翻唱异常：{exc}")
            yield event.plain_result("这次没唱成，服务那边好像出问题了。")
            return

        if audio.startswith("http"):
            local = await self._download_cover(audio, song)
            if not local:
                yield event.plain_result("音频下载失败了，可能链接过期了。")
                return
            audio = local
        yield event.chain_result([Comp.Record(file=audio)])

    async def _download_cover(self, url: str, song: str) -> str | None:
        """远程音频先落到本地，避免部分平台不支持直接拉外链。"""
        import aiohttp

        try:
            target_dir = self.data_dir / "covers"
            target_dir.mkdir(parents=True, exist_ok=True)
            target = target_dir / f"cover_{abs(hash((url, song))) % 10**10}.mp3"
            timeout = aiohttp.ClientTimeout(total=120)
            async with aiohttp.ClientSession(timeout=timeout) as session:
                async with session.get(url) as resp:
                    if resp.status >= 400:
                        return None
                    target.write_bytes(await resp.read())
            return str(target)
        except Exception as exc:
            logger.warning(f"[lifeform] 下载翻唱音频失败：{exc}")
            return None

    @staticmethod
    def _command_arg(event: AstrMessageEvent) -> str:
        """取指令后面的参数。不同平台可能带 / 或唤醒前缀，按首个空白切分更稳。"""
        text = (event.message_str or "").strip()
        parts = text.split(maxsplit=1)
        return parts[1].strip() if len(parts) > 1 else ""

    # ------------------------------------------------------------------ WebUI
    async def web_sessions(self):
        if not self._ready:
            return error_response("插件尚未就绪", status_code=503)
        try:
            sessions = await self.store.session_list()
            return json_response({"sessions": sessions})
        except Exception as exc:
            logger.warning(f"[lifeform] sessions 接口异常：{exc}")
            return error_response("读取会话列表失败", status_code=500)

    async def web_room(self):
        if not self._ready:
            return error_response("插件尚未就绪", status_code=503)
        umo = request.query.get("umo") or ""
        try:
            return json_response(await self._room_payload(umo))
        except Exception as exc:
            logger.warning(f"[lifeform] room 接口异常：{exc}")
            return error_response("读取房间状态失败", status_code=500)

    async def _room_payload(self, umo: str) -> dict:
        """聚合生活/情绪/记忆状态，给「她的房间」页面渲染。"""
        if not umo:
            sessions = await self.store.session_list()
            umo = sessions[0]["umo"] if sessions else ""

        moment = self.life.now()
        slot = self.life.current_slot(moment)
        life_state = await self._life_state(umo) if umo else life_mod.LifeState()
        emotion = await self._emotion(umo) if umo else emotion_mod.EmotionState(
            *self.settings.emotion_baseline
        )
        facts = await self.store.all_facts(umo, 10) if umo else []
        counts = await self.store.counts(umo) if umo else {
            "messages": 0, "facts": 0, "summaries": 0,
        }

        return {
            "umo": umo,
            "name": self.settings.name,
            "timezone": self.settings.timezone,
            "now": moment.strftime("%H:%M"),
            "weekday": "一二三四五六日"[moment.weekday()],
            "hour": moment.hour,
            "minute": moment.minute,
            "asleep": self.life.is_asleep(moment),
            "slot": {
                "kind": str(slot.get("kind", "free")),
                "activity": str(slot.get("activity", "")),
                "from": int(slot.get("from", 0)),
                "to": int(slot.get("to", 24)),
            },
            "schedule": self.life.schedule_slots,
            "emotion": {
                "pleasure": round(emotion.pleasure, 3),
                "arousal": round(emotion.arousal, 3),
                "dominance": round(emotion.dominance, 3),
                "label": emotion.label,
            },
            "energy": round(life_state.energy, 1),
            "facts": [
                {"content": str(f["content"]), "weight": round(float(f["weight"]), 1)}
                for f in facts
            ],
            "counts": counts,
            "stickers": self.stickers.categories(),
            "features": {
                "memory": self.settings.memory_enabled,
                "emotion": self.settings.emotion_enabled,
                "life": self.settings.life_enabled,
                "voice": self.settings.voice_enabled,
                "cover": self.settings.cover_enabled,
                "proactive": self.settings.proactive_enabled,
            },
        }

    # ------------------------------------------------------------------ 主动消息
    async def _proactive_loop(self) -> None:
        await asyncio.sleep(45)
        while True:
            try:
                await self._tick_proactive()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug(f"[lifeform] 主动消息跳过：{exc}")
            await asyncio.sleep(60)

    async def _tick_proactive(self) -> None:
        if not self._ready or not self.settings.proactive_enabled:
            return

        moment = self.life.now()
        state = await self.store.kv_get(self.planner.state_key(), {})
        state = self.planner.reset_day(state, self.planner.today_key(moment))

        if not self.planner.can_send(state, moment):
            await self.store.kv_set(self.planner.state_key(), state)
            return

        sessions = await self.store.active_sessions(72)
        if not sessions:
            await self.store.kv_set(self.planner.state_key(), state)
            return

        umo = random.choice(sessions)
        # 最近五分钟内刚聊过就别打扰
        messages = await self.store.recent_messages(umo, 1)
        if messages and time.time() - float(messages[-1]["ts"]) < 300:
            return

        text = await self._compose_proactive(umo)
        if not text:
            return

        chain = MessageChain().message(text)
        await self.context.send_message(umo, chain)
        self.planner.mark_sent(state)
        await self.store.kv_set(self.planner.state_key(), state)

    async def _compose_proactive(self, umo: str) -> str:
        life_state = await self._life_state(umo)
        system = (
            self._persona_block()
            + "\n\n【生活】"
            + self.life.describe(life_state)
            + "\n\n你现在主动给用户发一条消息。"
            "只输出要发的那句话，1~2 句，不要解释，不要加引号。"
            "可以分享你在做什么、想起一件小事、或者单纯打个招呼。"
        )
        prompt = f"现在是{self.life.greeting_window()}，你想说点什么？"
        try:
            return await self._llm(prompt, system, umo)
        except Exception:
            return ""
