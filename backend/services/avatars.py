"""Normalize uploaded profile photos and serve only verified images."""
import hashlib
import io
import warnings
from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse
from PIL import Image, ImageOps

from backend.db.models import entities as m
from backend.services import documents


async def read_avatar(request):
    from backend.api.auth import _same_app_origin
    if not _same_app_origin(request):
        raise HTTPException(403, "Nguồn yêu cầu không được phép")
    content = bytearray()
    async for chunk in request.stream():
        content.extend(chunk)
        if len(content) > 5 * 1024 * 1024:
            raise HTTPException(413, "Ảnh đại diện tối đa 5 MB")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(content)) as source:
                if (source.format not in {"JPEG", "PNG", "WEBP"} or getattr(source, "is_animated", False)
                        or min(source.size) < 32 or max(source.size) > 10000 or source.width * source.height > 20_000_000):
                    raise ValueError("Unsupported image")
                image = ImageOps.exif_transpose(source).convert("RGB")
                image = ImageOps.fit(image, (512, 512), method=Image.Resampling.LANCZOS)
                image.info.clear()
                output = io.BytesIO()
                image.save(output, format="PNG")
                return output.getvalue()
    except (ValueError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise HTTPException(422, "Chọn ảnh JPEG, PNG hoặc WebP tĩnh, tối thiểu 32×32 và tối đa 20 megapixel") from None


def image_response(session, file_id):
    stored = documents.require_clean(session.get(m.StoredFile, file_id) if file_id else None, "xem ảnh đại diện")
    root = documents.storage_root()
    path = (root / Path(stored.storage_key).name).resolve()
    if path.parent != root or not stored.storage_key.startswith("documents/") or not path.is_file():
        raise HTTPException(404, "Ảnh không khả dụng")
    if hashlib.sha256(path.read_bytes()).hexdigest() != stored.sha256:
        raise HTTPException(409, "Ảnh không khớp bản lưu, cần kiểm tra tệp")
    return FileResponse(path, media_type="image/png",
                        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
