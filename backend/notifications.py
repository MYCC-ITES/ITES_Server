"""Durable asynchronous SMTP notifications for new contact messages."""

from __future__ import annotations

import atexit
import logging
import re
import smtplib
import ssl
import threading
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from typing import Any

from . import db

logger = logging.getLogger(__name__)

_SAFE_REPLY_TO = re.compile(r"^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$")


def _single_line(value: object, fallback: str = "") -> str:
    text = " ".join(str(value or "").splitlines()).strip()
    return text or fallback


def _bounded_config_int(config, key: str, default: int, minimum: int, maximum: int) -> int:
    try:
        value = int(config.get(key, default) or default)
    except (TypeError, ValueError):
        value = default
    return max(minimum, min(maximum, value))


class ContactNotifier:
    def __init__(self, config):
        self.host = str(config.get("SMTP_HOST", "") or "").strip()
        self.security = str(config.get("SMTP_SECURITY", "starttls") or "starttls").lower()
        self.port = int(config.get("SMTP_PORT", 0) or 0)
        self.username = str(config.get("SMTP_USERNAME", "") or "").strip()
        self.password = str(config.get("SMTP_PASSWORD", "") or "")
        self.sender = str(config.get("SMTP_FROM", "") or self.username).strip()
        raw_recipients = config.get("CONTACT_NOTIFY_TO", []) or []
        if isinstance(raw_recipients, str):
            raw_recipients = raw_recipients.split(",")
        self.recipients = [str(item).strip() for item in raw_recipients if str(item).strip()]
        self.timeout = _bounded_config_int(config, "SMTP_TIMEOUT", 10, 1, 120)
        self.max_attempts = _bounded_config_int(config, "SMTP_MAX_ATTEMPTS", 6, 1, 20)
        self.retry_base_seconds = _bounded_config_int(
            config,
            "SMTP_RETRY_BASE_SECONDS",
            30,
            1,
            3600,
        )
        self.retry_max_seconds = _bounded_config_int(
            config,
            "SMTP_RETRY_MAX_SECONDS",
            3600,
            self.retry_base_seconds,
            86400,
        )
        self.poll_seconds = _bounded_config_int(config, "SMTP_POLL_SECONDS", 15, 1, 3600)
        self.batch_size = _bounded_config_int(config, "SMTP_BATCH_SIZE", 20, 1, 200)
        self.stale_seconds = max(self.timeout * 3, 300)
        self.dsn = str(config.get("DATABASE_URL", "") or "").strip()
        if self.security not in {"starttls", "ssl", "none"}:
            logger.warning("unsupported SMTP_SECURITY %r; notifications disabled", self.security)
            self.security = ""
        if not self.port:
            self.port = (
                465 if self.security == "ssl" else 587 if self.security == "starttls" else 25
            )
        self.enabled = bool(self.host and self.sender and self.recipients and self.security)
        self._wake_event = threading.Event()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._thread_lock = threading.Lock()

    def build_message(self, record: dict) -> EmailMessage:
        subject = _single_line(record.get("subject"), "网站新留言")
        message = EmailMessage()
        message["Subject"] = f"[ITES 留言] {subject[:100]}"
        message["From"] = self.sender
        message["To"] = ", ".join(self.recipients)
        message["Date"] = formatdate(localtime=True)
        message["Message-ID"] = make_msgid(domain="mycc-ites.top")
        reply_to = str(record.get("email", "") or "").strip()
        if _SAFE_REPLY_TO.fullmatch(reply_to):
            message["Reply-To"] = reply_to
        body = "\n".join(
            (
                "ITES 网站收到一条新留言。",
                "",
                f"留言编号：{record.get('id', '-')}",
                f"姓名：{record.get('name', '')}",
                f"邮箱：{record.get('email', '')}",
                f"主题：{record.get('subject', '')}",
                f"时间：{record.get('created_at', '')}",
                "",
                "留言正文：",
                str(record.get("message", "")),
                "",
                "请登录管理台查看、回复或归档。",
            )
        )
        message.set_content(body)
        return message

    def enqueue(self, conn, record: dict) -> dict[str, Any] | None:
        """Insert an outbox row in the caller's message transaction."""
        status = "pending" if self.enabled else "disabled"
        row = conn.execute(
            """
            INSERT INTO contact_notification_outbox (
                message_id, status, max_attempts, next_attempt_at
            )
            VALUES (%s, %s, %s, now())
            ON CONFLICT (message_id) DO NOTHING
            RETURNING id, status, attempts, max_attempts, next_attempt_at
            """,
            (record["id"], status, self.max_attempts),
        ).fetchone()
        return dict(row) if row else None

    def wake(self) -> None:
        if self.enabled:
            self._wake_event.set()

    def retry_delay(self, attempts: int) -> int:
        exponent = max(0, int(attempts) - 1)
        return min(self.retry_max_seconds, self.retry_base_seconds * (2**exponent))

    def start(self) -> None:
        if not self.enabled or not self.dsn:
            return
        with self._thread_lock:
            if self._thread and self._thread.is_alive():
                return
            self._stop_event.clear()
            self._wake_event.clear()
            self._thread = threading.Thread(
                target=self._run_loop,
                name="ites-contact-notifier",
                daemon=True,
            )
            self._thread.start()

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            processed = 0
            try:
                processed = self.process_due(self.batch_size)
            except Exception:
                logger.exception("contact notification outbox poll failed")
            if self._stop_event.is_set():
                break
            if processed >= self.batch_size:
                continue
            self._wake_event.wait(timeout=self.poll_seconds)
            self._wake_event.clear()

    def _claim_next(self, conn) -> dict[str, Any] | None:
        row = conn.execute(
            """
            UPDATE contact_notification_outbox AS outbox
            SET
                status = 'sending',
                attempts = outbox.attempts + 1,
                locked_at = now(),
                updated_at = now()
            WHERE outbox.id = (
                SELECT pending.id
                FROM contact_notification_outbox AS pending
                WHERE pending.status IN ('pending', 'retry')
                  AND pending.next_attempt_at <= now()
                ORDER BY pending.next_attempt_at, pending.id
                FOR UPDATE SKIP LOCKED
                LIMIT 1
            )
            RETURNING outbox.id, outbox.message_id, outbox.attempts, outbox.max_attempts
            """
        ).fetchone()
        return dict(row) if row else None

    def _recover_stale(self, conn) -> None:
        conn.execute(
            """
            UPDATE contact_notification_outbox
            SET
                status = CASE
                    WHEN attempts >= max_attempts THEN 'failed'
                    ELSE 'retry'
                END,
                next_attempt_at = now(),
                locked_at = NULL,
                last_error = CASE
                    WHEN last_error = '' THEN '发送进程中断，已重新排队'
                    ELSE last_error
                END,
                updated_at = now()
            WHERE status = 'sending'
              AND locked_at IS NOT NULL
              AND locked_at < now() - make_interval(secs => %s)
            """,
            (self.stale_seconds,),
        )

    def process_due(self, limit: int | None = None) -> int:
        if not self.enabled or not self.dsn:
            return 0
        max_rows = max(1, min(200, int(limit or self.batch_size)))
        conn = db._connect(self.dsn, autocommit=True)
        processed = 0
        try:
            self._recover_stale(conn)
            for _ in range(max_rows):
                claimed = self._claim_next(conn)
                if claimed is None:
                    break
                processed += 1
                message = conn.execute(
                    """
                    SELECT id, name, email, subject, message, created_at
                    FROM messages
                    WHERE id = %s
                    """,
                    (claimed["message_id"],),
                ).fetchone()
                if message is None:
                    updated = conn.execute(
                        """
                        UPDATE contact_notification_outbox
                        SET status = 'failed', locked_at = NULL,
                            last_error = '留言记录不存在', updated_at = now()
                        WHERE id = %s AND status = 'sending' AND attempts = %s
                        """,
                        (claimed["id"], claimed["attempts"]),
                    )
                    if updated.rowcount == 0:
                        logger.warning(
                            "notification claim was superseded for outbox id=%s",
                            claimed["id"],
                        )
                    continue
                record = {
                    "id": message["id"],
                    "name": message["name"],
                    "email": message["email"],
                    "subject": message["subject"],
                    "message": message["message"],
                    "created_at": message["created_at"].isoformat(),
                }
                try:
                    self._send_email(self.build_message(record))
                except Exception as exc:
                    self._mark_failure(conn, claimed, exc)
                else:
                    updated = conn.execute(
                        """
                        UPDATE contact_notification_outbox
                        SET status = 'sent', sent_at = now(), locked_at = NULL,
                            last_error = '', updated_at = now()
                        WHERE id = %s AND status = 'sending' AND attempts = %s
                        """,
                        (claimed["id"], claimed["attempts"]),
                    )
                    if updated.rowcount == 0:
                        logger.warning(
                            "notification claim was superseded for outbox id=%s",
                            claimed["id"],
                        )
        finally:
            conn.close()
        return processed

    def _mark_failure(self, conn, claimed: dict[str, Any], exc: Exception) -> None:
        attempts = int(claimed["attempts"])
        max_attempts = int(claimed["max_attempts"])
        failed = attempts >= max_attempts
        status = "failed" if failed else "retry"
        delay = 0 if failed else self.retry_delay(attempts)
        error_text = f"{type(exc).__name__}: {exc}".replace("\n", " ").strip()[:1000]
        updated = conn.execute(
            """
            UPDATE contact_notification_outbox
            SET
                status = %s,
                next_attempt_at = now() + make_interval(secs => %s),
                locked_at = NULL,
                last_error = %s,
                updated_at = now()
            WHERE id = %s AND status = 'sending' AND attempts = %s
            """,
            (
                status,
                delay,
                error_text,
                claimed["id"],
                claimed["attempts"],
            ),
        )
        if updated.rowcount == 0:
            logger.warning(
                "notification failure update skipped for superseded claim id=%s",
                claimed["id"],
            )
            return
        logger.warning(
            "contact notification attempt %s/%s failed for message id=%s: %s",
            attempts,
            max_attempts,
            claimed["message_id"],
            error_text,
        )

    def _send_email(self, email: EmailMessage) -> None:
        context = ssl.create_default_context()
        if self.security == "ssl":
            client = smtplib.SMTP_SSL(
                self.host,
                self.port,
                timeout=self.timeout,
                context=context,
            )
        else:
            client = smtplib.SMTP(self.host, self.port, timeout=self.timeout)
        with client:
            client.ehlo()
            if self.security == "starttls":
                client.starttls(context=context)
                client.ehlo()
            if self.username:
                client.login(self.username, self.password)
            client.send_message(email)

    def close(self, *, wait: bool = False) -> None:
        self._stop_event.set()
        self._wake_event.set()
        thread = self._thread
        if thread and thread.is_alive():
            thread.join(timeout=3 if wait else 0.5)
        self._thread = None


def init_app(app) -> ContactNotifier:
    notifier = ContactNotifier(app.config)
    app.extensions["ites_contact_notifier"] = notifier
    atexit.register(notifier.close)
    if notifier.enabled and not app.testing:
        notifier.start()
    return notifier
