import enum
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class Role(str, enum.Enum):
    # Canonical Platform Roles
    DEVELOPER = "Developer"
    RADIOLOGIST_CLINICIAN = "Radiologist / Clinician"
    MEDICAL_RESEARCHER = "Medical Researcher"
    DATA_SCIENTIST = "Data Scientist"
    ADMINISTRATOR = "Administrator"

    # Compatibility Aliases
    DEV = DEVELOPER
    LEAD_DEV = DEVELOPER
    ADMIN = ADMINISTRATOR
    RADIOLOGIST = RADIOLOGIST_CLINICIAN
    CLINICIAN = RADIOLOGIST_CLINICIAN
    DOCTOR = RADIOLOGIST_CLINICIAN
    PRINCIPAL_INVESTIGATOR = MEDICAL_RESEARCHER
    AI_RESEARCH_FELLOW = DATA_SCIENTIST
    LAB_TECHNICIAN = DATA_SCIENTIST
    PATIENT = RADIOLOGIST_CLINICIAN


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    username: Mapped[str | None] = mapped_column(String(60), unique=True, index=True, nullable=True)
    phone_number: Mapped[str | None] = mapped_column(String(30), nullable=True)
    full_name: Mapped[str] = mapped_column(String(100))
    hashed_password: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(60), default=Role.DATA_SCIENTIST.value)
    department: Mapped[str] = mapped_column(String(100), default="StenoVision AI Core")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    terms_accepted: Mapped[bool] = mapped_column(Boolean, default=False)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    verification_otp: Mapped[str | None] = mapped_column(String(12), nullable=True)
    verification_otp_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    two_factor_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    two_factor_otp: Mapped[str | None] = mapped_column(String(12), nullable=True)
    two_factor_otp_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    reset_otp: Mapped[str | None] = mapped_column(String(12), nullable=True)
    reset_otp_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
