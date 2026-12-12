// These pages submit ordinary HTML forms and work without browser JavaScript.
const upgrade = 'mailto:help@spillerstech.us?subject=AnchorDesk%20workspace%20capacity';
const limits = '<p class="limits">5 managed Flyw8t endpoints · 20 individual staff accounts, including yours</p>';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

function layout(title: string, content: string, signedIn = false): string {
  const logout = signedIn
    ? '<form action="/auth/logout" method="post"><button class="link" type="submit">Sign out</button></form>'
    : '';
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${escapeHtml(title)} · AnchorDesk</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#203136;background:#f4f7f5;font:1rem/1.55 system-ui,sans-serif}
header{background:#143d3a;color:white}header>div,main{max-width:45rem;margin:auto;padding:1rem 1.4rem}
header>div{display:flex;align-items:center;justify-content:space-between}header strong{font-size:1.15rem}
main{padding-top:clamp(2.4rem,9vh,6rem)}section{background:white;border:1px solid #ccd9d2;border-radius:.75rem;padding:clamp(1.25rem,5vw,2.5rem)}
h1{font-size:clamp(1.7rem,4vw,2.5rem);line-height:1.15;letter-spacing:-.035em;margin:0 0 1rem;color:#163d36}
p{max-width:55ch}.limits{border-block:1px solid #dbe5de;padding:1rem 0;margin:1.5rem 0;color:#345546}
a{color:#1b5c48}button,input{font:inherit}label{display:block;font-weight:650}input{display:block;width:100%;margin:.4rem 0 1rem;padding:.65rem;border:1px solid #758a81;border-radius:.3rem}
.action{display:inline-block;border:0;border-radius:.35rem;background:#205d49;color:white;font-weight:650;padding:.65rem 1rem;text-decoration:none;cursor:pointer}
.link{background:none;color:white;border:0;text-decoration:underline;cursor:pointer}a:focus-visible,button:focus-visible,input:focus-visible{outline:3px solid #d99531;outline-offset:3px}
footer{padding:1rem .15rem}footer a{font-size:.92rem}
</style></head><body><header><div><strong>AnchorDesk</strong>${logout}</div></header>
<main><section><h1>${escapeHtml(title)}</h1>${content}</section>
<footer><a href="${upgrade}">Ask Joey about more seats or a dedicated VPS</a></footer></main></body></html>`;
}

export function landingPage(registrationOpen: boolean, providers: readonly string[]): string {
  const enabled = ['google', 'microsoft'].filter(provider => providers.includes(provider));
  const labels = enabled.map(provider => provider === 'google' ? 'Google' : 'Microsoft');
  const options = labels.length ? `<p>You can sign in with ${labels.join(' or ')}.</p>` : '';
  const intro = registrationOpen
    ? '<p>Sign in with the verified email address on your beta invitation. Invite your team and choose who can request an attended screen share from a ticket.</p>'
    : '<p>New workspace registration is currently closed. Existing workspace owners can still sign in.</p>';
  const signIn = enabled.length
    ? '<a class="action" href="/auth/start">Sign in to AnchorDesk</a>'
    : '<p>Sign-in is temporarily unavailable while beta identity sources are configured.</p>';
  return layout('Your helpdesk workspace', intro + limits + options + signIn);
}

export function createWorkspacePage(registrationOpen: boolean): string {
  if (!registrationOpen) return layout('Registration is closed', '<p>New workspaces are paused. You can check back here later.</p>', true);
  return layout('Create your free workspace', '<p>You’ll be the owner and use the first staff seat.</p>' + limits +
    '<form action="/workspaces" method="post"><label for="workspace-name">Workspace name</label><input name="name" id="workspace-name" autocomplete="organization" maxlength="80" required><button class="action" type="submit">Create workspace</button></form>', true);
}

export function capacityPage(): string {
  return layout('The beta is at capacity', '<p>All available workspaces have been claimed. You can check back later or contact Joey for a dedicated deployment.</p>', true);
}

export function workspacePage(name: string, status: string, appUrl?: string): string {
  let action = '<a class="action" href="/workspace">Refresh status</a>';
  let message = 'Your workspace is being prepared. You can leave this page and return after signing in.';
  if (status === 'ready' && appUrl) {
    const url = new URL(appUrl);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      action = `<a class="action" href="${escapeHtml(url.href)}">Open AnchorDesk</a>`;
      message = 'Your helpdesk is ready. Open Staff access to invite your team.';
    }
  } else if (['failed', 'blocked', 'suspended'].includes(status)) {
    message = 'Your workspace is unavailable. Contact Joey for help restoring access.';
  }
  return layout(name, '<p role="status">' + message + '</p>' + limits + action, true);
}
