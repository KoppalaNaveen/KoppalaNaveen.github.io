from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

# Argon2id using OWASP-recommended baseline parameters.
_password_hasher = PasswordHasher(
    time_cost=3,
    memory_cost=65536,  # 64 MiB
    parallelism=1,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)

# Dedicated Argon2id hasher for 6-digit OTPs so OTP hashes remain resistant to offline cracking.
_otp_hasher = PasswordHasher(
    time_cost=2,
    memory_cost=19456,  # 19 MiB
    parallelism=1,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)


def hash_password(password: str) -> str:
    if not password or len(password) < 12:
        raise ValueError("Password must be at least 12 characters long.")
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    if not password or not password_hash:
        return False
    try:
        return bool(_password_hasher.verify(password_hash, password))
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def hash_otp(otp_code: str) -> str:
    return _otp_hasher.hash(otp_code)


def verify_otp_hash(otp_code: str, otp_hash: str) -> bool:
    if not otp_code or not otp_hash:
        return False
    try:
        return bool(_otp_hasher.verify(otp_hash, otp_code))
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False
