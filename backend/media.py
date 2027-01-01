"""Validated image ingestion, responsive variants and orphan cleanup."""

from __future__ import annotations

import hashlib
import io
import json
import logging
import os
import re
import tempfile
import warnings
from pathlib import Path
from typing import Any

import click
from flask import current_app
from PIL import Image, ImageOps, UnidentifiedImageError
from psycopg.errors import ForeignKeyViolation

from . import db

logger = logging.getLogger(__name__)

MAX_SOURCE_BYTES = 2 * 1024 * 1024
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
MAX_SOURCE_PIXELS = 24_000_000
PRIMARY_MAX_SIDE = 1920
RESPONSIVE_SIDES = {"sm": 480, "md": 1280}
WEBP_QUALITY = {"primary": 82, "sm": 78, "md": 80}
SOURCE_FORMATS = {
    "JPEG": ("image/jpeg", "jpg"),
    "PNG": ("image/png", "png"),
    "WEBP": ("image/webp", "webp"),
}
GALLERY_LOCK_KEY = 0x47414C4C  # 'GALL'
_REFERENCE_RE = re.compile(r"/uploads/([A-Za-z0-9._-]+)")
_CONTENT_ADDRESSED_RE = re.compile(r"^[0-9a-f]{64}(?:-(?:sm|md))?\.(?:webp|pdf)$")
_CLEANUP_FILENAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$")

Image.MAX_IMAGE_PIXELS = MAX_SOURCE_PIXELS


def is_content_addressed(filename: str) -> bool:
    return bool(_CONTENT_ADDRESSED_RE.fullmatch(filename))


def _is_cleanup_filename(filename: str) -> bool:
    return ".." not in filename and bool(_CLEANUP_FILENAME_RE.fullmatch(filename))


class MediaError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def _safe_original_name(value: str | None) -> str:
    name = re.sub(
        r"[\x00-\x1f\x7f]",
        "",
        str(value or "").replace("\\", "/").rsplit("/", 1)[-1],
    ).strip()
    return name[:255] or "upload"


def _normalize_mode(image: Image.Image) -> Image.Image:
    has_alpha = image.mode in {"RGBA", "LA"} or (image.mode == "P" and "transparency" in image.info)
    return image.convert("RGBA" if has_alpha else "RGB")


def _fit(image: Image.Image, max_side: int) -> Image.Image:
    copy = image.copy()
    copy.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    return copy


def _encode_webp(image: Image.Image, quality: int) -> bytes:
    buffer = io.BytesIO()
    image.save(
        buffer,
        format="WEBP",
        quality=quality,
        method=4,
        optimize=False,
    )
    return buffer.getvalue()


def _process_bytes(raw: bytes, original_name: str) -> dict[str, Any]:
    if not raw:
        raise MediaError("invalid_file", "上传的文件为空", 400)
    if len(raw) > MAX_SOURCE_BYTES:
        raise MediaError("file_too_large", "图片不能超过 2MB", 413)

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as source:
                source_format = str(source.format or "").upper()
                if source_format not in SOURCE_FORMATS:
                    raise MediaError(
                        "invalid_file",
                        "仅支持 PNG / JPEG / WebP 图片",
                        400,
                    )
                if getattr(source, "is_animated", False):
                    raise MediaError("animated_unsupported", "暂不支持动图，请上传静态图片", 400)
                source.load()
                image = _normalize_mode(ImageOps.exif_transpose(source))
    except MediaError:
        raise
    except (
        UnidentifiedImageError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
        OSError,
        ValueError,
    ) as exc:
        raise MediaError("invalid_file", "图片无法解码或文件已损坏", 400) from exc

    source_mime, source_extension = SOURCE_FORMATS[source_format]
    digest = hashlib.sha256(raw).hexdigest()
    primary_name = f"{digest}.webp"
    primary_image = _fit(image, PRIMARY_MAX_SIDE)
    primary_bytes = _encode_webp(primary_image, WEBP_QUALITY["primary"])

    files: dict[str, tuple[str, bytes]] = {
        "primary": (primary_name, primary_bytes),
    }
    variants: dict[str, dict[str, Any]] = {}
    for key, max_side in RESPONSIVE_SIDES.items():
        if max(primary_image.size) <= max_side:
            continue
        variant_image = _fit(primary_image, max_side)
        variant_name = f"{digest}-{key}.webp"
        variant_bytes = _encode_webp(variant_image, WEBP_QUALITY[key])
        files[key] = (variant_name, variant_bytes)
        variants[key] = {
            "filename": variant_name,
            "width": variant_image.width,
            "height": variant_image.height,
            "bytes": len(variant_bytes),
        }

    return {
        "digest": digest,
        "original_name": _safe_original_name(original_name),
        "source_mime": source_mime,
        "source_extension": source_extension,
        "source_bytes": len(raw),
        "filename": primary_name,
        "mime": "image/webp",
        "bytes": len(primary_bytes),
        "width": primary_image.width,
        "height": primary_image.height,
        "variants": variants,
        "files": files,
    }


