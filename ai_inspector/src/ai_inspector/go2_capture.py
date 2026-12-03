"""Persistent local handoff between Inspector and the single simulated Go2."""
from contextlib import contextmanager, closing
from pathlib import Path
import json
import re
from urllib.parse import urlsplit
import sqlite3
import time


WINDOW_GUID = "1LaDE809PLAO0IXsYZR8rq"


def capture_available(settings, browser_owned):
    return settings.device_kind == "mujoco_go2" and (
        not browser_owned or urlsplit(settings.browser_origin).hostname in {"localhost", "127.0.0.1", "::1"}
    )


def window_command(text):
    return bool(re.fullmatch(
        r"(?:проверь(?: это)? окно|(?:inspect|check|capture) this window|"
        r"(?:do|run|perform|start) (?:an? |the )?inspection (?:for|of|on) this window)[.!]?",
        " ".join(text.casefold().split()),
    ))


class Go2Queue:
    def __init__(self, data_dir):
        self.root = Path(data_dir) / "go2-captures"
        self.root.mkdir(parents=True, exist_ok=True)
        with self.connection() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS missions (
                id TEXT PRIMARY KEY, building TEXT NOT NULL, chat TEXT NOT NULL,
                file_id TEXT NOT NULL, model_sha TEXT NOT NULL, guid TEXT NOT NULL,
                created REAL NOT NULL, status TEXT NOT NULL, heartbeat REAL, frames INTEGER DEFAULT 0)""")

            db.execute("CREATE TABLE IF NOT EXISTS window_reports (job TEXT PRIMARY KEY, report TEXT NOT NULL)")

    @contextmanager
    def connection(self):
        with closing(sqlite3.connect(self.root / "missions.sqlite3", timeout=10)) as db:
            db.row_factory = sqlite3.Row
            with db:
                yield db

    def enqueue(self, job, building, chat, selection):
        with self.connection() as db:
            db.execute("""INSERT OR IGNORE INTO missions
                (id,building,chat,file_id,model_sha,guid,created,status) VALUES(?,?,?,?,?,?,?,'queued')""",
                (job, building, chat, selection['file_id'], selection['source_sha256'], WINDOW_GUID, time.time()))

    def rows(self, building):
        with self.connection() as db:
            result = db.execute("SELECT id, created, status, heartbeat, frames, report FROM missions LEFT JOIN window_reports ON job=id WHERE building=? ORDER BY created DESC",
                                (building,)).fetchall()
        return [dict(row) | {'report': json.loads(row['report']) if row['report'] else None,
                             'status': 'failed' if self.stale(row) else row['status']} for row in result]

    @staticmethod
    def stale(row):
        return row['status'] in ('capturing','returning') and row['heartbeat'] < time.time() - 45

    def claim(self):
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute("UPDATE missions SET status='failed' WHERE status IN ('capturing','returning') AND heartbeat<?", (time.time()-45,))
            if db.execute("SELECT 1 FROM missions WHERE status IN ('capturing','returning')").fetchone():
                return None
            row = db.execute("SELECT id FROM missions WHERE status='queued' ORDER BY created LIMIT 1").fetchone()
            if row:
                self.update(db,row['id'],'capturing')
                return row['id']

    def update(self, db, job, status, frames=0):
        db.execute("UPDATE missions SET status=?, heartbeat=?, frames=? WHERE id=? AND status IN ('queued','capturing','returning')",
                   (status, time.time(), frames, job))
