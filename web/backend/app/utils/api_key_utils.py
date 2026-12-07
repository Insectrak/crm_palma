"""
Shared helpers for generating and parsing prefixed API keys (`ro_...`, `cli_...`).

Uses an alphanumeric alphabet (without `_` or `-`) so the `_` delimiter between
`<key_prefix>`, `<prefix_rand>`, and `<secret_rand>` is never ambiguous.
"""
from __future__ import annotations

import hashlib
import secrets
import string
from typing import Optional

_KEY_ALPHABET = string.ascii_letters + string.digits


def generate_prefixed_api_key(
    key_prefix: str,
    prefix_len: int = 8,
    secret_len: int = 32,
) -> tuple[str, str, str]:
    """Generate `(full_key, public_prefix, sha256_hash)` without delimiter collisions."""
    prefix_rand = "".join(secrets.choice(_KEY_ALPHABET) for _ in range(prefix_len))
    secret_rand = "".join(secrets.choice(_KEY_ALPHABET) for _ in range(secret_len))
    full_key = f"{key_prefix}{prefix_rand}_{secret_rand}"
    public_prefix = f"{key_prefix}{prefix_rand}"
    key_hash = hashlib.sha256(full_key.encode("utf-8")).hexdigest()
    return full_key, public_prefix, key_hash


def parse_prefixed_api_key_prefix(
    key: str,
    key_prefix: str,
    prefix_len: int = 8,
    secret_len: int = 32,
) -> Optional[str]:
    """Extract the public prefix (e.g. `ro_xxxxxxxx`) or return `None` if malformed."""
    if not key or not key.startswith(key_prefix):
        return None
    rest = key[len(key_prefix):]
    # Compatibilidad con llaves generadas previamente con token_urlsafe donde
    # el prefijo de `prefix_len` caracteres podía incluir '_' (ej. ro__abc1234_<secret>).
    if len(rest) == prefix_len + 1 + secret_len and rest[prefix_len] == "_":
        prefix_part = rest[:prefix_len]
        secret_part = rest[prefix_len + 1 :]
        if prefix_part and secret_part:
            return f"{key_prefix}{prefix_part}"

    parts = key.split("_")
    if len(parts) < 3 or not parts[1] or not parts[2]:
        return None
    return f"{key_prefix}{parts[1]}"