def _write_atomic(directory: Path, filename: str, data: bytes) -> Path:
    target = directory / filename
    fd, temporary_name = tempfile.mkstemp(prefix=".ites-upload-", dir=directory)
    temporary = Path(temporary_name)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, target)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    return target


def _ensure_files(directory: Path, processed: dict[str, Any]) -> list[Path]:
    written: list[Path] = []
    try:
        for filename, data in processed["files"].values():
            target = directory / filename
            if target.is_file() and target.stat().st_size == len(data):
                continue
            written.append(_write_atomic(directory, filename, data))
    except OSError:
        for path in written:
            path.unlink(missing_ok=True)
        raise
    return written


def _media_payload(row, *, deduplicated: bool) -> dict[str, Any]:
    kind = row.get("kind") or "image"
    stored_variants = row["variants"] if isinstance(row["variants"], dict) else {}
    variants: dict[str, str] = {}
    srcset: list[tuple[int, str]] = []
    primary_width = int(row["width"] or 0)
    primary_height = int(row["height"] or 0)
    for key in ("sm", "md"):
        item = stored_variants.get(key)
        if not isinstance(item, dict) or not item.get("filename"):
            continue
        url = f"/uploads/{item['filename']}"
        variants[key] = url
        width = int(item.get("width") or 0)
        if width > 0:
            srcset.append((width, url))
    primary_url = f"/uploads/{row['filename']}"
    if primary_width > 0:
        srcset.append((primary_width, primary_url))
    srcset.sort(key=lambda item: item[0])
    payload = {
        "id": row["id"],
        "kind": kind,
        "url": primary_url,
        "filename": row["filename"],
        "mime": row["mime"],
        "bytes": row["bytes"],
        "width": primary_width or None,
        "height": primary_height or None,
        "sha256": row["sha256"],
        "original_name": row.get("original_name", ""),
        "source_mime": row.get("source_mime", ""),
        "source_bytes": row.get("source_bytes", 0),
        "variants": variants,
        "srcset": ", ".join(f"{url} {width}w" for width, url in srcset),
        "deduplicated": deduplicated,
    }
    if kind == "document":
        payload["download_url"] = f"/api/work-files/{row['filename']}"
    return payload


def media_payload(row, *, deduplicated: bool = False) -> dict[str, Any]:
    return _media_payload(row, deduplicated=deduplicated)


def media_filenames(row) -> list[str]:
    filenames = [str(row["filename"])]
    variants = row["variants"] if isinstance(row["variants"], dict) else {}
    for item in variants.values():
        if isinstance(item, dict) and item.get("filename"):
            filenames.append(str(item["filename"]))
    return list(dict.fromkeys(filenames))


