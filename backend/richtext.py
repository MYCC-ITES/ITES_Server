"""Safe HTML handling for rich-text content blocks."""

from __future__ import annotations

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
    "a": ["href", "title", "target", "rel"],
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


def clean_html(value: Any, *, limit: int = 200_000) -> str:
    if not isinstance(value, str):
        return ""
    return bleach.clean(
        value[:limit],
        tags=ALLOWED_TAGS,
        attributes=ALLOWED_ATTRIBUTES,
        protocols=["http", "https", "mailto"],
        strip=True,
        strip_comments=True,
        css_sanitizer=CSS_SANITIZER,
    )


def clean_body(value: Any) -> list[dict[str, Any]]:
    """Normalize block editor payloads, preserving legacy text-only blocks."""
    if not isinstance(value, list):
        return []
    blocks: list[dict[str, Any]] = []
    for raw in value[:100]:
        if not isinstance(raw, dict):
            continue
        heading = str(raw.get("heading", "")).strip()[:200]
        paragraphs = [
            str(item)[:5000]
            for item in (raw.get("paragraphs") or [])
            if isinstance(item, (str, int, float)) and str(item).strip()
        ][:100]
        bullets = [
            str(item)[:5000]
            for item in (raw.get("bullets") or [])
            if isinstance(item, (str, int, float)) and str(item).strip()
        ][:100]
        html = clean_html(raw.get("html", ""))
        block: dict[str, Any] = {
            "heading": heading,
            "paragraphs": paragraphs,
            "bullets": bullets,
        }
        if html:
            block["html"] = html
        blocks.append(block)
    return blocks
