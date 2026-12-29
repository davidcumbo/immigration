"""Artefact storage — Fase 2, item 1.

Interface + two backends:
- ``LocalArtifactStore``: filesystem (dev / tests). Never used in prod.
- ``R2ArtifactStore``: Cloudflare R2 via the S3-compatible API, SigV4
  signed with the standard library only (``hmac``/``hashlib``). It needs
  only names from the environment — ``R2_ACCOUNT_ID``, ``R2_BUCKET``,
  ``R2_ACCESS_KEY_ID``, ``R2_SECRET_ACCESS_KEY`` (set via
  ``wrangler secret put`` in January, never committed) and
  ``ARTIFACTS_PUBLIC_BASE_URL`` for download URLs. With any of them
  missing it raises ``StorageNotConfigured`` instead of failing silently.

The Worker ``immigration`` already binds R2 ``MEDIA`` (bucket
``immigration-media``); the runtime-side R2 bucket for artefacts is a
January decision (reuse ``immigration-media`` under ``artifacts/`` or a
dedicated bucket) — see docs/fase2-capacidades-muse.md.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

import httpx

from .models import ArtifactFormat


class StorageNotConfigured(RuntimeError):
    """No artefact storage backend is configured."""


class ArtifactStore(Protocol):
    async def put(
        self, *, artifact_id: str, filename: str, data: bytes, mime_type: str
    ) -> str:
        """Store bytes; return the download URL."""
        ...

    async def get(self, artifact_id: str) -> bytes | None:
        """Fetch stored bytes (local backend only; R2 returns None)."""
        ...


class LocalArtifactStore:
    """Filesystem backend for local dev and tests."""

    def __init__(self, root: str | Path, base_url: str = "http://localhost:8081"):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.base_url = base_url.rstrip("/")

    async def put(self, *, artifact_id, filename, data, mime_type):
        path = self.root / artifact_id / filename
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return f"{self.base_url}/v1/ai/artifacts/{artifact_id}/download"

    async def get(self, artifact_id: str) -> bytes | None:
        folder = self.root / artifact_id
        if not folder.is_dir():
            return None
        files = sorted(folder.iterdir())
        return files[0].read_bytes() if files else None


def _sigv4_headers(
    *, method: str, url: str, body: bytes, access_key: str, secret_key: str,
    region: str = "auto",
) -> dict[str, str]:
    """Minimal AWS SigV4 signing for an S3-compatible PUT (stdlib only)."""
    from urllib.parse import urlparse

    parsed = urlparse(url)
    host = parsed.netloc
    path = parsed.path or "/"
    now = datetime.now(timezone.utc)
    amzdate = now.strftime("%Y%m%dT%H%M%SZ")
    datestamp = now.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(body).hexdigest()
    canonical_headers = f"host:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{amzdate}\n"
    signed_headers = "host;x-amz-content-sha256;x-amz-date"
    canonical_request = (
        f"{method}\n{path}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
    )
    scope = f"{datestamp}/{region}/s3/aws4_request"
    string_to_sign = (
        f"AWS4-HMAC-SHA256\n{amzdate}\n{scope}\n"
        f"{hashlib.sha256(canonical_request.encode()).hexdigest()}"
    )

    def _hmac(key: bytes, msg: str) -> bytes:
        return hmac.new(key, msg.encode(), hashlib.sha256).digest()

    k_date = _hmac(("AWS4" + secret_key).encode(), datestamp)
    k_region = _hmac(k_date, region)
    k_service = _hmac(k_region, "s3")
    k_signing = _hmac(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode(), hashlib.sha256).hexdigest()
    return {
        "Authorization": (
            f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
            f"SignedHeaders={signed_headers}, Signature={signature}"
        ),
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amzdate,
        "Content-Type": "application/octet-stream",
    }


class R2ArtifactStore:
    """Cloudflare R2 backend (S3-compatible). No credentials in code."""

    def __init__(self, *, account_id: str, bucket: str, access_key: str,
                 secret_key: str, public_base_url: str):
        self.account_id = account_id
        self.bucket = bucket
        self.access_key = access_key
        self.secret_key = secret_key
        self.public_base_url = public_base_url.rstrip("/")

    @classmethod
    def from_env(cls) -> "R2ArtifactStore":
        account_id = os.environ.get("R2_ACCOUNT_ID", "")
        bucket = os.environ.get("R2_ARTIFACTS_BUCKET", "")
        access_key = os.environ.get("R2_ACCESS_KEY_ID", "")
        secret_key = os.environ.get("R2_SECRET_ACCESS_KEY", "")
        public_base_url = os.environ.get("ARTIFACTS_PUBLIC_BASE_URL", "")
        if not all([account_id, bucket, access_key, secret_key, public_base_url]):
            raise StorageNotConfigured(
                "R2 artefact storage needs R2_ACCOUNT_ID, R2_ARTIFACTS_BUCKET, "
                "R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and ARTIFACTS_PUBLIC_BASE_URL"
            )
        return cls(
            account_id=account_id, bucket=bucket, access_key=access_key,
            secret_key=secret_key, public_base_url=public_base_url,
        )

    def _object_url(self, key: str) -> str:
        return f"https://{self.account_id}.r2.cloudflarestorage.com/{self.bucket}/{key}"

    async def put(self, *, artifact_id, filename, data, mime_type):
        key = f"artifacts/{artifact_id}/{filename}"
        url = self._object_url(key)
        headers = _sigv4_headers(
            method="PUT", url=url, body=data,
            access_key=self.access_key, secret_key=self.secret_key,
        )
        headers["Content-Type"] = mime_type
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.put(url, content=data, headers=headers)
        if resp.status_code not in (200, 201, 204):
            raise RuntimeError(f"R2 upload failed: HTTP {resp.status_code}")
        return f"{self.public_base_url}/{key}"

    async def get(self, artifact_id: str) -> bytes | None:
        return None  # Downloads go through the public base URL, not the runtime.


def get_store() -> ArtifactStore:
    """Backend selected by environment: R2 when configured, else local FS."""
    backend = os.environ.get("ARTIFACTS_STORAGE", "local").lower()
    if backend == "r2":
        return R2ArtifactStore.from_env()
    root = os.environ.get(
        "ARTIFACTS_LOCAL_ROOT", str(Path("/tmp/immitrip-artifacts"))
    )
    base_url = os.environ.get("ARTIFACTS_PUBLIC_BASE_URL", "http://localhost:8081")
    return LocalArtifactStore(root, base_url=base_url)


def new_artifact_id() -> str:
    return uuid.uuid4().hex