def srcset_map(conn, urls) -> dict[str, str]:
    """Resolve stored primary media URLs to their generated responsive srcset."""
    candidates = {
        str(url)
        for url in urls
        if isinstance(url, str) and url.startswith("/uploads/") and "/" not in url[9:]
    }
    names = {url.removeprefix("/uploads/") for url in candidates}
    if not names:
        return {}
    rows = conn.execute(
        """
        SELECT filename, width, variants
        FROM media
        WHERE filename = ANY(%s)
        """,
        (list(names),),
    ).fetchall()
    result: dict[str, str] = {}
    for row in rows:
        variants = row["variants"] if isinstance(row["variants"], dict) else {}
        entries: list[tuple[int, str]] = []
        for key in ("sm", "md"):
            item = variants.get(key)
            if isinstance(item, dict) and item.get("filename") and item.get("width"):
                entries.append((int(item["width"]), f"/uploads/{item['filename']}"))
        entries.append((int(row["width"]), f"/uploads/{row['filename']}"))
        entries.sort(key=lambda item: item[0])
        result[f"/uploads/{row['filename']}"] = ", ".join(
            f"{url} {width}w" for width, url in entries
        )
    return result


def save_upload(upload, *, max_items: int | None = None) -> dict[str, Any]:
    raw = upload.stream.read(MAX_SOURCE_BYTES + 1)
    if len(raw) > MAX_SOURCE_BYTES:
        raise MediaError("file_too_large", "图片不能超过 2MB", 413)
    processed = _process_bytes(raw, upload.filename)

    directory = Path(current_app.instance_path) / "uploads"
    try:
        directory.mkdir(parents=True, exist_ok=True)
        if not os.access(directory, os.W_OK):
            raise PermissionError("upload directory is not writable")
    except OSError as exc:
        raise MediaError(
            "upload_failed",
            "图片写入失败，请检查上传目录权限",
            500,
        ) from exc

    conn = db.get_db()
    written: list[Path] = []
    lock_key = int.from_bytes(bytes.fromhex(processed["digest"][:16]), "big", signed=True)
    try:
        with conn.transaction():
            if max_items is not None:
                conn.execute("SELECT pg_advisory_xact_lock(%s)", (GALLERY_LOCK_KEY,))
            conn.execute("SELECT pg_advisory_xact_lock(%s)", (lock_key,))
            existing = conn.execute(
                """
                SELECT id, filename, original_name, mime, bytes, width, height, sha256,
                       source_mime, source_bytes, variants, kind
                FROM media
                WHERE sha256 = %s
                """,
                (processed["digest"],),
            ).fetchone()
            if existing is not None:
                if (existing.get("kind") or "image") != "image":
                    raise MediaError("invalid_file", "该文件与已有文档冲突", 409)
                written.extend(_ensure_files(directory, processed))
                return _media_payload(existing, deduplicated=True)

            if max_items is not None:
                count = conn.execute(
                    "SELECT count(*) AS n FROM media WHERE kind = 'image'"
                ).fetchone()["n"]
                if int(count) >= max_items:
                    raise MediaError(
                        "gallery_limit_reached",
                        f"图库最多保存 {max_items} 张图片，请先删除不用的图片",
                        409,
                    )

            written.extend(_ensure_files(directory, processed))
            row = conn.execute(
                """
                INSERT INTO media (
                    filename, original_name, mime, bytes, width, height, sha256,
                    variants, source_mime, source_bytes, kind
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'image')
                RETURNING id, filename, original_name, mime, bytes, width, height, sha256,
                          source_mime, source_bytes, variants, kind
                """,
                (
                    processed["filename"],
                    processed["original_name"],
                    processed["mime"],
                    processed["bytes"],
                    processed["width"],
                    processed["height"],
                    processed["digest"],
                    db._json(processed["variants"]),
                    processed["source_mime"],
                    processed["source_bytes"],
                ),
            ).fetchone()
    except MediaError:
        raise
    except OSError as exc:
        for path in written:
            path.unlink(missing_ok=True)
        current_app.logger.error("upload failed while writing media: %s", exc)
        raise MediaError(
            "upload_failed",
            "图片写入失败，请检查上传目录权限",
            500,
        ) from exc
    except Exception:
        for path in written:
            path.unlink(missing_ok=True)
        raise
    return _media_payload(row, deduplicated=False)


