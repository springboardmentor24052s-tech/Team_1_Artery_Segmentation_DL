import sys
import uuid
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402


def test_register_verify_username_login_2fa_and_admin_provisioned_role():
    uid = uuid.uuid4().hex[:8]
    reg_email = f"dr.test.{uid}@stenovision.org"
    reg_username = f"drtest_{uid}"
    reg_password = "StrongPassword123!"

    with TestClient(app) as client:
        # 1. Self-registration
        res = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Dr. Test Clinician",
                "email": reg_email,
                "username": reg_username,
                "phone_number": "+15551234567",
                "password": reg_password,
                "confirm_password": reg_password,
                "terms_accepted": True,
            },
        )
        assert res.status_code == 201, res.text
        reg_data = res.json()
        assert reg_data["email"] == reg_email
        assert reg_data["email_verified"] is False
        otp = reg_data["dev_otp"]
        assert otp

        # 2. Unverified account cannot sign in yet
        res = client.post(
            "/api/v1/auth/login",
            data={"username": reg_email, "password": reg_password},
        )
        assert res.status_code == 403

        # 3. Verify email via OTP
        res = client.post(
            "/api/v1/auth/verify-email",
            json={"email": reg_email, "otp": otp},
        )
        assert res.status_code == 200, res.text
        verify_data = res.json()
        assert verify_data["access_token"]

        # 4. Sign in using username instead of email
        res = client.post(
            "/api/v1/auth/login",
            data={"username": reg_username, "password": reg_password},
        )
        assert res.status_code == 200, res.text
        user_token = res.json()["access_token"]
        assert user_token

        # 5. Wrong password is rejected with 401
        res = client.post(
            "/api/v1/auth/login",
            data={"username": reg_username, "password": "WrongPassword999"},
        )
        assert res.status_code == 401

        # 6. Enable 2FA and verify 2FA login challenge
        res = client.post(
            "/api/v1/auth/2fa/toggle",
            json={"enabled": True},
            headers={"Authorization": f"Bearer {user_token}"},
        )
        assert res.status_code == 200
        assert res.json()["two_factor_enabled"] is True

        res = client.post(
            "/api/v1/auth/login",
            data={"username": reg_email, "password": reg_password},
        )
        assert res.status_code == 200
        twofa_data = res.json()
        assert twofa_data["requires_2fa"] is True
        assert twofa_data["challenge_token"]
        assert twofa_data["dev_otp"]

        res = client.post(
            "/api/v1/auth/verify-2fa",
            json={
                "challenge_token": twofa_data["challenge_token"],
                "otp": twofa_data["dev_otp"],
            },
        )
        assert res.status_code == 200
        assert res.json()["access_token"]

        # 7. Forgot & Reset Password
        res = client.post(
            "/api/v1/auth/forgot-password",
            json={"email": reg_email},
        )
        assert res.status_code == 200
        reset_otp = res.json()["dev_otp"]
        new_pw = "UpdatedStrongPass456!"
        res = client.post(
            "/api/v1/auth/reset-password",
            json={"email": reg_email, "otp": reset_otp, "new_password": new_pw},
        )
        assert res.status_code == 200

        # 8. Admin creates a new user with Data Scientist role -> new user can sign in immediately
        admin_login = client.post(
            "/api/v1/auth/login",
            data={"username": "s.martinez@stenovision.org", "password": "martinezpassword123"},
        )
        assert admin_login.status_code == 200, admin_login.text
        admin_token = admin_login.json()["access_token"]

        provisioned_email = f"ds.member.{uid}@stenovision.org"
        provisioned_pw = "DataSciPass789!"
        create_res = client.post(
            "/api/v1/users/",
            json={
                "full_name": "Alex Rivera",
                "email": provisioned_email,
                "username": f"arivera_{uid}",
                "password": provisioned_pw,
                "role": "Data Scientist",
            },
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert create_res.status_code == 201, create_res.text
        assert create_res.json()["role"] == "Data Scientist"
        assert create_res.json()["email_verified"] is True

        # Newly added user logs in and checks /auth/me
        member_login = client.post(
            "/api/v1/auth/login",
            data={"username": provisioned_email, "password": provisioned_pw},
        )
        assert member_login.status_code == 200, member_login.text
        member_token = member_login.json()["access_token"]
        me_res = client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {member_token}"},
        )
        assert me_res.status_code == 200
        assert me_res.json()["role"] == "Data Scientist"
        assert me_res.json()["email"] == provisioned_email

        # 9. Newly created user changes own password
        own_new_pw = "NewSelfChanged999!"
        chg_res = client.post(
            "/api/v1/auth/change-password",
            json={
                "current_password": provisioned_pw,
                "new_password": own_new_pw,
                "confirm_password": own_new_pw,
            },
            headers={"Authorization": f"Bearer {member_token}"},
        )
        assert chg_res.status_code == 200, chg_res.text
        relogin = client.post(
            "/api/v1/auth/login",
            data={"username": provisioned_email, "password": own_new_pw},
        )
        assert relogin.status_code == 200

        # 10. Admin changes password for an old seeded user (and restores it)
        users_list = client.get(
            "/api/v1/users/",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert users_list.status_code == 200
        old_user = next(u for u in users_list.json() if u["email"] == "d.chen@stenovision.org")
        temp_old_pw = "TempChenPass2026!"
        adm_pw_res = client.patch(
            f"/api/v1/users/{old_user['id']}/password",
            json={"new_password": temp_old_pw},
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert adm_pw_res.status_code == 200, adm_pw_res.text

        old_user_login = client.post(
            "/api/v1/auth/login",
            data={"username": "d.chen@stenovision.org", "password": temp_old_pw},
        )
        assert old_user_login.status_code == 200

        # Restore default seeded password for d.chen@stenovision.org
        restore_res = client.patch(
            f"/api/v1/users/{old_user['id']}/password",
            json={"new_password": "chenpassword123"},
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert restore_res.status_code == 200
