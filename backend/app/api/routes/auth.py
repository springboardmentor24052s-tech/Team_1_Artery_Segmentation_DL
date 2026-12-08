import logging
import secrets
import smtplib
from datetime import timedelta, timezone
from email.message import EmailMessage
from typing import Annotated

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm

from app.api.deps import CurrentUser, DbSession
from app.core.config import settings
from app.core.metrics import AUTH_LOGINS_TOTAL
from app.core.middleware import extract_client_ip
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.core.utils import utcnow
from app.crud import user as user_crud
from app.models.audit_log import LoginAuditLog
from app.models.user import Role, User
from app.schemas.user import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    RegisterResponse,
    ResendOtpRequest,
    ResetPasswordRequest,
    Token,
    TwoFactorToggleRequest,
    TwoFactorVerifyRequest,
    UserCreate,
    UserRead,
    VerifyEmailRequest,
)

router = APIRouter()
auth_logger = logging.getLogger("stenovision.auth")


def _generate_otp() -> str:
    return f"{secrets.randbelow(900000) + 100000}"


def _is_expired(expires_at) -> bool:
    if expires_at is None:
        return False
    aware = expires_at if expires_at.tzinfo is not None else expires_at.replace(tzinfo=timezone.utc)
    return aware < utcnow()


def _send_otp_email(to_email: str, subject: str, body: str) -> bool:
    """Sends an OTP email if SMTP is configured; returns False when SMTP is unavailable."""
    if not settings.SMTP_HOST or not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        return False
    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_FROM_EMAIL or settings.SMTP_USER
        msg["To"] = to_email
        msg.set_content(body)
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
            server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.send_message(msg)
        return True
    except Exception as exc:
        auth_logger.warning(f"SMTP delivery failed for {mask_email(to_email)}: {exc}")
        return False


def mask_email(email: str) -> str:
    """Partially masks an email address so logs never store plaintext PII."""
    clean = (email or "").strip().lower()
    if "@" not in clean:
        return "***"
    local, domain = clean.split("@", 1)
    prefix = local[:1] if local else "*"
    return f"{prefix}***@{domain}"


def _record_login_audit(
    db: DbSession,
    *,
    request: Request,
    email: str,
    user_id: int | None,
    user_role: str,
    outcome: str,
) -> None:
    """Persists login attempt to login_audit_logs and emits metric + structured log."""
    client_ip = extract_client_ip(request)
    user_agent = (request.headers.get("User-Agent") or "")[:255]
    request_id = getattr(request.state, "request_id", None)
    masked = mask_email(email)

    db.add(
        LoginAuditLog(
            user_id=user_id,
            user_role=user_role,
            attempted_email_masked=masked,
            outcome=outcome,
            client_ip=client_ip,
            user_agent=user_agent,
            request_id=request_id,
        )
    )
    db.commit()

    AUTH_LOGINS_TOTAL.labels(role=user_role, outcome=outcome).inc()
    log_level = logging.INFO if outcome == "success" else logging.WARNING
    auth_logger.log(
        log_level,
        f"Auth login {outcome} for user_id={user_id} role={user_role}",
        extra={
            "request_id": request_id,
            "client_ip": client_ip,
            "user_id": user_id,
            "user_role": user_role,
            "auth_outcome": outcome,
        },
    )


@router.post("/register", response_model=RegisterResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserCreate, db: DbSession):
    if not payload.terms_accepted:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "You must accept the Terms & Conditions to create an account",
        )
    if payload.confirm_password is not None and payload.password != payload.confirm_password:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Password and Confirm Password do not match",
        )
    if user_crud.get_by_email(db, payload.email):
        raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered")
    if payload.username and payload.username.strip():
        if user_crud.get_by_username(db, payload.username):
            raise HTTPException(status.HTTP_409_CONFLICT, "Username is already taken")

    user = user_crud.create_user(
        db,
        email=payload.email,
        full_name=payload.full_name,
        password=payload.password,
        role=Role.RADIOLOGIST_CLINICIAN,
        username=payload.username,
        phone_number=payload.phone_number,
        terms_accepted=True,
        email_verified=False,
    )

    otp = _generate_otp()
    user.verification_otp = otp
    user.verification_otp_expires_at = utcnow() + timedelta(minutes=10)
    db.commit()
    db.refresh(user)

    sent = _send_otp_email(
        user.email,
        "StenoVision Email Verification Code",
        f"Your StenoVision verification code is: {otp}. It expires in 10 minutes.",
    )

    return RegisterResponse(
        message=(
            "Account created. Please enter the 6-digit verification code sent to your email."
            if sent
            else "Account created. Enter the verification code below to verify your email."
        ),
        email=user.email,
        email_verified=False,
        verification_mode="email" if sent else "in_app",
        dev_otp=None if sent else otp,
        user=UserRead.model_validate(user),
    )


@router.post("/verify-email", response_model=Token)
def verify_email(payload: VerifyEmailRequest, db: DbSession):
    user = user_crud.get_by_email(db, payload.email)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Account not found")
    if user.email_verified:
        return Token(
            access_token=create_access_token(str(user.id)),
            user=UserRead.model_validate(user),
        )
    if not user.verification_otp or user.verification_otp != payload.otp.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid verification code")
    if _is_expired(user.verification_otp_expires_at):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Verification code has expired")

    user.email_verified = True
    user.verification_otp = None
    user.verification_otp_expires_at = None
    user.last_login_at = utcnow()
    db.commit()
    db.refresh(user)

    return Token(
        access_token=create_access_token(str(user.id)),
        user=UserRead.model_validate(user),
    )