def save_document_upload(upload) -> dict[str, Any]:
    """Store a validated PDF plan document, deduplicated by SHA-256."""
    raw = upload.stream.read(MAX_DOCUMENT_BYTES + 1)
    if len(raw) > MAX_DOCUMENT_BYTES:
        raise MediaError("file_too_large", "项目计划书不能超过 10MB", 413)
    if not raw:
        raise MediaError("invalid_file", "上传的文件为空", 400)
    if not raw[:1024].lstrip().startswith(b"%PDF-") or b"%%EOF" not in raw[-4096:]:
        raise MediaError("invalid_file", "仅支持有效的 PDF 项目计划书", 400)

    digest = hashlib.sha256(raw).hexdigest()
    filename = f"{digest}.pdf"
    processed = {
        "digest": digest,
        "original_name": _safe_original_name(upload.filename),
        "filename": filename,
        "mime": "application/pdf",
        "bytes": len(raw),
        "files": {"primary": (filename, raw)},
    }

    directory = Path(current_app.instance_path) / "uploads"
    try:
        directory.mkdir(parents=True, exist_ok=True)
        if not os.access(directory, os.W_OK):
            raise PermissionError("upload directory is not writable")
    except OSError as exc:
        raise MediaError(
            "upload_failed",
            "文件写入失败，请检查上传目录权限",
            500,
        ) from exc

    conn = db.get_db()
    written: list[Path] = []
    lock_key = int.from_bytes(bytes.fromhex(digest[:16]), "big", signed=True)
    try:
        with conn.transaction():
            conn.execute("SELECT pg_advisory_xact_lock(%s)", (lock_key,))
            existing = conn.execute(
                """
                SELECT id, filename, original_name, mime, bytes, width, height, sha256,
                       source_mime, source_bytes, variants, kind
                FROM media
                WHERE sha256 = %s
                """,
                (digest,),
            ).fetchone()
            if existing is not None:
                if (existing.get("kind") or "image") != "document":
                    raise MediaError("invalid_file", "该文件与已有图片冲突", 409)
                written.extend(_ensure_files(directory, processed))
                return _media_payload(existing, deduplicated=True)

            written.extend(_ensure_files(directory, processed))
            row = conn.execute(
                """
                INSERT INTO media (
                    filename, original_name, mime, bytes, width, height, sha256,
                    variants, source_mime, source_bytes, kind
                )
                VALUES (%s, %s, %s, %s, NULL, NULL, %s, '{}'::jsonb,
                        'application/pdf', %s, 'document')
                RETURNING id, filename, original_name, mime, bytes, width, height, sha256,
                          source_mime, source_bytes, variants, kind
                """,
                (
                    filename,
                    processed["original_name"],
                    processed["mime"],
                    processed["bytes"],
                    digest,
                    len(raw),
                ),
            ).fetchone()
    except MediaError:
        raise
    except OSError as exc:
        for path in written:
            path.unlink(missing_ok=True)
        current_app.logger.error("document upload failed while writing media: %s", exc)
        raise MediaError(
            "upload_failed",
            "文件写入失败，请检查上传目录权限",
            500,
        ) from exc
    except Exception:
        for path in written:
            path.unlink(missing_ok=True)
        raise
    return _media_payload(row, deduplicated=False)


