"""SQLite 持久层。

所有状态都落在 ``data/plugin_data/astrbot_plugin_lifeform/lifeform.db``，
不写插件目录，避免插件更新时被覆盖。
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import aiosqlite

SCHEMA = """
CREATE TABLE IF NOT EXISTS messages (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    umo     TEXT NOT NULL,
    role    TEXT NOT NULL,
    content TEXT NOT NULL,
    ts      REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_umo_ts ON messages(umo, ts);

CREATE TABLE IF NOT EXISTS facts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    umo         TEXT NOT NULL,
    content     TEXT NOT NULL,
    weight      REAL NOT NULL DEFAULT 1.0,
    created_ts  REAL NOT NULL,
    last_hit_ts REAL NOT NULL DEFAULT 0,
    hits        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_facts_umo ON facts(umo);

CREATE TABLE IF NOT EXISTS summaries (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    umo     TEXT NOT NULL,
    content TEXT NOT NULL,
    ts      REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_summaries_umo_ts ON summaries(umo, ts);

CREATE TABLE IF NOT EXISTS counters (
    umo         TEXT PRIMARY KEY,
    turns       INTEGER NOT NULL DEFAULT 0,
    last_active REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


class Store:
    """轻量异步存储。单连接 + 串行写入，够用且不会打满连接池。"""

    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self._db: aiosqlite.Connection | None = None

    async def init(self) -> None:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._db = await aiosqlite.connect(self.db_path)
        self._db.row_factory = aiosqlite.Row
        await self._db.executescript(SCHEMA)
        await self._db.commit()

    async def close(self) -> None:
        if self._db is not None:
            await self._db.close()
            self._db = None

    @property
    def db(self) -> aiosqlite.Connection:
        if self._db is None:
            raise RuntimeError("Store 尚未初始化")
        return self._db

    # ------------------------------------------------------------------ 消息
    async def add_message(self, umo: str, role: str, content: str) -> None:
        if not content.strip():
            return
        await self.db.execute(
            "INSERT INTO messages (umo, role, content, ts) VALUES (?, ?, ?, ?)",
            (umo, role, content, time.time()),
        )
        await self.db.commit()

    async def recent_messages(self, umo: str, limit: int) -> list[dict[str, Any]]:
        if limit <= 0:
            return []
        cur = await self.db.execute(
            "SELECT role, content, ts FROM messages WHERE umo = ? ORDER BY id DESC LIMIT ?",
            (umo, limit),
        )
        rows = await cur.fetchall()
        await cur.close()
        return [dict(row) for row in reversed(rows)]

    async def prune_messages(self, retention_days: int) -> int:
        cutoff = time.time() - retention_days * 86400
        cur = await self.db.execute("DELETE FROM messages WHERE ts < ?", (cutoff,))
        await self.db.commit()
        deleted = cur.rowcount or 0
        await cur.close()
        return deleted

    # ------------------------------------------------------------------ 事实
    async def add_fact(self, umo: str, content: str, weight: float = 1.0) -> int:
        content = content.strip()
        if not content:
            return 0
        # 完全重复的事实只加权重，不新增行
        cur = await self.db.execute(
            "SELECT id, weight FROM facts WHERE umo = ? AND content = ?",
            (umo, content),
        )
        row = await cur.fetchone()
        await cur.close()
        now = time.time()
        if row:
            await self.db.execute(
                "UPDATE facts SET weight = ?, last_hit_ts = ? WHERE id = ?",
                (min(5.0, float(row["weight"]) + 0.5), now, int(row["id"])),
            )
            await self.db.commit()
            return int(row["id"])
        cur = await self.db.execute(
            "INSERT INTO facts (umo, content, weight, created_ts) VALUES (?, ?, ?, ?)",
            (umo, content, weight, now),
        )
        await self.db.commit()
        fact_id = cur.lastrowid or 0
        await cur.close()
        return int(fact_id)

    async def all_facts(self, umo: str, limit: int = 200) -> list[dict[str, Any]]:
        cur = await self.db.execute(
            "SELECT id, content, weight, created_ts, last_hit_ts, hits "
            "FROM facts WHERE umo = ? ORDER BY weight DESC, last_hit_ts DESC LIMIT ?",
            (umo, limit),
        )
        rows = await cur.fetchall()
        await cur.close()
        return [dict(row) for row in rows]

    async def touch_facts(self, fact_ids: list[int]) -> None:
        if not fact_ids:
            return
        now = time.time()
        await self.db.executemany(
            "UPDATE facts SET hits = hits + 1, last_hit_ts = ? WHERE id = ?",
            [(now, fid) for fid in fact_ids],
        )
        await self.db.commit()

    async def delete_fact(self, umo: str, keyword: str) -> int:
        cur = await self.db.execute(
            "DELETE FROM facts WHERE umo = ? AND content LIKE ?",
            (umo, f"%{keyword}%"),
        )
        await self.db.commit()
        deleted = cur.rowcount or 0
        await cur.close()
        return deleted

    async def clear_facts(self, umo: str) -> None:
        await self.db.execute("DELETE FROM facts WHERE umo = ?", (umo,))
        await self.db.commit()

    # ------------------------------------------------------------------ 摘要
    async def add_summary(self, umo: str, content: str) -> None:
        if not content.strip():
            return
        await self.db.execute(
            "INSERT INTO summaries (umo, content, ts) VALUES (?, ?, ?)",
            (umo, content.strip(), time.time()),
        )
        await self.db.commit()

    async def latest_summary(self, umo: str) -> str:
        cur = await self.db.execute(
            "SELECT content FROM summaries WHERE umo = ? ORDER BY id DESC LIMIT 1",
            (umo,),
        )
        row = await cur.fetchone()
        await cur.close()
        return str(row["content"]) if row else ""

    # ------------------------------------------------------------------ 计数
    async def bump_turn(self, umo: str) -> int:
        now = time.time()
        await self.db.execute(
            "INSERT INTO counters (umo, turns, last_active) VALUES (?, 1, ?) "
            "ON CONFLICT(umo) DO UPDATE SET turns = turns + 1, last_active = excluded.last_active",
            (umo, now),
        )
        await self.db.commit()
        cur = await self.db.execute("SELECT turns FROM counters WHERE umo = ?", (umo,))
        row = await cur.fetchone()
        await cur.close()
        return int(row["turns"]) if row else 0

    async def reset_turns(self, umo: str) -> None:
        await self.db.execute("UPDATE counters SET turns = 0 WHERE umo = ?", (umo,))
        await self.db.commit()

    async def active_sessions(self, within_hours: int = 72) -> list[str]:
        cutoff = time.time() - within_hours * 3600
        cur = await self.db.execute(
            "SELECT umo FROM counters WHERE last_active > ? ORDER BY last_active DESC",
            (cutoff,),
        )
        rows = await cur.fetchall()
        await cur.close()
        return [str(row["umo"]) for row in rows]

    async def session_list(self, within_hours: int = 168) -> list[dict[str, Any]]:
        """最近活跃的会话及基本信息，供 WebUI 选择。"""
        cutoff = time.time() - within_hours * 3600
        cur = await self.db.execute(
            "SELECT umo, turns, last_active FROM counters "
            "WHERE last_active > ? ORDER BY last_active DESC LIMIT 50",
            (cutoff,),
        )
        rows = await cur.fetchall()
        await cur.close()
        return [
            {
                "umo": str(row["umo"]),
                "turns": int(row["turns"]),
                "last_active": float(row["last_active"]),
            }
            for row in rows
        ]

    async def counts(self, umo: str) -> dict[str, int]:
        """各类数据的条数统计，用于房间页面概览。"""
        result: dict[str, int] = {}
        for key, table in (
            ("messages", "messages"),
            ("facts", "facts"),
            ("summaries", "summaries"),
        ):
            cur = await self.db.execute(
                f"SELECT COUNT(*) AS n FROM {table} WHERE umo = ?", (umo,)  # noqa: S608
            )
            row = await cur.fetchone()
            await cur.close()
            result[key] = int(row["n"]) if row else 0
        return result

    # ------------------------------------------------------------------ KV
    async def kv_get(self, key: str, default: Any = None) -> Any:
        cur = await self.db.execute("SELECT value FROM kv WHERE key = ?", (key,))
        row = await cur.fetchone()
        await cur.close()
        if not row:
            return default
        try:
            return json.loads(row["value"])
        except (json.JSONDecodeError, TypeError):
            return default

    async def kv_set(self, key: str, value: Any) -> None:
        payload = json.dumps(value, ensure_ascii=False)
        await self.db.execute(
            "INSERT INTO kv (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, payload),
        )
        await self.db.commit()
