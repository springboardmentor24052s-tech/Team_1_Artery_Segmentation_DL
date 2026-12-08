'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import {
  Lock,
  Mail,
  User as UserIcon,
  Phone,
  AtSign,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  KeyRound,
} from 'lucide-react';
import { SystemUser } from '@/lib/mockData';
import { UserRole, ROLE_CONFIGURATIONS } from '@/lib/permissions';
import {
  AuthUserRecord,
  confirmPasswordReset,
  fetchCurrentUser,
  loginWithCredentials,
  registerAccount,
  requestPasswordReset,
  resendVerificationOtp,
  verifyEmailOtp,
  verifyTwoFactorOtp,
} from '@/lib/api';

interface LoginScreenProps {
  onLogin: (user: SystemUser, token?: string, rememberMe?: boolean) => void;
  allUsers: SystemUser[];
  onBackToLanding?: () => void;
}

type AuthMode = 'signin' | 'register' | 'verify-email' | 'two-factor' | 'forgot-password';

function toSystemUser(record: AuthUserRecord): SystemUser {
  const validRole = (
    Object.keys(ROLE_CONFIGURATIONS).includes(record.role)
      ? record.role
      : 'Radiologist / Clinician'
  ) as UserRole;
  return {
    id: String(record.id),
    name: record.full_name,
    email: record.email,
    role: validRole,
    status: record.is_active ? 'Active' : 'Inactive',
    lastActive: record.last_login_at
      ? new Date(record.last_login_at).toLocaleString()
      : 'Just now',
  };
}

