"""语音输出：把文字交给 AstrBot 已配置的 TTS 提供商合成。"""

from __future__ import annotations

import re
from typing import Any

# 送进 TTS 前先洗干净：链接、Markdown 符号、方括号动作描述都会让语音很怪
_URL_RE = re.compile(r"https?://\S+")
_MD_RE = re.compile(r"[*_`#>~\[\]()]")
_ACTION_RE = re.compile(r"[（(][^）)]{1,20}[）)]")


def clean_text(text: str, max_chars: int) -> str:
    text = _URL_RE.sub("", text or "")
    text = _ACTION_RE.sub("", text)
    text = _MD_RE.sub("", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:max_chars]


async def synthesize(
    context: Any,
    umo: str,
    text: str,
    max_chars: int = 120,
) -> str | None:
    """返回音频文件路径；没有可用 TTS 或合成失败时返回 None。"""
    spoken = clean_text(text, max_chars)
    if len(spoken) < 2:
        return None
    try:
        provider = await context.get_using_tts_provider_async(umo)
    except Exception:
        provider = None
    if not provider:
        return None
    try:
        path = await provider.get_audio(spoken)
    except Exception:
        return None
    return str(path) if path else None
