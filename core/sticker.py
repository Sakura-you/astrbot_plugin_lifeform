"""表情包：本地图库 + 情绪/关键词匹配。

图库目录（插件数据目录下，不会被插件更新覆盖）：

    data/plugin_data/astrbot_plugin_lifeform/stickers/
    ├── happy/   开心
    ├── sad/     难过
    ├── angry/   生气
    ├── shy/     害羞
    ├── calm/    平静
    └── 摸鱼/    自定义分类，文件名或目录名都能当关键词

文件名也会参与匹配，比如 ``happy/猫猫点头.gif``，用户说「猫猫」也能命中。
"""

from __future__ import annotations

import random
from pathlib import Path

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}

CATEGORIES = ("happy", "sad", "angry", "shy", "calm", "surprise")

# 情绪标签 → 图库分类
EMOTION_TO_CATEGORY = {
    "兴奋": "happy",
    "开心": "happy",
    "有点高兴": "happy",
    "平静": "calm",
    "有点低落": "sad",
    "低落": "sad",
    "委屈": "sad",
    "生气": "angry",
    "不安": "surprise",
}


class StickerLibrary:
    def __init__(self, root: Path) -> None:
        self.root = root
        self._cache: list[tuple[Path, set[str]]] | None = None
        self._mtime: float = 0.0

    def ensure_dirs(self) -> None:
        for name in CATEGORIES:
            (self.root / name).mkdir(parents=True, exist_ok=True)

    def _scan(self) -> list[tuple[Path, set[str]]]:
        if not self.root.exists():
            return []
        # 目录变动（新增表情包）时自动重建索引
        mtime = max((p.stat().st_mtime for p in self.root.rglob("*")), default=0.0)
        if self._cache is not None and mtime <= self._mtime:
            return self._cache

        items: list[tuple[Path, set[str]]] = []
        for path in self.root.rglob("*"):
            if not path.is_file() or path.suffix.lower() not in IMAGE_SUFFIXES:
                continue
            tags = {path.stem.lower()}
            for parent in path.parents:
                if parent == self.root:
                    break
                tags.add(parent.name.lower())
            items.append((path, tags))
        self._cache = items
        self._mtime = mtime
        return items

    def count(self) -> int:
        return len(self._scan())

    def categories(self) -> dict[str, int]:
        result: dict[str, int] = {}
        for path, _ in self._scan():
            try:
                rel = path.relative_to(self.root)
            except ValueError:
                continue
            key = rel.parts[0] if len(rel.parts) > 1 else "（根目录）"
            result[key] = result.get(key, 0) + 1
        return result

    def pick_by_keyword(self, keyword: str) -> Path | None:
        keyword = (keyword or "").strip().lower()
        if not keyword:
            return None
        exact = [p for p, tags in self._scan() if keyword in tags]
        if exact:
            return random.choice(exact)
        fuzzy = [p for p, tags in self._scan() if any(keyword in tag for tag in tags)]
        return random.choice(fuzzy) if fuzzy else None

    def pick_by_emotion(self, emotion_label: str) -> Path | None:
        category = EMOTION_TO_CATEGORY.get(emotion_label, "calm")
        pool = [p for p, tags in self._scan() if category in tags]
        if not pool:
            pool = [p for p, _ in self._scan()]
        return random.choice(pool) if pool else None

    def random_pick(self) -> Path | None:
        items = self._scan()
        return random.choice([p for p, _ in items]) if items else None