@router.post("/resend-otp")
def resend_verification_otp(payload: ResendOtpRequest, db: DbSession):
    user = user_crud.get_by_email(db, payload.email)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Account not found")
    if user.email_verified:
        return {"message": "Email is already verified", "email_verified": True}

    otp = _generate_otp()
    user.verification_otp = otp
    user.verification_otp_expires_at = utcnow() + timedelta(minutes=10)
    db.commit()

    sent = _send_otp_email(
        user.email,
        "StenoVision Email Verification Code",
        f"Your new StenoVision verification code is: {otp}. It expires in 10 minutes.",
    )
    return {
        "message": "Verification code sent" if sent else "New verification code generated",
        "dev_otp": None if sent else otp,
    }


@router.post("/login", response_model=Token)
def login(request: Request, form: Annotated[OAuth2PasswordRequestForm, Depends()], db: DbSession):
    # Accept either email address or username in form.username
    candidate = user_crud.get_by_identifier(db, form.username)
    if candidate is None or not verify_password(form.password, candidate.hashed_password):
        _record_login_audit(
            db,
            request=request,
            email=form.username,
            user_id=candidate.id if candidate else None,
            user_role=candidate.role if candidate else "unknown",
            outcome="invalid_credentials",
        )
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Incorrect email/username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not candidate.is_active:
        _record_login_audit(
            db,
            request=request,
            email=candidate.email,
            user_id=candidate.id,
            user_role=candidate.role,
            outcome="inactive_account",
        )
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Account is deactivated")

    if not candidate.email_verified:
        _record_login_audit(
            db,
            request=request,
            email=candidate.email,
            user_id=candidate.id,
            user_role=candidate.role,
            outcome="unverified_email",
        )
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Email address is not verified. Please verify your email first.",
        )

    if candidate.two_factor_enabled:
        otp = _generate_otp()
        candidate.two_factor_otp = otp
        candidate.two_factor_otp_expires_at = utcnow() + timedelta(minutes=10)
        db.commit()
        sent = _send_otp_email(
            candidate.email,
            "StenoVision Two-Factor Authentication Code",
            f"Your StenoVision 2FA code is: {otp}. It expires in 10 minutes.",
        )
        challenge_token = create_access_token(
            str(candidate.id),
            expires_minutes=10,
            extra_claims={"scope": "2fa_challenge"},
        )
        return Token(
            access_token=None,
            requires_2fa=True,
            challenge_token=challenge_token,
            dev_otp=None if sent else otp,
        )

    candidate.last_login_at = utcnow()
    _record_login_audit(
        db,
        request=request,
        email=candidate.email,
        user_id=candidate.id,
        user_role=candidate.role,
        outcome="success",
    )
    return Token(
        access_token=create_access_token(str(candidate.id)),
        user=UserRead.model_validate(candidate),
    )


@router.post("/verify-2fa", response_model=Token)
def verify_two_factor(request: Request, payload: TwoFactorVerifyRequest, db: DbSession):
    try:
        decoded = decode_access_token(payload.challenge_token)
        if decoded.get("scope") != "2fa_challenge":
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid 2FA challenge token")
        user_id = int(decoded["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired 2FA session")

    candidate = db.get(User, user_id)
    if candidate is None or not candidate.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account not available")
    if not candidate.two_factor_otp or candidate.two_factor_otp != payload.otp.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid two-factor authentication code")
    if _is_expired(candidate.two_factor_otp_expires_at):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Two-factor authentication code expired")

    candidate.two_factor_otp = None
    candidate.two_factor_otp_expires_at = None
    candidate.last_login_at = utcnow()
    _record_login_audit(
        db,
        request=request,
        email=candidate.email,
        user_id=candidate.id,
        user_role=candidate.role,
        outcome="success",
    )
    return Token(
        access_token=create_access_token(str(candidate.id)),
        user=UserRead.model_validate(candidate),
    )


@router.post("/2fa/toggle", response_model=UserRead)
def toggle_two_factor(
    payload: TwoFactorToggleRequest, current_user: CurrentUser, db: DbSession
):
    current_user.two_factor_enabled = payload.enabled
    if not payload.enabled:
        current_user.two_factor_otp = None
        current_user.two_factor_otp_expires_at = None
    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: DbSession):
    user = user_crud.get_by_email(db, payload.email)
    if user is None:
        return {"message": "If that email is registered, a password reset code has been issued."}

    otp = _generate_otp()
    user.reset_otp = otp
    user.reset_otp_expires_at = utcnow() + timedelta(minutes=10)
    db.commit()

    sent = _send_otp_email(
        user.email,
        "StenoVision Password Reset Code",
        f"Your StenoVision password reset code is: {otp}. It expires in 10 minutes.",
    )
    return {
        "message": (
            "Password reset code sent to your email."
            if sent
            else "Password reset code generated."
        ),
        "dev_otp": None if sent else otp,
    }


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: DbSession):
    user = user_crud.get_by_email(db, payload.email)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Account not found")
    if not user.reset_otp or user.reset_otp != payload.otp.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid password reset code")
    if _is_expired(user.reset_otp_expires_at):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Password reset code has expired")

    user.hashed_password = hash_password(payload.new_password)
    user.reset_otp = None
    user.reset_otp_expires_at = None
    user.email_verified = True
    db.commit()
    return {"message": "Password updated successfully. You may now sign in."}


@router.post("/change-password")
def change_own_password(
    payload: ChangePasswordRequest, current_user: CurrentUser, db: DbSession
):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Current password is incorrect"
        )
    if (
        payload.confirm_password is not None
        and payload.new_password != payload.confirm_password
    ):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "New password and confirmation do not match",
        )
    current_user.hashed_password = hash_password(payload.new_password)
    db.commit()
    return {"message": "Password changed successfully."}


@router.get("/me", response_model=UserRead)
def read_me(current_user: CurrentUser):
    return current_user
