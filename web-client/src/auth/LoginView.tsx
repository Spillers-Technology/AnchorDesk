import { useEffect, useState } from "react";
import {
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Divider,
  Stack,
  TextField,
  Typography,
  Alert,
} from "@mui/material";
import AnchorIcon from "@mui/icons-material/Anchor";
import * as api from "../api/client";

type Step = "credentials" | "mfa" | "enroll";

/** Full-screen login. Drives local + MFA (verify/enroll) + SSO redirects. */
export default function LoginView({ onAuthenticated }: { onAuthenticated: (u: api.AuthUser) => void }) {
  const [staffInvite] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("staff-invite"));
  const [staffProof] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("staff-proof"));
  const [awaitingStaffEmail] = useState(() => new URLSearchParams(window.location.search).get("authError") === "invite-email-required");
  const [opts, setOpts] = useState<api.LoginOptions | null>(null);
  const [step, setStep] = useState<Step>("credentials");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [enroll, setEnroll] = useState<{ qr: string; secret: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // First-run wizard: shown while the backend reports an empty users table.
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [setupDone, setSetupDone] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  useEffect(() => {
    api.getAuthConfig().then(setOpts).catch(() => setOpts({ local: true, oidc: false, saml: false }));
    api.getSetupStatus().then((s) => setSetupNeeded(s.needed)).catch(() => setSetupNeeded(false));
    // Surface an SSO callback error passed back as ?authError=...
    const p = new URLSearchParams(window.location.search);
    const authError = p.get("authError");
    if (authError === "invite-cancelled") setError("Sign-in was cancelled. Reopen your invitation to try again.");
    else if (authError === "cancelled") setError("Sign-in was cancelled. You can start again when ready.");
    else if (authError && authError !== "invite-email-required") setError("Single sign-on failed. Please try again.");
  }, []);

  useEffect(() => {
    if (staffInvite || staffProof) window.history.replaceState({}, "", window.location.pathname + window.location.search);
  }, [staffInvite, staffProof]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof api.ApiError ? safeMsg(e) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitSetup = () =>
    run(async () => {
      if (password !== confirmPassword) throw new Error("Passwords do not match.");
      await api.runFirstRunSetup({ username: username.trim(), password, displayName: displayName.trim() || undefined });
      // Hand off to the normal login (and MFA enrollment) flow with the
      // username kept and passwords cleared.
      setSetupNeeded(false);
      setSetupDone(true);
      setPassword("");
      setConfirmPassword("");
    });

  const submitCredentials = () =>
    run(async () => {
      const res = await api.login(username, password);
      if (res.user) return onAuthenticated(res.user);
      if (res.mfaRequired) return setStep("mfa");
      if (res.enrollmentRequired) {
        const s = await api.setupMfa();
        setEnroll({ qr: s.qr, secret: s.secret });
        setStep("enroll");
      }
    });

  const submitMfa = () =>
    run(async () => {
      const res = await api.verifyMfa(code.trim());
      onAuthenticated(res.user);
    });

  const submitEnroll = () =>
    run(async () => {
      const res = await api.enableMfa(code.trim());
      setRecovery(res.recoveryCodes);
      // Keep the recovery codes on screen; finish when the user acknowledges.
      setEnroll(null);
    });

  if (!opts) {
    return (
      <Centered>
        <CircularProgress />
      </Centered>
    );
  }

  return (
    <Centered>
      <Card sx={{ width: 420, maxWidth: "92vw" }} elevation={6}>
        <CardContent sx={{ p: 4 }}>
          <Stack
            spacing={1.25}
            sx={{
              alignItems: "center",
              mb: 3
            }}>
            <Box sx={{ width: 52, height: 52, borderRadius: 2.5, bgcolor: "primary.main", color: "primary.contrastText", display: "grid", placeItems: "center" }}>
              <AnchorIcon />
            </Box>
            <Typography variant="h5" sx={{ fontWeight: 700, letterSpacing: "-.01em" }}>AnchorDesk</Typography>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>Local-first ticketing</Typography>
          </Stack>
          {awaitingStaffEmail && !staffProof && (
            <Alert severity="info" sx={{ mb: 2 }}>Check the email address that received the invitation. Open the verification link in this browser within 10 minutes.</Alert>
          )}
          {staffInvite && opts.oidc && <Alert severity="info" sx={{ mb: 2 }}>Use the account with the email address that received this staff invitation.</Alert>}
          {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

          {staffProof && opts.oidc ? (
            <Button variant="contained" fullWidth disabled={busy} onClick={() => void run(async () => {
              await api.verifyStaffInvitationEmail(staffProof);
              onAuthenticated((await api.getMe()).user);
            })}>Verify email and join workspace</Button>
          ) : setupNeeded && opts.local ? (
            <Stack spacing={2}>
              <Alert severity="info">
                <strong>Welcome aboard.</strong> No accounts exist yet — create the first administrator
                to finish setting up this AnchorDesk.
              </Alert>
              <TextField label="Admin username" value={username} autoFocus
                onChange={(e) => setUsername(e.target.value)} />
              <TextField label="Display name (optional)" value={displayName}
                onChange={(e) => setDisplayName(e.target.value)} />
              <TextField label="Password (10+ characters)" type="password" value={password}
                onChange={(e) => setPassword(e.target.value)} />
              <TextField label="Confirm password" type="password" value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitSetup()} />
              <Button variant="contained" disabled={busy || !username.trim() || password.length < 10 || !confirmPassword}
                onClick={submitSetup}>
                {busy ? <CircularProgress size={22} /> : "Create admin account"}
              </Button>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Next you'll sign in and enroll MFA, then connect mailboxes and integrations from
                Admin. This screen disappears once any account exists.
              </Typography>
            </Stack>
          ) : recovery ? (
            <Stack spacing={2}>
              <Alert severity="warning">
                Save these recovery codes somewhere safe. Each works once if you lose your authenticator.
                They will not be shown again.
              </Alert>
              <Box sx={{ fontFamily: "monospace", p: 2, bgcolor: "action.hover", borderRadius: 1 }}>
                {recovery.map((c) => <div key={c}>{c}</div>)}
              </Box>
              <Button variant="contained" onClick={() => api.getMe().then((r) => onAuthenticated(r.user))}>
                Continue
              </Button>
            </Stack>
          ) : step === "credentials" ? (
            <Stack spacing={2}>
              {setupDone && (
                <Alert severity="success">
                  Admin account created — sign in below. You'll enroll MFA on first sign-in.
                </Alert>
              )}
              {opts.local && (
                <>
                  <TextField label="Username" value={username} autoFocus
                    onChange={(e) => setUsername(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && submitCredentials()} />
                  <TextField label="Password" type="password" value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && submitCredentials()} />
                  <Button variant="contained" disabled={busy || !username || !password} onClick={submitCredentials}>
                    {busy ? <CircularProgress size={22} /> : "Sign in"}
                  </Button>
                </>
              )}
              {(opts.oidc || opts.saml) && opts.local && <Divider>or</Divider>}
              {opts.oidc && (
                <Button
                  variant="outlined"
                  href={staffInvite ? undefined : "/api/auth/oidc/login"}
                  disabled={busy}
                  onClick={staffInvite ? () => void run(async () => {
                    window.location.assign((await api.startStaffInvitation(staffInvite)).url);
                  }) : undefined}
                >
                  {opts.socialProviders?.length
                    ? `Continue with ${opts.socialProviders.map((p) => p === "google" ? "Google" : "Microsoft").join(" or ")}`
                    : staffInvite ? "Accept invitation with single sign-on" : "Sign in with SSO (OIDC)"}
                </Button>
              )}
              {opts.saml && (
                <Button variant="outlined" href="/api/auth/saml/login">Sign in with SSO (SAML)</Button>
              )}
              {!opts.local && !opts.oidc && !opts.saml && (
                <Alert severity="error">No login methods are enabled. Check server configuration.</Alert>
              )}
            </Stack>
          ) : step === "mfa" ? (
            <Stack spacing={2}>
              <Typography variant="body2">Enter the 6-digit code from your authenticator app (or a recovery code).</Typography>
              <TextField label="Authentication code" value={code} autoFocus
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitMfa()} />
              <Button variant="contained" disabled={busy || !code} onClick={submitMfa}>
                {busy ? <CircularProgress size={22} /> : "Verify"}
              </Button>
            </Stack>
          ) : (
            // enroll
            (<Stack spacing={2}>
              <Alert severity="info">Multi-factor authentication is required. Scan this QR code with an authenticator app, then enter a code to finish.</Alert>
              {enroll && <Box sx={{ textAlign: "center" }}><img src={enroll.qr} alt="TOTP QR code" width={200} height={200} /></Box>}
              {enroll && (
                <Typography variant="caption" sx={{ wordBreak: "break-all" }}>
                  Or enter this secret manually: <code>{enroll.secret}</code>
                </Typography>
              )}
              <TextField label="6-digit code" value={code} autoFocus
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitEnroll()} />
              <Button variant="contained" disabled={busy || !code} onClick={submitEnroll}>
                {busy ? <CircularProgress size={22} /> : "Enable & continue"}
              </Button>
            </Stack>)
          )}
        </CardContent>
      </Card>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", bgcolor: "background.default" }}>
      {children}
    </Box>
  );
}

// Try to surface the server's JSON {error} message rather than the raw envelope.
function safeMsg(e: api.ApiError): string {
  try {
    const parsed = JSON.parse(e.body);
    if (parsed?.error) return parsed.error;
  } catch {
    /* ignore */
  }
  return e.message;
}
