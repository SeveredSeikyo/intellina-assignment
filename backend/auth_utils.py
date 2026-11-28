"""Password hashing utilities and optional test account bootstrap."""

from __future__ import annotations

import bcrypt
from sqlalchemy.orm import Session

from backend.database import SessionLocal, User, init_db


def hash_password(password: str) -> str:
    """Hash password with salted bcrypt."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify plaintext password against stored bcrypt hash."""
    try:
        return bcrypt.checkpw(password.encode("utf-8"), stored_hash.encode("utf-8"))
    except Exception:
        return False


def ensure_test_account(db: Session) -> User:
    """Ensure the default test account exists without seeding any study files."""
    demo_email = "student@demo.com"
    user = db.query(User).filter(User.email == demo_email).first()
    if user:
        return user

    user = User(
        email=demo_email,
        name="Demo Student",
        password_hash=hash_password("demo123"),
        role="student",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


if __name__ == "__main__":
    init_db()
    session = SessionLocal()
    try:
        u = ensure_test_account(session)
        print(f"Verified test account: {u.email}")
    finally:
        session.close()
