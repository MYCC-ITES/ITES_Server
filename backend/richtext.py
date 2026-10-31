"""Safe HTML handling for rich-text content blocks.

Two contracts are enforced here:

- ``html`` fields are rich text and pass through bleach (allow-list).
- ``heading`` / ``paragraphs`` / ``bullets`` are **plain text**. Tags are
  stripped (including entity-encoded tags) and limits are hard errors instead
  of silent truncation. Consumers must still escape these fields when rendering.
"""

from __future__ import annotations

import html
from typing import Any

import bleach
from bleach.css_sanitizer import CSSSanitizer

ALLOWED_TAGS = [
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "span",
    "div",
    "ul",
    "ol",
    "li",
    "blockquote",
    "h2",
    "h3",
    "h4",
    "a",
]
ALLOWED_ATTRIBUTES = {
    "a": ["href", "title", "rel"],
    "span": ["style"],
    "p": ["style"],
    "div": ["style"],
    "li": ["style"],
}
CSS_SANITIZER = CSSSanitizer(
    allowed_css_properties=[
        "font-family",
        "font-size",
        "font-weight",
        "font-style",
        "line-height",
        "letter-spacing",
        "text-align",
        "text-decoration",
        "color",
    ]
)

BLOCK_LIMIT = 100
TEXT_LIMIT = 5000
HEADING_LIMIT = 200
HTML_LIMIT = 200_000


class RichTextError(ValueError):
    """Raised when a body payload violates the documented limits/types."""


def clean_html(value: Any) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise RichTextError("html 必须是字符串")
    if len(value) > HTML_LIMIT:
        raise RichTextError(f"html 不能超过 {HTML_LIMIT} 个字符")
    return bleach.clean(
        value,
        tags=ALLOWED_TAGS,
        attributes=ALLOWED_ATTRIBUTES,
        protocols=["http", "https", "mailto"],
        strip=True,
        strip_comments=True,
        css_sanitizer=CSS_SANITIZER,
    )


def clean_plain_text(value: Any, *, limit: int = TEXT_LIMIT) -> str:
    """Strip markup from a plain-text field without leaving tag syntax behind.

    Entities are decoded repeatedly before bleach runs so ``&lt;script&gt;``
    cannot survive as tag text. Bleach escapes literal ``<`` characters again
    for the text nodes it keeps; those are decoded once more so the API returns
    readable plain text. Consumers must escape the result when rendering HTML.
    """
    if value is None:
        return ""
    text = str(value)
    if len(text) > limit:
        raise RichTextError(f"文本不能超过 {limit} 个字符")
    for _ in range(5):
        decoded = html.unescape(text)
        if decoded == text:
            break
        text = decoded
    cleaned = bleach.clean(text, tags=[], strip=True, strip_comments=True)
    return html.unescape(cleaned).strip()


def _string_items(raw: Any, field: str) -> list[str]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise RichTextError(f"{field} 必须是字符串数组")
    if len(raw) > BLOCK_LIMIT:
        raise RichTextError(f"{field} 最多 {BLOCK_LIMIT} 项")
    items: list[str] = []
    for item in raw:
        if isinstance(item, bool) or not isinstance(item, (str, int, float)):
            raise RichTextError(f"{field} 只能包含字符串")
        text = clean_plain_text(item)
        if text:
            items.append(text)
    return items


def clean_body(value: Any) -> list[dict[str, Any]]:
    """Normalize block editor payloads with strict types and limits."""
    if value is None:
        return []
    if not isinstance(value, list):
        raise RichTextError("body 必须是数组")
    if len(value) > BLOCK_LIMIT:
        raise RichTextError(f"body 最多 {BLOCK_LIMIT} 个小节")
    blocks: list[dict[str, Any]] = []
    for index, raw in enumerate(value, start=1):
        if not isinstance(raw, dict):
            raise RichTextError(f"body 第 {index} 项必须是对象")
        heading_raw = raw.get("heading", "")
        if isinstance(heading_raw, bool) or not isinstance(
            heading_raw, (str, int, float, type(None))
        ):
            raise RichTextError(f"第 {index} 个小节的 heading 必须是字符串")
        heading = clean_plain_text(heading_raw, limit=HEADING_LIMIT)
        if len(heading) > HEADING_LIMIT:
            raise RichTextError(f"第 {index} 个小节的 heading 不能超过 {HEADING_LIMIT} 个字符")

        paragraphs = _string_items(raw.get("paragraphs"), f"第 {index} 个小节的 paragraphs")
        bullets = _string_items(raw.get("bullets"), f"第 {index} 个小节的 bullets")
        html_value = clean_html(raw.get("html", ""))
        block: dict[str, Any] = {
            "heading": heading,
            "paragraphs": paragraphs,
            "bullets": bullets,
        }
        if html_value:
            block["html"] = html_value
        blocks.append(block)
    return blocks
