from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import hash_password, verify_password
from app.models.user import Role, User


def get_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(func.lower(User.email) == email.strip().lower()))


def get_by_username(db: Session, username: str) -> User | None:
    clean = username.strip().lower()
    if not clean:
        return None
    return db.scalar(select(User).where(func.lower(User.username) == clean))


def get_by_identifier(db: Session, identifier: str) -> User | None:
    clean = (identifier or "").strip().lower()
    if not clean:
        return None
    if "@" in clean:
        return get_by_email(db, clean)
    return get_by_username(db, clean) or get_by_email(db, clean)


def list_users(db: Session, skip: int = 0, limit: int = 50) -> list[User]:
    return list(db.scalars(select(User).offset(skip).limit(limit)))


def create_user(
    db: Session,
    *,
    email: str,
    full_name: str,
    password: str,
    role: Role | str = Role.DATA_SCIENTIST,
    username: str | None = None,
    phone_number: str | None = None,
    terms_accepted: bool = False,
    email_verified: bool = False,
) -> User:
    role_value = role.value if isinstance(role, Role) else role
    clean_username = username.strip().lower() if username and username.strip() else None
    clean_phone = phone_number.strip() if phone_number and phone_number.strip() else None
    user = User(
        email=email.strip().lower(),
        username=clean_username,
        phone_number=clean_phone,
        full_name=full_name.strip(),
        hashed_password=hash_password(password),
        role=role_value,
        terms_accepted=terms_accepted,
        email_verified=email_verified,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def update_role(db: Session, user: User, role: Role | str) -> User:
    user.role = role.value if isinstance(role, Role) else role
    db.commit()
    db.refresh(user)
    return user


def authenticate(db: Session, identifier: str, password: str) -> User | None:
    user = get_by_identifier(db, identifier)
    if user is None or not verify_password(password, user.hashed_password):
        return None
    return user
