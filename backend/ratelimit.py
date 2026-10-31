"""跨 worker 的共享限流计数（PostgreSQL）。

gunicorn 多 worker 时进程内内存桶会让实际阈值随 worker 数放大，
因此面向匿名请求的端点统一使用数据库计数。
"""

from __future__ import annotations

import math
import random
from datetime import datetime, timedelta, timezone

from .db import get_db

CLEANUP_PROBABILITY = 0.01


def consume(bucket: str, limit: int, window_seconds: int) -> int:
    """记录一次访问并返回 ``Retry-After`` 秒数。

    返回 ``0`` 表示未超限；否则返回 >=1 的建议重试秒数。
    该函数内部会提交事务，不要在业务事务中间调用。
    """
    if limit <= 0 or window_seconds <= 0:
        return 0

    db = get_db()
    row = db.execute(
        """
        INSERT INTO rate_limits (bucket, window_start, count)
        VALUES (%s, now(), 1)
        ON CONFLICT (bucket) DO UPDATE SET
            count = CASE
                WHEN rate_limits.window_start <= now() - make_interval(secs => %s)
                THEN 1 ELSE rate_limits.count + 1 END,
            window_start = CASE
                WHEN rate_limits.window_start <= now() - make_interval(secs => %s)
                THEN now() ELSE rate_limits.window_start END
        RETURNING count, window_start
        """,
        (bucket, window_seconds, window_seconds),
    ).fetchone()
    if random.random() < CLEANUP_PROBABILITY:
        db.execute("DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'")
    db.commit()

    if int(row["count"]) <= limit:
        return 0
    reset_at = row["window_start"] + timedelta(seconds=window_seconds)
    remaining = (reset_at - datetime.now(timezone.utc)).total_seconds()
    return max(1, math.ceil(remaining))