def content_referenced_media(conn) -> set[str]:
    rows = conn.execute(
        """
        SELECT
            COALESCE(cover_image, '') || COALESCE(gallery::text, '') ||
            COALESCE(plan::text, '') || COALESCE(plans::text, '') ||
            COALESCE(body::text, '') ||
            COALESCE(draft_data::text, '') AS content
        FROM works
        WHERE deleted_at IS NULL
        UNION ALL
        SELECT
            COALESCE(image, '') || COALESCE(body::text, '') ||
            COALESCE(draft_data::text, '')
        FROM news
        WHERE deleted_at IS NULL
        UNION ALL
        SELECT
            COALESCE(avatar_url, '') || COALESCE(body::text, '') ||
            COALESCE(draft_data::text, '')
        FROM team_members
        WHERE deleted_at IS NULL
        """
    ).fetchall()
    referenced: set[str] = set()
    for row in rows:
        referenced.update(_REFERENCE_RE.findall(row["content"] or ""))
    return referenced


def pages_referenced_media(conn) -> dict[str, set[str]]:
    rows = conn.execute(
        """
        SELECT key, COALESCE(data::text, '') || COALESCE(draft_data::text, '') AS content
        FROM pages
        """
    ).fetchall()
    referenced: dict[str, set[str]] = {}
    for row in rows:
        names = set(_REFERENCE_RE.findall(row["content"] or ""))
        if names:
            referenced[str(row["key"])] = names
    return referenced


def page_referenced_media(conn) -> set[str]:
    return set().union(*pages_referenced_media(conn).values())


def referenced_media(conn) -> set[str]:
    referenced = content_referenced_media(conn) | page_referenced_media(conn)
    rows = conn.execute(
        """
        SELECT m.filename
        FROM page_heroes h
        JOIN media m ON m.id = h.media_id
        """
    ).fetchall()
    referenced.update(str(row["filename"]) for row in rows if row["filename"])
    return referenced


def lock_media_references(conn, *payloads: Any) -> None:
    """Lock all managed media rows referenced by content updates.

    Content stores media URLs as text, so there is no foreign key to serialize
    writers against ``delete_media``. Acquiring ``FOR SHARE`` on every
    referenced media row closes that gap: deletion takes ``FOR UPDATE`` on the
    same row. If deletion wins, the row is gone here and the content save is
    rejected instead of committing a dangling URL.
    """
    filenames: set[str] = set()
    for payload in payloads:
        if payload is None:
            continue
        text = json.dumps(payload, ensure_ascii=False, default=str)
        filenames.update(name for name in _REFERENCE_RE.findall(text) if is_content_addressed(name))
    if not filenames:
        return
    requested = sorted(filenames)
    rows = conn.execute(
        """
        SELECT id, filename, variants
        FROM media
        WHERE filename = ANY(%s)
           OR EXISTS (
               SELECT 1
               FROM jsonb_each(variants) AS variant
               WHERE variant.value->>'filename' = ANY(%s)
           )
        ORDER BY id
        FOR SHARE
        """,
        (requested, requested),
    ).fetchall()
    found: set[str] = set()
    for row in rows:
        found.update(media_filenames(row))
    if filenames - found:
        raise MediaError(
            "media_missing",
            "引用的媒体文件已被删除，请重新上传后再保存",
            409,
        )


def remove_media_files(row) -> tuple[list[str], list[str], int]:
    directory = (Path(current_app.instance_path) / "uploads").resolve()
    removed: list[str] = []
    failed: list[str] = []
    freed_bytes = 0
    for filename in media_filenames(row):
        if not _is_cleanup_filename(filename):
            failed.append(filename)
            continue
        target = (directory / filename).resolve()
        if target.parent != directory:
            failed.append(filename)
            continue
        try:
            size = target.stat().st_size if target.is_file() else 0
            target.unlink(missing_ok=True)
            removed.append(filename)
            freed_bytes += size
        except OSError:
            logger.exception("failed to remove media file %s", target)
            failed.append(filename)
    return removed, failed, freed_bytes


