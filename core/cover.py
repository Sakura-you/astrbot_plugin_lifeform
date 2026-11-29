"""翻唱：把「唱一首 XXX」转给外部翻唱服务。

插件本身不内置歌声合成模型（那是几百 MB 到几 GB 的事），
这里按约定好的 HTTP 契约去对接你自建或租用的服务，
契约写在 README 的「翻唱服务对接」一节。
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import aiohttp

AUDIO_KEYS = ("url", "audio_url", "file", "path", "audio")


class CoverError(RuntimeError):
    """翻唱失败，带上可以直接回给用户的说明。"""


async def request_cover(
    endpoint: str,
    api_key: str,
    song: str,
    extra: dict[str, Any] | None = None,
    timeout: int = 120,
    save_dir: Path | None = None,
) -> str:
    """调用翻唱服务，返回音频 URL 或落地后的本地路径。"""
    if not endpoint:
        raise CoverError("翻唱服务还没配置，先在插件配置里填上 endpoint。")

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    payload: dict[str, Any] = {"song": song, "format": "mp3"}
    if extra:
        payload.update(extra)

    try:
        client_timeout = aiohttp.ClientTimeout(total=timeout)
        async with aiohttp.ClientSession(timeout=client_timeout) as session:
            async with session.post(endpoint, json=payload, headers=headers) as resp:
                content_type = resp.headers.get("Content-Type", "")
                if resp.status >= 400:
                    detail = (await resp.text())[:200]
                    raise CoverError(f"翻唱服务返回 {resp.status}：{detail}")

                # 直接回音频流的情况
                if content_type.startswith("audio/"):
                    blob = await resp.read()
                    if not save_dir:
                        raise CoverError("收到音频流但没有可写入的目录。")
                    save_dir.mkdir(parents=True, exist_ok=True)
                    suffix = ".mp3" if "mpeg" in content_type or "mp3" in content_type else ".wav"
                    target = save_dir / f"cover_{abs(hash(song)) % 10**10}{suffix}"
                    target.write_bytes(blob)
                    return str(target)

                raw = await resp.text()
    except aiohttp.ClientError as exc:
        raise CoverError(f"连不上翻唱服务：{exc}") from exc
    except TimeoutError as exc:
        raise CoverError("翻唱服务超时了，可能队列太长。") from exc

    data: Any
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise CoverError("翻唱服务返回的不是 JSON。") from exc

    if isinstance(data, dict):
        # 兼容 {"data": {"url": ...}} 这类包一层的情况
        for container in (data, data.get("data"), data.get("result")):
            if not isinstance(container, dict):
                continue
            for key in AUDIO_KEYS:
                value = container.get(key)
                if isinstance(value, str) and value:
                    return value
        message = data.get("message") or data.get("error")
        if message:
            raise CoverError(str(message)[:200])

    raise CoverError("翻唱服务没有返回音频地址。")
