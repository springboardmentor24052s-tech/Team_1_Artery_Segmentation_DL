from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=100)
    username: str | None = Field(default=None, max_length=60)
    phone_number: str | None = Field(default=None, max_length=30)
    password: str = Field(min_length=8, max_length=72)  # bcrypt's limit is 72 bytes
    confirm_password: str | None = Field(default=None, min_length=8, max_length=72)
    terms_accepted: bool = False


class AdminUserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=100)
    username: str | None = Field(default=None, max_length=60)
    phone_number: str | None = Field(default=None, max_length=30)
    password: str = Field(min_length=8, max_length=72)
    role: str


class RoleUpdate(BaseModel):
    role: str


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    username: str | None = None
    phone_number: str | None = None
    full_name: str
    role: str
    is_active: bool
    email_verified: bool = True
    two_factor_enabled: bool = False
    last_login_at: datetime | None = None


class RegisterResponse(BaseModel):
    message: str
    email: EmailStr
    email_verified: bool = False
    verification_mode: str = "otp"
    dev_otp: str | None = None
    user: UserRead


class VerifyEmailRequest(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=4, max_length=12)


class ResendOtpRequest(BaseModel):
    email: EmailStr


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=4, max_length=12)
    new_password: str = Field(min_length=8, max_length=72)


class TwoFactorVerifyRequest(BaseModel):
    challenge_token: str
    otp: str = Field(min_length=4, max_length=12)


class TwoFactorToggleRequest(BaseModel):
    enabled: bool


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)
    new_password: str = Field(min_length=8, max_length=72)
    confirm_password: str | None = Field(default=None, min_length=8, max_length=72)


class AdminPasswordUpdate(BaseModel):
    new_password: str = Field(min_length=8, max_length=72)


class LoginAuditEntry(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int | None
    full_name: str | None = None
    user_role: str
    attempted_email_masked: str
    outcome: str
    client_ip: str
    user_agent: str
    request_id: str | None
    created_at: datetime


class UserAuditResponse(BaseModel):
    total_events: int
    active_users: list[UserRead]
    recent_logins: list[LoginAuditEntry]


class Token(BaseModel):
    access_token: str | None = None
    token_type: str = "bearer"
    requires_2fa: bool = False
    challenge_token: str | None = None
    dev_otp: str | None = None
    user: UserRead | None = None