function getPasswordStrength(pw: string): {
  score: number;
  label: string;
  barColor: string;
  textColor: string;
} {
  if (!pw) {
    return { score: 0, label: '', barColor: 'bg-slate-200', textColor: 'text-slate-400' };
  }
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;

  if (score <= 1) {
    return { score: 1, label: 'Weak', barColor: 'bg-red-500', textColor: 'text-red-600' };
  }
  if (score === 2) {
    return { score: 2, label: 'Fair', barColor: 'bg-amber-500', textColor: 'text-amber-600' };
  }
  if (score === 3) {
    return { score: 3, label: 'Good', barColor: 'bg-blue-500', textColor: 'text-blue-600' };
  }
  return { score: 4, label: 'Strong', barColor: 'bg-emerald-500', textColor: 'text-emerald-600' };
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLogin,
  allUsers,
  onBackToLanding,
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');

  // Sign In state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Register state
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);

  // OTP / 2FA / Reset state
  const [pendingEmail, setPendingEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>('request');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');

  // Shared UI state
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const passwordStrength = useMemo(() => getPasswordStrength(regPassword), [regPassword]);

  const DEMO_CREDENTIALS = [
    { label: 'Clinician', email: 'a.thorne@stenovision.org', pass: 'thornepassword123' },
    { label: 'Data Scientist', email: 'h.rostova@stenovision.org', pass: 'rostovapassword123' },
    { label: 'Researcher', email: 'd.chen@stenovision.org', pass: 'chenpassword123' },
    { label: 'Admin', email: 's.martinez@stenovision.org', pass: 'martinezpassword123' },
    { label: 'Developer', email: 'sathiya@stenovision.ai', pass: 'sathiyapassword123' },
  ];

  const clearFeedback = () => {
    setErrorMessage(null);
    setInfoMessage(null);
  };

  const completeSession = (user: SystemUser, token: string) => {
    if (typeof window !== 'undefined') {
      if (rememberMe) {
        localStorage.setItem('stenovision_active_user', JSON.stringify(user));
        localStorage.setItem('stenovision_token', token);
        localStorage.setItem('stenovision_jwt_token', token);
        sessionStorage.removeItem('stenovision_active_user');
        sessionStorage.removeItem('stenovision_token');
      } else {
        sessionStorage.setItem('stenovision_active_user', JSON.stringify(user));
        sessionStorage.setItem('stenovision_token', token);
        localStorage.removeItem('stenovision_active_user');
        localStorage.removeItem('stenovision_token');
        localStorage.removeItem('stenovision_jwt_token');
      }
    }
    onLogin(user, token, rememberMe);
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setIsLoading(true);

    try {
      const cleanId = identifier.trim();
      if (!cleanId || !password) {
        setErrorMessage('Please enter your email address or username and password.');
        setIsLoading(false);
        return;
      }

      try {
        const res = await loginWithCredentials(cleanId, password);

        if (res.requires_2fa && res.challenge_token) {
          setChallengeToken(res.challenge_token);
          setOtpCode('');
          setDevOtpHint(res.dev_otp || null);
          setInfoMessage('Enter the 6-digit Two-Factor Authentication code to finish signing in.');
          setMode('two-factor');
          setIsLoading(false);
          return;
        }

        if (res.access_token) {
          const profile = res.user || (await fetchCurrentUser(res.access_token));
          const activeUser = profile
            ? toSystemUser(profile)
            : allUsers.find((u) => u.email.toLowerCase() === cleanId.toLowerCase()) || {
                id: `USR-${Date.now().toString().slice(-4)}`,
                name: cleanId.split('@')[0],
                email: cleanId,
                role: 'Radiologist / Clinician',
                status: 'Active',
                lastActive: 'Just now',
              };
          completeSession(activeUser, res.access_token);
          setIsLoading(false);
          return;
        }
      } catch (err) {
        if (err instanceof TypeError) {
          // Network unreachable: fallback only for seeded demo personas
          const matchedDemo = DEMO_CREDENTIALS.find(
            (d) => d.email.toLowerCase() === cleanId.toLowerCase() && d.pass === password
          );
          const matchedUser = matchedDemo
            ? allUsers.find((u) => u.email.toLowerCase() === matchedDemo.email.toLowerCase())
            : null;
          if (matchedUser) {
            completeSession(matchedUser, 'demo_clinical_jwt_session');
            setIsLoading(false);
            return;
          }
          setErrorMessage('Authentication service is unreachable. Please try again shortly.');
          setIsLoading(false);
          return;
        }

        const msg = err instanceof Error ? err.message : 'Incorrect email/username or password';
        if (msg.toLowerCase().includes('not verified')) {
          setPendingEmail(cleanId.includes('@') ? cleanId : '');
          setOtpCode('');
          setMode('verify-email');
        }
        setErrorMessage(msg);
        setIsLoading(false);
        return;
      }
    } catch {
      setErrorMessage('Authentication error. Please check your credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    if (regPassword !== confirmPassword) {
      setErrorMessage('Password and Confirm Password do not match.');
      return;
    }
    if (!termsAccepted) {
      setErrorMessage('Please accept the Terms & Conditions to create an account.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await registerAccount({
        full_name: fullName.trim(),
        email: regEmail.trim(),
        username: username.trim() || undefined,
        phone_number: phoneNumber.trim() || undefined,
        password: regPassword,
        confirm_password: confirmPassword,
        terms_accepted: termsAccepted,
      });

      setPendingEmail(res.email);
      setOtpCode('');
      setDevOtpHint(res.dev_otp || null);
      setInfoMessage(res.message);
      setMode('verify-email');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setIsLoading(true);
    try {
      const res = await verifyEmailOtp(pendingEmail.trim(), otpCode.trim());
      if (res.access_token) {
        const profile = res.user || (await fetchCurrentUser(res.access_token));
        if (profile) {
          completeSession(toSystemUser(profile), res.access_token);
          return;
        }
      }
      setInfoMessage('Email verified! You can now sign in.');
      setMode('signin');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    clearFeedback();
    if (!pendingEmail.trim()) {
      setErrorMessage('Enter your email address to resend the verification code.');
      return;
    }
    setIsLoading(true);
    try {
      const res = await resendVerificationOtp(pendingEmail.trim());
      setDevOtpHint(res.dev_otp || null);
      setInfoMessage(res.message);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to resend code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerify2FASubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!challengeToken) {
      setErrorMessage('2FA session expired. Please sign in again.');
      setMode('signin');
      return;
    }
    setIsLoading(true);
    try {
      const res = await verifyTwoFactorOtp(challengeToken, otpCode.trim());
      if (res.access_token) {
        const profile = res.user || (await fetchCurrentUser(res.access_token));
        if (profile) {
          completeSession(toSystemUser(profile), res.access_token);
          return;
        }
      }
      setErrorMessage('Could not complete two-factor verification.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Invalid 2FA code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setIsLoading(true);
    try {
      if (forgotStep === 'request') {
        const res = await requestPasswordReset(forgotEmail.trim());
        setDevOtpHint(res.dev_otp || null);
        setInfoMessage(res.message);
        setOtpCode('');
        setForgotStep('reset');
      } else {
        const res = await confirmPasswordReset(
          forgotEmail.trim(),
          otpCode.trim(),
          resetNewPassword
        );
        setInfoMessage(res.message);
        setIdentifier(forgotEmail.trim());
        setPassword('');
        setForgotStep('request');
        setMode('signin');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleAuthClick = () => {
    clearFeedback();
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (clientId) {
      const redirectUri = encodeURIComponent(window.location.origin);
      window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=token&scope=email%20profile`;
      return;
    }
    setInfoMessage(
      'Google Sign In is optional and requires NEXT_PUBLIC_GOOGLE_CLIENT_ID to be configured on this server. Please sign in or register using your email.'
    );
  };

  return (
    <div className="min-h-screen bg-[#1c1c1c] flex items-center justify-center p-4 sm:p-6 font-sans">
      <div className="w-full max-w-lg bg-white rounded-3xl p-7 sm:p-10 shadow-2xl space-y-6 border border-slate-100">
        {onBackToLanding && (
          <div>
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#A91121] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to StenoVision Overview
            </button>
          </div>
        )}

        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="relative w-64 h-20 mx-auto flex items-center justify-center">
            <Image
              src="/assets/stenovision_heartbeat_ribbon_logo.svg"
              alt="StenoVision Logo"
              width={240}
              height={90}
              unoptimized
              className="object-contain max-h-20 w-auto"
              priority
            />
          </div>
          <p className="text-sm font-medium text-slate-500 tracking-tight">
            Artery Segmentation &amp; Stenosis Detection System
          </p>
        </div>

        {/* Mode Switch Tabs for Sign In / Register */}
        {(mode === 'signin' || mode === 'register') && (
          <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setMode('signin');
              }}
              className={`py-2 rounded-lg transition-all cursor-pointer ${
                mode === 'signin'
                  ? 'bg-white text-[#A91121] shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setMode('register');
              }}
              className={`py-2 rounded-lg transition-all cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-[#A91121] shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Register an Account
            </button>
          </div>
        )}

        {/* Error & Info Banners */}
        {errorMessage && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {infoMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2.5 text-xs text-emerald-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span>{infoMessage}</span>
              {devOtpHint && (
                <div className="font-mono text-[11px] bg-white border border-emerald-200 rounded px-2 py-1 text-emerald-900">
                  Verification Code: <strong>{devOtpHint}</strong>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 1. SIGN IN FORM */}
        {mode === 'signin' && (
          <form onSubmit={handleSignInSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                Email Address or Username
              </label>
              <div className="relative">
                <Mail className="absolute left-4 top-3.5 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter your email address or username"
                  required
                  className="w-full pl-11 pr-4 py-3 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] placeholder:text-slate-400 focus:outline-none focus:border-[#A91121] focus:ring-2 focus:ring-[#A91121]/15 transition-all"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-4 top-3.5 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                  className="w-full pl-11 pr-12 py-3 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] placeholder:text-slate-400 focus:outline-none focus:border-[#A91121] focus:ring-2 focus:ring-[#A91121]/15 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-3.5 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-[#A91121] focus:ring-[#A91121]/20 w-4 h-4"
                />
                <span>Remember Me</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  clearFeedback();
                  setForgotEmail(identifier.includes('@') ? identifier : '');
                  setForgotStep('request');
                  setDevOtpHint(null);
                  setMode('forgot-password');
                }}
                className="font-semibold text-[#A91121] hover:underline cursor-pointer"
              >
                Forgot Password?
              </button>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3.5 bg-[#A91121] hover:bg-[#800D1B] text-white font-semibold rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#A91121]/20 text-sm disabled:opacity-50 group cursor-pointer"
            >
              {isLoading ? (
                <span>Signing In...</span>
              ) : (
                <span className="flex items-center gap-2">
                  Sign In <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleGoogleAuthClick}
              className="w-full py-2.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold rounded-xl border border-slate-200 transition-all flex items-center justify-center gap-2 text-xs cursor-pointer"
            >
              <span className="w-4 h-4 rounded-full bg-slate-100 text-[#A91121] font-bold flex items-center justify-center text-[11px]">
                G
              </span>
              Google Sign In
            </button>

            <div className="text-center text-xs text-slate-500">
              Don&apos;t have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  clearFeedback();
                  setMode('register');
                }}
                className="font-semibold text-[#A91121] hover:underline cursor-pointer"
              >
                Register
              </button>
            </div>

            {/* Subtle Demo Quick-Fill Links */}
            <div className="pt-3 text-center text-xs text-slate-400 border-t border-slate-100">
              <span className="font-medium text-slate-500">Demo Quick-Fill:</span>{' '}
              {DEMO_CREDENTIALS.map((demo, idx) => (
                <React.Fragment key={demo.label}>
                  <button
                    type="button"
                    onClick={() => {
                      setIdentifier(demo.email);
                      setPassword(demo.pass);
                      clearFeedback();
                    }}
                    className="text-slate-500 hover:text-[#A91121] hover:underline transition-colors font-medium cursor-pointer"
                  >
                    {demo.label}
                  </button>
                  {idx < DEMO_CREDENTIALS.length - 1 && <span className="mx-1 text-slate-300">·</span>}
                </React.Fragment>
              ))}
            </div>
          </form>
        )}

        {/* 2. REGISTER AN ACCOUNT FORM */}
        {mode === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                Full Name <span className="text-[#A91121]">*</span>
              </label>
              <div className="relative">
                <UserIcon className="absolute left-3.5 top-3 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  required
                  minLength={2}
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] placeholder:text-slate-400 focus:outline-none focus:border-[#A91121] focus:ring-2 focus:ring-[#A91121]/15 transition-all"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                Email Address <span className="text-[#A91121]">*</span>
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="Enter your email address"
                  required
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] placeholder:text-slate-400 focus:outline-none focus:border-[#A91121] focus:ring-2 focus:ring-[#A91121]/15 transition-all"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                  Username <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <div className="relative">
                  <AtSign className="absolute left-3.5 top-3 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Choose a username"
                    className="w-full pl-10 pr-3 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] placeholder:text-slate-400 focus:outline-none focus:border-[#A91121] focus:ring-2 focus:ring-[#A91121]/15 transition-all"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                  Phone Number <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <div className="relative">
                  <Phone className="absolute left-3.5 top-3 w-4 h-4 text-slate-400 pointer-events-none" />
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="Enter your phone number"
                    className="w-full pl-10 pr-3 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] placeholder:text-slate-400 focus:outline-none focus:border-[#A91121] focus:ring-2 focus:ring-[#A91121]/15 transition-all"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                Password <span className="text-[#A91121]">*</span>
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type={showRegPassword ? 'text' : 'password'}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create a password"
                  required
                  minLength={8}
                  className="w-full pl-10 pr-11 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] placeholder:text-slate-400 focus:outline-none focus:border-[#A91121] focus:ring-2 focus:ring-[#A91121]/15 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowRegPassword(!showRegPassword)}
                  className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title={showRegPassword ? 'Hide password' : 'Show password'}
                >
                  {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {regPassword && (
                <div className="space-y-1 pt-1">
                  <div className="grid grid-cols-4 gap-1">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-1.5 rounded-full transition-colors ${
                          passwordStrength.score >= step
                            ? passwordStrength.barColor
                            : 'bg-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Use 8+ chars, upper/lowercase, numbers &amp; symbols</span>
                    <span className={`font-semibold ${passwordStrength.textColor}`}>
                      {passwordStrength.label}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                Confirm Password <span className="text-[#A91121]">*</span>
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  required
                  minLength={8}
                  className="w-full pl-10 pr-11 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] placeholder:text-slate-400 focus:outline-none focus:border-[#A91121] focus:ring-2 focus:ring-[#A91121]/15 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title={showConfirmPassword ? 'Hide password' : 'Show password'}
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                required
                className="mt-0.5 rounded border-slate-300 text-[#A91121] focus:ring-[#A91121]/20 w-4 h-4"
              />
              <span>
                I agree to the <strong className="text-[#252525]">Terms &amp; Conditions</strong> and clinical data confidentiality policy.
              </span>
            </label>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-[#A91121] hover:bg-[#800D1B] text-white font-semibold rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#A91121]/20 text-sm disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? 'Creating Account...' : 'Sign Up'}
            </button>

            <button
              type="button"
              onClick={handleGoogleAuthClick}
              className="w-full py-2.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold rounded-xl border border-slate-200 transition-all flex items-center justify-center gap-2 text-xs cursor-pointer"
            >
              <span className="w-4 h-4 rounded-full bg-slate-100 text-[#A91121] font-bold flex items-center justify-center text-[11px]">
                G
              </span>
              Google Sign Up
            </button>

            <div className="text-center text-xs text-slate-500">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  clearFeedback();
                  setMode('signin');
                }}
                className="font-semibold text-[#A91121] hover:underline cursor-pointer"
              >
                Sign In
              </button>
            </div>
          </form>
        )}

        {/* 3. EMAIL VERIFICATION (OTP) */}
        {mode === 'verify-email' && (
          <form onSubmit={handleVerifyEmailSubmit} className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#252525]">
              <ShieldCheck className="w-5 h-5 text-[#A91121]" />
              <span>Verify Your Email Address</span>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                Email Address
              </label>
              <input
                type="email"
                value={pendingEmail}
                onChange={(e) => setPendingEmail(e.target.value)}
                placeholder="Enter your email address"
                required
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] focus:outline-none focus:border-[#A91121]"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                6-Digit Verification Code (OTP)
              </label>
              <input
                type="text"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="Enter 6-digit code"
                required
                className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest bg-white border border-[#E2E2E2] rounded-xl text-[#252525] focus:outline-none focus:border-[#A91121]"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-[#A91121] hover:bg-[#800D1B] text-white font-semibold rounded-xl text-sm disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? 'Verifying...' : 'Verify Email & Continue'}
            </button>
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={handleResendOtp}
                className="font-semibold text-[#A91121] hover:underline cursor-pointer"
              >
                Resend Verification Code
              </button>
              <button
                type="button"
                onClick={() => {
                  clearFeedback();
                  setMode('signin');
                }}
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}

        {/* 4. TWO-FACTOR AUTHENTICATION */}
        {mode === 'two-factor' && (
          <form onSubmit={handleVerify2FASubmit} className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#252525]">
              <ShieldCheck className="w-5 h-5 text-[#A91121]" />
              <span>Two-Factor Authentication</span>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                6-Digit 2FA Code
              </label>
              <input
                type="text"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="Enter 6-digit 2FA code"
                required
                className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest bg-white border border-[#E2E2E2] rounded-xl text-[#252525] focus:outline-none focus:border-[#A91121]"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-[#A91121] hover:bg-[#800D1B] text-white font-semibold rounded-xl text-sm disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? 'Verifying 2FA...' : 'Verify & Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setChallengeToken(null);
                setMode('signin');
              }}
              className="w-full text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Cancel &amp; Return to Sign In
            </button>
          </form>
        )}

        {/* 5. FORGOT PASSWORD */}
        {mode === 'forgot-password' && (
          <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#252525]">
              <KeyRound className="w-5 h-5 text-[#A91121]" />
              <span>Reset Password</span>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                Email Address
              </label>
              <input
                type="email"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                placeholder="Enter your email address"
                required
                disabled={forgotStep === 'reset'}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] focus:outline-none focus:border-[#A91121] disabled:bg-slate-50"
              />
            </div>
            {forgotStep === 'reset' && (
              <>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                    Reset Code (OTP)
                  </label>
                  <input
                    type="text"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="Enter 6-digit reset code"
                    required
                    className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest bg-white border border-[#E2E2E2] rounded-xl text-[#252525] focus:outline-none focus:border-[#A91121]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-[#252525] uppercase tracking-wider">
                    New Password
                  </label>
                  <input
                    type="password"
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="Create a new password (8+ chars)"
                    required
                    minLength={8}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E2E2] rounded-xl text-[#252525] focus:outline-none focus:border-[#A91121]"
                  />
                </div>
              </>
            )}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-[#A91121] hover:bg-[#800D1B] text-white font-semibold rounded-xl text-sm disabled:opacity-50 cursor-pointer"
            >
              {isLoading
                ? 'Processing...'
                : forgotStep === 'request'
                ? 'Send Reset Code'
                : 'Update Password'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setForgotStep('request');
                setMode('signin');
              }}
              className="w-full text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Back to Sign In
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
