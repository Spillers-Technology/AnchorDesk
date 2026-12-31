import { useState } from "react";
import {
  IconButton,
  Menu,
  MenuItem,
  Divider,
  ListItemIcon,
  Chip,
  Box,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Stack,
  Alert,
  Avatar,
  FormControlLabel,
  Switch,
} from "@mui/material";
import { useEffect } from "react";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import LogoutIcon from "@mui/icons-material/Logout";
import LockIcon from "@mui/icons-material/Lock";
import SecurityIcon from "@mui/icons-material/Security";
import DrawIcon from "@mui/icons-material/Draw";
import PaletteIcon from "@mui/icons-material/Palette";
import BadgeIcon from "@mui/icons-material/Badge";
import KeyIcon from "@mui/icons-material/Key";
import DeleteIcon from "@mui/icons-material/Delete";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import {
  IconButton as MuiIconButton,
  List,
  ListItem,
  ListItemText,
  MenuItem as SelectItem,
  Tooltip,
} from "@mui/material";
import { useAuth } from "./AuthContext";
import * as api from "../api/client";
import RichTextEditor from "../components/RichTextEditor";
import { PALETTES, THEME_OPTIONS } from "../theme";
import { useThemeMode } from "../theme/AppThemeProvider";

export default function AccountMenu() {
  const { user, logout } = useAuth();
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [mfaOpen, setMfaOpen] = useState(false);
  const [sigOpen, setSigOpen] = useState(false);
  const [tokOpen, setTokOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [portalProfileOpen, setPortalProfileOpen] = useState(false);

  if (!user) return null;
  const close = () => setAnchor(null);

  return (
    <>
      <IconButton color="inherit" onClick={(e) => setAnchor(e.currentTarget)}>
        <AccountCircleIcon />
      </IconButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={close}>
        <Box sx={{ px: 2, py: 1 }}>
          <Typography variant="subtitle2">{user.displayName || user.username}</Typography>
          <Chip size="small" label={user.role === "workspace_owner" ? "Workspace owner" : user.role} sx={{ mt: 0.5 }} />
        </Box>
        <Divider />
        {user.authProvider === "local" && (
          <MenuItem onClick={() => { setPwOpen(true); close(); }}>
            <ListItemIcon><LockIcon fontSize="small" /></ListItemIcon>
            Change password
          </MenuItem>
        )}
        {user.authProvider === "local" && (
          <MenuItem onClick={() => { setMfaOpen(true); close(); }}>
            <ListItemIcon><SecurityIcon fontSize="small" /></ListItemIcon>
            Manage MFA
          </MenuItem>
        )}
        <MenuItem onClick={() => { setSigOpen(true); close(); }}>
          <ListItemIcon><DrawIcon fontSize="small" /></ListItemIcon>
          Email signature
        </MenuItem>
        {!user.hostedWorkspace && <MenuItem onClick={() => { setTokOpen(true); close(); }}>
          <ListItemIcon><KeyIcon fontSize="small" /></ListItemIcon>
          API tokens
        </MenuItem>}
        <MenuItem onClick={() => { setThemeOpen(true); close(); }}>
          <ListItemIcon><PaletteIcon fontSize="small" /></ListItemIcon>
          Appearance
        </MenuItem>
        <MenuItem onClick={() => { setPortalProfileOpen(true); close(); }}>
          <ListItemIcon><BadgeIcon fontSize="small" /></ListItemIcon>
          Portal profile
        </MenuItem>
        <MenuItem onClick={() => { close(); logout(); }}>
          <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon>
          Sign out
        </MenuItem>
        <Divider />
        <Box sx={{ px: 2, py: 0.75 }}>
          <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>
            AnchorDesk v{__APP_VERSION__}
          </Typography>
        </Box>
      </Menu>
      {pwOpen && <ChangePasswordDialog onClose={() => setPwOpen(false)} />}
      {mfaOpen && <ManageMfaDialog onClose={() => setMfaOpen(false)} />}
      {sigOpen && <SignatureDialog onClose={() => setSigOpen(false)} />}
      {tokOpen && <ApiTokensDialog onClose={() => setTokOpen(false)} />}
      {themeOpen && <AppearanceDialog onClose={() => setThemeOpen(false)} />}
      {portalProfileOpen && <PortalProfileDialog onClose={() => setPortalProfileOpen(false)} />}
    </>
  );
}

function PortalProfileDialog({ onClose }: { onClose: () => void }) {
  const [profile, setProfile] = useState<api.PortalProfile | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [publicEmail, setPublicEmail] = useState("");
  const [publicPhone, setPublicPhone] = useState("");
  const [optedIn, setOptedIn] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getMyPortalProfile()
      .then((loaded) => {
        setProfile(loaded);
        setDisplayName(loaded.displayName || "");
        setPublicEmail(loaded.publicEmail || "");
        setPublicPhone(loaded.publicPhone || "");
        setOptedIn(loaded.optedIn);
      })
      .catch((error) => setMessage({ ok: false, text: errText(error) }));
  }, []);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const saved = await api.setMyPortalProfile({
        displayName: displayName.trim() || null,
        publicEmail: publicEmail.trim() || null,
        publicPhone: publicPhone.trim() || null,
        optedIn,
      });
      setProfile(saved);
      setMessage({ ok: true, text: "Portal profile saved." });
    } catch (error) {
      setMessage({ ok: false, text: errText(error) });
    } finally {
      setBusy(false);
    }
  };

  const uploadAvatar = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const saved = await api.uploadMyPortalProfileAvatar(file);
      setProfile(saved);
      setMessage({ ok: true, text: "Portal avatar uploaded." });
    } catch (error) {
      setMessage({ ok: false, text: errText(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Portal profile</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {message && <Alert severity={message.ok ? "success" : "error"}>{message.text}</Alert>}
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            Share these details only when you opt in and your administrator enables named technician identities.
            Your shared photo also appears in the staff assignee picker. Your sign-in email is never published automatically.
          </Typography>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
            <Avatar src={profile?.avatarUrl || undefined} sx={{ width: 48, height: 48 }} />
            <Button component="label" variant="outlined" disabled={busy} sx={{ minHeight: 44 }}>
              Upload avatar
              <input hidden type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={uploadAvatar} />
            </Button>
          </Stack>
          <FormControlLabel
            control={<Switch checked={optedIn} onChange={(event) => setOptedIn(event.target.checked)} />}
            label="Show my name and avatar to portal customers"
            sx={{ alignItems: "flex-start", ml: 0 }}
          />
          <TextField label="Display name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} slotProps={{ htmlInput: { maxLength: 150 } }} fullWidth />
          <TextField label="Public email" type="email" value={publicEmail} onChange={(event) => setPublicEmail(event.target.value)} slotProps={{ htmlInput: { maxLength: 255 } }} fullWidth />
          <TextField label="Public phone" value={publicPhone} onChange={(event) => setPublicPhone(event.target.value)} slotProps={{ htmlInput: { maxLength: 50 } }} fullWidth />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" disabled={busy || !profile} onClick={save}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

function AppearanceDialog({ onClose }: { onClose: () => void }) {
  const { themeId, setThemeId } = useThemeMode();

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Appearance</DialogTitle>
      <DialogContent>
        <Typography
          variant="body2"
          sx={{
            color: "text.secondary",
            mb: 2
          }}>
          Choose a palette for your AnchorDesk workspace. Your choice follows your account.
        </Typography>
        <Stack spacing={1}>
          {THEME_OPTIONS.map((option) => {
            const palette = PALETTES[option.id];
            const selected = option.id === themeId;
            return (
              <Button
                key={option.id}
                variant={selected ? "contained" : "outlined"}
                onClick={() => setThemeId(option.id)}
                aria-pressed={selected}
                sx={{ justifyContent: "flex-start", gap: 1.5, py: 1.25 }}
              >
                <Box
                  aria-hidden
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "repeat(2, 12px)",
                    gap: "2px",
                    p: "3px",
                    borderRadius: 1,
                    bgcolor: palette.bgDefault,
                    border: `1px solid ${palette.divider}`,
                  }}
                >
                  {[palette.primary, palette.secondary, palette.success, palette.warning].map((color) => (
                    <Box key={color} sx={{ width: 12, height: 12, borderRadius: "50%", bgcolor: color }} />
                  ))}
                </Box>
                <Box sx={{ textAlign: "left" }}>
                  <Typography component="span" variant="body2" sx={{
                    fontWeight: 700
                  }}>{option.label}</Typography>
                  <Typography component="span" variant="caption" sx={{ display: "block", opacity: 0.75 }}>
                    {option.mode === "dark" ? "Dark palette" : "Light palette"}
                  </Typography>
                </Box>
              </Button>
            );
          })}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Done</Button></DialogActions>
    </Dialog>
  );
}

function ApiTokensDialog({ onClose }: { onClose: () => void }) {
  const [tokens, setTokens] = useState<api.ApiToken[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("never");
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const reload = () =>
    api.listApiTokens().then((t) => { setTokens(t); setLoaded(true); }).catch(() => setLoaded(true));

  useEffect(() => { reload(); }, []);

  const create = async () => {
    setMsg(null);
    try {
      const days = expiry === "never" ? undefined : Number(expiry);
      const r = await api.createApiToken(name.trim(), days);
      setCreated(r.secret);
      setCopied(false);
      setName("");
      reload();
    } catch (e) { setMsg(errText(e)); }
  };

  const revoke = async (id: number) => {
    setMsg(null);
    try { await api.revokeApiToken(id); reload(); }
    catch (e) { setMsg(errText(e)); }
  };

  const copy = async () => {
    if (!created) return;
    try { await navigator.clipboard.writeText(created); setCopied(true); } catch { /* clipboard blocked */ }
  };

  const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString() : null);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>API tokens</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {msg && <Alert severity="error">{msg}</Alert>}
          <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>
            Personal access tokens authenticate programmatic clients (e.g. the MCP voice agent) as
            you. Actions are logged under your account. Send the token as{" "}
            <code>Authorization: Bearer &lt;token&gt;</code>. Treat it like a password.
          </Typography>

          {created && (
            <Alert
              severity="success"
              action={
                <Tooltip title={copied ? "Copied" : "Copy"}>
                  <MuiIconButton color="inherit" size="small" onClick={copy}>
                    <ContentCopyIcon fontSize="small" />
                  </MuiIconButton>
                </Tooltip>
              }
            >
              Copy your new token now — it won't be shown again:
              <Box sx={{ fontFamily: "monospace", mt: 1, wordBreak: "break-all" }}>{created}</Box>
            </Alert>
          )}

          <Stack direction="row" spacing={1} sx={{
            alignItems: "flex-start"
          }}>
            <TextField
              label="Token name"
              size="small"
              fullWidth
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Voice agent"
            />
            <TextField
              label="Expires"
              size="small"
              select
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              sx={{ minWidth: 120 }}
            >
              <SelectItem value="never">Never</SelectItem>
              <SelectItem value="30">30 days</SelectItem>
              <SelectItem value="90">90 days</SelectItem>
              <SelectItem value="365">1 year</SelectItem>
            </TextField>
            <Button variant="contained" disabled={!name.trim()} onClick={create} sx={{ mt: 0.25 }}>
              Create
            </Button>
          </Stack>

          {loaded && tokens.length === 0 && (
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>No tokens yet.</Typography>
          )}
          {tokens.length > 0 && (
            <List dense disablePadding>
              {tokens.map((t) => {
                const expired = !!t.expiresAt && new Date(t.expiresAt).getTime() < Date.now();
                const inactive = !!t.revokedAt || expired;
                return (
                  <ListItem
                    key={t.id}
                    divider
                    secondaryAction={
                      !t.revokedAt && (
                        <Tooltip title="Revoke">
                          <MuiIconButton edge="end" color="error" size="small" onClick={() => revoke(t.id)}>
                            <DeleteIcon fontSize="small" />
                          </MuiIconButton>
                        </Tooltip>
                      )
                    }
                  >
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} sx={{
                          alignItems: "center"
                        }}>
                          <span style={{ opacity: inactive ? 0.5 : 1 }}>{t.name}</span>
                          <code style={{ fontSize: 12, opacity: 0.7 }}>{t.prefix}…</code>
                          {t.revokedAt && <Chip size="small" color="default" label="revoked" />}
                          {expired && !t.revokedAt && <Chip size="small" color="warning" label="expired" />}
                        </Stack>
                      }
                      secondary={
                        [
                          t.lastUsedAt ? `Last used ${fmt(t.lastUsedAt)}` : "Never used",
                          t.expiresAt ? `Expires ${fmt(t.expiresAt)}` : null,
                        ].filter(Boolean).join(" · ")
                      }
                    />
                  </ListItem>
                );
              })}
            </List>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async () => {
    setMsg(null);
    try {
      await api.changeOwnPassword(current, next);
      setMsg({ ok: true, text: "Password changed." });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Change password</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {msg && <Alert severity={msg.ok ? "success" : "error"}>{msg.text}</Alert>}
          <TextField label="Current password" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          <TextField label="New password (min 10 chars)" type="password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" disabled={!current || next.length < 10} onClick={submit}>Update</Button>
      </DialogActions>
    </Dialog>
  );
}

function ManageMfaDialog({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const [enroll, setEnroll] = useState<{ qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const begin = async () => {
    setMsg(null);
    try {
      const s = await api.setupMfa();
      setEnroll({ qr: s.qr, secret: s.secret });
    } catch (e) { setMsg(errText(e)); }
  };
  const finish = async () => {
    setMsg(null);
    try {
      const r = await api.enableMfa(code.trim());
      setRecovery(r.recoveryCodes);
      setEnroll(null);
    } catch (e) { setMsg(errText(e)); }
  };
  const disable = async () => {
    setMsg(null);
    try { await api.disableMfa(); setMsg("MFA disabled."); }
    catch (e) { setMsg(errText(e)); }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Multi-factor authentication</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {msg && <Alert severity="info">{msg}</Alert>}
          {recovery ? (
            <>
              <Alert severity="warning">Save these one-time recovery codes. They won't be shown again.</Alert>
              <Box sx={{ fontFamily: "monospace", p: 2, bgcolor: "action.hover", borderRadius: 1 }}>
                {recovery.map((c) => <div key={c}>{c}</div>)}
              </Box>
            </>
          ) : enroll ? (
            <>
              <Box sx={{ textAlign: "center" }}><img src={enroll.qr} alt="TOTP QR" width={180} height={180} /></Box>
              <Typography variant="caption" sx={{ wordBreak: "break-all" }}>Secret: <code>{enroll.secret}</code></Typography>
              <TextField label="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} />
              <Button variant="contained" disabled={!code} onClick={finish}>Enable</Button>
            </>
          ) : (
            <>
              <Typography variant="body2">
                Add an authenticator app for {user?.username}. Re-enrolling replaces any existing setup.
              </Typography>
              <Button variant="contained" onClick={begin}>Set up authenticator</Button>
              <Button color="error" onClick={disable}>Disable MFA</Button>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

function SignatureDialog({ onClose }: { onClose: () => void }) {
  const [html, setHtml] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.getMySignature().then((s) => { setHtml(s.signatureHtml || ""); setLoaded(true); }).catch(() => setLoaded(true));
  }, []);

  const save = async () => {
    setMsg(null);
    try {
      await api.setMySignature(html);
      setMsg({ ok: true, text: "Signature saved." });
    } catch (e) { setMsg({ ok: false, text: errText(e) }); }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Email signature</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {msg && <Alert severity={msg.ok ? "success" : "error"}>{msg.text}</Alert>}
          <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>
            Appended to outbound ticket emails when "Signature" is checked in the composer.
          </Typography>
          {loaded && <RichTextEditor value={html} onChange={setHtml} />}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" onClick={save}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

function errText(e: unknown): string {
  if (e instanceof api.ApiError) {
    try { const p = JSON.parse(e.body); if (p?.error) return p.error; } catch { /* ignore */ }
  }
  return (e as Error).message;
}