def delete_media(media_id: int) -> dict[str, Any] | None:
    conn = db.get_db()
    try:
        with conn.transaction():
            row = conn.execute(
                """
                SELECT id, filename, variants
                FROM media
                WHERE id = %s
                FOR UPDATE
                """,
                (media_id,),
            ).fetchone()
            if row is None:
                return None
            referenced = referenced_media(conn)
            if any(filename in referenced for filename in media_filenames(row)):
                raise MediaError(
                    "media_in_use",
                    "该文件正在被内容或页面背景使用，请先解除引用",
                    409,
                )
            conn.execute("DELETE FROM media WHERE id = %s", (media_id,))
    except ForeignKeyViolation as exc:
        raise MediaError(
            "media_in_use",
            "该文件正在被页面背景使用，请先解除引用",
            409,
        ) from exc
    except MediaError:
        raise
    removed, failed, freed_bytes = remove_media_files(row)
    return {
        "deleted": media_id,
        "files": removed,
        "failed_files": failed,
        "freed_bytes": freed_bytes,
    }


def cleanup_orphans(*, grace_hours: int = 24, dry_run: bool = True) -> dict[str, Any]:
    conn = db.get_db()
    referenced = referenced_media(conn)
    rows = conn.execute(
        """
        SELECT id, filename, bytes, sha256, variants, created_at
        FROM media
        WHERE created_at < now() - make_interval(hours => %s)
        ORDER BY created_at, id
        """,
        (grace_hours,),
    ).fetchall()
    directory = (Path(current_app.instance_path) / "uploads").resolve()
    removed_ids: list[int] = []
    removal_plan: list[tuple[str, Path, int]] = []
    freed_bytes = 0
    skipped = 0

    for row in rows:
        unique_filenames = media_filenames(row)
        if any(filename in referenced for filename in unique_filenames):
            continue
        if not all(_is_cleanup_filename(filename) for filename in unique_filenames):
            logger.warning("skip media row %s with unsafe filename", row["id"])
            skipped += 1
            continue
        row_plan: list[tuple[str, Path, int]] = []
        invalid_path = False
        for filename in unique_filenames:
            target = (directory / filename).resolve()
            if target.parent != directory:
                logger.warning("skip media row %s outside uploads directory", row["id"])
                invalid_path = True
                break
            if target.is_file():
                try:
                    row_plan.append((filename, target, target.stat().st_size))
                except OSError:
                    logger.exception("failed to inspect orphan media file %s", target)
                    invalid_path = True
                    break
        if invalid_path:
            skipped += 1
            continue
        removed_ids.append(int(row["id"]))
        removal_plan.extend(row_plan)
        freed_bytes += sum(size for _, _, size in row_plan)

    deleted_files: list[str] = []
    failed_files: list[str] = []
    if dry_run:
        deleted_files = [filename for filename, _, _ in removal_plan]
    elif removed_ids:
        try:
            conn.execute("DELETE FROM media WHERE id = ANY(%s)", (removed_ids,))
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        for filename, target, size in removal_plan:
            try:
                target.unlink(missing_ok=True)
                deleted_files.append(filename)
            except OSError:
                logger.exception("failed to remove orphan media file %s", target)
                failed_files.append(filename)
                freed_bytes -= size
    return {
        "dry_run": dry_run,
        "grace_hours": grace_hours,
        "removed": len(removed_ids),
        "files": deleted_files,
        "failed_files": failed_files,
        "skipped": skipped,
        "freed_bytes": freed_bytes,
    }


@click.command("cleanup-media")
@click.option(
    "--grace-hours",
    type=click.IntRange(min=0),
    default=24,
    show_default=True,
    help="只清理早于该小时数且未被任何内容引用的媒体。",
)
@click.option("--delete", "delete_files", is_flag=True, help="实际删除；默认仅预演。")
def cleanup_media_command(grace_hours: int, delete_files: bool) -> None:
    """Preview or delete unreferenced media files and database rows."""
    result = cleanup_orphans(grace_hours=grace_hours, dry_run=not delete_files)
    mode = "已删除" if delete_files else "可清理"
    click.echo(
        f"{mode} {result['removed']} 个媒体、{len(result['files'])} 个文件，"
        f"预计释放 {result['freed_bytes']} 字节。"
    )


def register_cli(app) -> None:
    app.cli.add_command(cleanup_media_command)
