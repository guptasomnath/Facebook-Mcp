/**
 * Server-rendered HTML for the admin pages. Plain template strings — no frontend build step.
 * ALWAYS pass dynamic values through esc() to prevent HTML injection.
 */
import { env } from '../../config/env.js';
import type { FbConnection, Page, PublishJob } from '../../db/types.js';

function esc(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDate(date: Date | null): string {
  return date ? date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} · Facebook Page MCP</title>
  <style>
    :root { color-scheme: light dark; --border: #8884; --muted: #888; --accent: #1877f2; }
    * { box-sizing: border-box; }
    body { font: 15px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 1040px; padding: 24px 20px 64px; }
    header { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 1px solid var(--border); padding-bottom: 12px; margin-bottom: 8px; }
    h1 { font-size: 20px; margin: 0; }
    h2 { font-size: 16px; margin: 32px 0 8px; }
    p.muted, span.muted, td.muted { color: var(--muted); }
    table { border-collapse: collapse; width: 100%; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    th { font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); font-weight: 600; }
    form { display: inline; margin: 0; }
    button, .button { font: inherit; font-size: 13px; padding: 5px 12px; border-radius: 6px; border: 1px solid var(--border); background: transparent; color: inherit; cursor: pointer; text-decoration: none; display: inline-block; }
    .button.primary { background: var(--accent); border-color: var(--accent); color: #fff; padding: 9px 18px; font-size: 15px; }
    .badge { font-size: 12px; padding: 2px 8px; border-radius: 999px; border: 1px solid currentColor; white-space: nowrap; }
    .ok { color: #1a8f3c; } .warn { color: #c77700; } .bad { color: #d93025; }
    code, pre { font: 13px ui-monospace, monospace; background: #8881; border-radius: 4px; padding: 1px 5px; }
    pre { padding: 12px; overflow-x: auto; }
    .center { text-align: center; padding-top: 80px; }
  </style>
</head>
<body>${body}</body>
</html>`;
}

export function renderLoginPage(): string {
  return layout(
    'Admin login',
    `<div class="center">
      <h1>Facebook Page MCP</h1>
      <p class="muted">Log in with Facebook to connect your Pages and Instagram accounts.</p>
      <p><a class="button primary" href="/auth/facebook/start">Continue with Facebook</a></p>
    </div>`,
  );
}

export function renderMessagePage(title: string, message: string): string {
  return layout(
    title,
    `<div class="center">
      <h1>${esc(title)}</h1>
      <p>${esc(message)}</p>
      <p><a class="button" href="/admin">Back</a></p>
    </div>`,
  );
}

interface DashboardData {
  adminId: string;
  connections: (FbConnection & { missingScopes: string[] })[];
  pages: Page[];
  recentJobs: PublishJob[];
}

export function renderDashboard(data: DashboardData): string {
  return layout(
    'Admin',
    `<header>
      <h1>Facebook Page MCP</h1>
      <div>
        <span class="muted">Admin ${esc(data.adminId)}</span>
        <a class="button" href="/auth/facebook/start">Reconnect / refresh pages</a>
        <form method="post" action="/admin/logout"><button>Log out</button></form>
      </div>
    </header>
    ${renderConnections(data.connections)}
    ${renderPages(data.pages)}
    ${renderJobs(data.recentJobs, data.pages)}
    ${renderMcpHelp()}`,
  );
}

function renderConnections(connections: DashboardData['connections']): string {
  const rows = connections
    .map((c) => {
      const status =
        c.status === 'active'
          ? '<span class="badge ok">Active</span>'
          : '<span class="badge bad">Needs re-login</span>';
      const missing = c.missingScopes.length
        ? `<div class="warn">Missing permissions: ${esc(c.missingScopes.join(', '))}</div>`
        : '';
      return `<tr>
        <td>${esc(c.name)}<div class="muted">${esc(c.fbUserId)}</div>${missing}</td>
        <td>${status}</td>
        <td>${formatDate(c.tokenExpiresAt)}</td>
        <td>${formatDate(c.updatedAt)}</td>
      </tr>`;
    })
    .join('');

  return `<h2>Facebook connections</h2>
    <p class="muted">Page tokens keep working after the user token expires. Reconnect when a connection needs re-login or to pick up new pages.</p>
    <table>
      <tr><th>Admin</th><th>Status</th><th>User token expires</th><th>Last login</th></tr>
      ${rows || '<tr><td colspan="4" class="muted">No connections yet.</td></tr>'}
    </table>`;
}

function renderPages(pages: Page[]): string {
  const rows = pages
    .map((page) => {
      const instagram = page.igUserId
        ? `@${esc(page.igUsername ?? page.igUserId)}`
        : '<span class="muted">Not linked</span>';
      const aiAccess = page.aiEnabled
        ? `<span class="badge ok">Enabled</span>
           <form method="post" action="/admin/pages/${page.id}/disable"><button>Disable</button></form>`
        : `<span class="badge warn">Disabled</span>
           <form method="post" action="/admin/pages/${page.id}/enable"><button>Enable</button></form>`;
      const isDefault = page.isDefault
        ? '<span class="badge ok">Default</span>'
        : `<form method="post" action="/admin/pages/${page.id}/default"><button>Make default</button></form>`;

      return `<tr>
        <td>${esc(page.name)}<div class="muted">${esc(page.fbPageId)}</div></td>
        <td>${instagram}</td>
        <td>${aiAccess}</td>
        <td>${isDefault}</td>
      </tr>`;
    })
    .join('');

  return `<h2>Pages</h2>
    <p class="muted">The AI can only see and post to pages that are enabled. The default page is used when the AI does not name one.</p>
    <table>
      <tr><th>Page</th><th>Instagram</th><th>AI access</th><th>Default</th></tr>
      ${rows || '<tr><td colspan="4" class="muted">No pages found. Make sure you manage at least one Facebook Page and granted access during login.</td></tr>'}
    </table>`;
}

function renderJobs(jobs: PublishJob[], pages: Page[]): string {
  const pageNames = new Map(pages.map((p) => [p.fbPageId, p.name]));
  const statusClass: Record<PublishJob['status'], string> = {
    published: 'ok',
    scheduled: 'ok',
    processing: 'warn',
    pending: 'warn',
    failed: 'bad',
  };

  const rows = jobs
    .map((job) => {
      const result = job.permalink
        ? `<a href="${esc(job.permalink)}" target="_blank" rel="noopener">View post</a>`
        : `<span class="bad">${esc(job.error ?? '')}</span>`;
      return `<tr>
        <td>${formatDate(job.createdAt)}</td>
        <td>${esc(pageNames.get(job.fbPageId) ?? job.fbPageId)}</td>
        <td>${esc(job.platform)} · ${esc(job.postType)}</td>
        <td><span class="badge ${statusClass[job.status]}">${esc(job.status)}</span></td>
        <td>${result}</td>
      </tr>`;
    })
    .join('');

  return `<h2>Recent publishes</h2>
    <table>
      <tr><th>When</th><th>Page</th><th>Type</th><th>Status</th><th>Result</th></tr>
      ${rows || '<tr><td colspan="5" class="muted">Nothing published yet.</td></tr>'}
    </table>`;
}

function renderMcpHelp(): string {
  const endpoint = `${env.PUBLIC_BASE_URL}/mcp`;
  return `<h2>Connect an AI tool</h2>
    <p>MCP endpoint (Streamable HTTP): <code>${esc(endpoint)}</code><br>
    Send the header <code>Authorization: Bearer &lt;MCP_API_KEY from .env&gt;</code>.</p>
    <pre>claude mcp add --transport http facebook ${esc(endpoint)} --header "Authorization: Bearer YOUR_MCP_API_KEY"</pre>
    <p><strong>ChatGPT</strong> can't send headers: use the URL <code>${esc(endpoint)}/&lt;MCP_API_KEY&gt;</code>
    with authentication set to "No authentication". Anyone who has this URL can post to your pages.</p>`;
}
