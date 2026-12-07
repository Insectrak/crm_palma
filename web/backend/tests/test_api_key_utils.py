"""
Tests unitarios y de regresión para generación y parsing de API keys con prefijo (`ro_...`, `cli_...`).
"""
import hashlib

import pytest

from app.utils.api_key_utils import (
    generate_prefixed_api_key,
    parse_prefixed_api_key_prefix,
)


@pytest.mark.unit
@pytest.mark.regression
def test_api_key_generator_never_produces_extra_underscores_or_dashes():
    """Bug: secrets.token_urlsafe generaba '_' dentro del prefijo (ej. ro__...),
    haciendo que split('_') fallara con 'formato inválido'."""
    # Arrange / Act
    keys = [generate_prefixed_api_key("ro_", 8, 32) for _ in range(500)]

    # Assert
    for full_key, public_prefix, key_hash in keys:
        assert full_key.startswith("ro_")
        assert not full_key.startswith("ro__")
        parts = full_key.split("_")
        assert len(parts) == 3
        assert parts[0] == "ro"
        assert len(parts[1]) == 8
        assert len(parts[2]) == 32
        assert parts[1].isalnum()
        assert parts[2].isalnum()
        assert public_prefix == f"ro_{parts[1]}"
        assert key_hash == hashlib.sha256(full_key.encode("utf-8")).hexdigest()
        assert parse_prefixed_api_key_prefix(full_key, "ro_", 8, 32) == public_prefix


@pytest.mark.unit
def test_api_key_generator_supports_cli_prefix_and_roundtrips():
    # Arrange / Act
    full_key, public_prefix, _ = generate_prefixed_api_key("cli_", 8, 32)

    # Assert
    assert full_key.startswith("cli_")
    assert len(full_key.split("_")) == 3
    assert parse_prefixed_api_key_prefix(full_key, "cli_", 8, 32) == public_prefix


@pytest.mark.unit
@pytest.mark.regression
def test_api_key_parser_accepts_legacy_keys_with_underscore_in_prefix():
    """Bug: llaves emitidas antes del fix podían quedar como ro__abc1234_<32chars>
    o ro_ab_cd123_<32chars>."""
    # Arrange
    secret = "A" * 32
    legacy_double_underscore = f"ro__abc1234_{secret}"
    legacy_inner_underscore = f"ro_ab_cd123_{secret}"

    # Act / Assert
    assert parse_prefixed_api_key_prefix(legacy_double_underscore, "ro_", 8, 32) == "ro__abc1234"
    assert parse_prefixed_api_key_prefix(legacy_inner_underscore, "ro_", 8, 32) == "ro_ab_cd123"


@pytest.mark.unit
def test_api_key_parser_rejects_malformed_keys():
    # Arrange
    invalid_keys = [
        "",
        "invalid_key",
        "ro_",
        "ro_onlyprefix",
        "ro_12345678_",
        "ro__missingsecret",
        "cli_12345678_" + ("A" * 32),
    ]

    # Act / Assert
    for bad in invalid_keys:
        assert parse_prefixed_api_key_prefix(bad, "ro_", 8, 32) is None
