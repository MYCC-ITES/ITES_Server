"""Asynchronous SMTP notifications for new contact messages."""

from __future__ import annotations

import atexit
import logging
import re
import smtplib
import ssl
import threading
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

logger = logging.getLogger(__name__)

_SAFE_REPLY_TO = re.compile(r"^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$")


def _single_line(value: object, fallback: str = "") -> str:
    text = " ".join(str(value or "").splitlines()).strip()
    return text or fallback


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
        self.timeout = max(1, int(config.get("SMTP_TIMEOUT", 10) or 10))
        self.max_pending = max(1, int(config.get("SMTP_MAX_PENDING", 100) or 100))
        if self.security not in {"starttls", "ssl", "none"}:
            logger.warning("unsupported SMTP_SECURITY %r; notifications disabled", self.security)
            self.security = ""
        if not self.port:
            self.port = (
                465 if self.security == "ssl" else 587 if self.security == "starttls" else 25
            )
        self.enabled = bool(self.host and self.sender and self.recipients and self.security)
        self._pending = 0
        self._pending_lock = threading.Lock()
        self._executor = (
            ThreadPoolExecutor(max_workers=2, thread_name_prefix="ites-mail")
            if self.enabled
            else None
        )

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

    def submit(self, record: dict) -> bool:
        executor = self._executor
        if not self.enabled or executor is None:
            return False
        with self._pending_lock:
            if self._pending >= self.max_pending:
                logger.warning(
                    "contact notification queue full; dropping message id=%s (limit=%s)",
                    record.get("id"),
                    self.max_pending,
                )
                return False
            self._pending += 1
        try:
            future = executor.submit(self._deliver, dict(record))
        except RuntimeError:
            with self._pending_lock:
                self._pending = max(0, self._pending - 1)
            logger.exception(
                "contact notification executor unavailable; message id=%s",
                record.get("id"),
            )
            return False
        future.add_done_callback(self._release_slot)
        return True

    @property
    def pending(self) -> int:
        with self._pending_lock:
            return self._pending

    def _release_slot(self, _future) -> None:
        with self._pending_lock:
            self._pending = max(0, self._pending - 1)

    def _deliver(self, record: dict) -> None:
        try:
            email = self.build_message(record)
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
        except Exception:
            logger.exception(
                "failed to send contact notification for message id=%s",
                record.get("id"),
            )

    def close(self, *, wait: bool = False) -> None:
        executor = self._executor
        self._executor = None
        if executor is not None:
            executor.shutdown(wait=wait, cancel_futures=False)


def init_app(app) -> ContactNotifier:
    notifier = ContactNotifier(app.config)
    app.extensions["ites_contact_notifier"] = notifier
    if notifier.enabled:
        atexit.register(notifier.close)
    return notifier
