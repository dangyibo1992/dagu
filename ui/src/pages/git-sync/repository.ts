// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

// Mirrors the common clone URL forms for form feedback. The server
// validates every change independently, including ambiguous addresses.
export function credentialOrigin(repository: string): string | undefined {
  const raw = repository.trim();
  if (!raw || /^(?:[A-Za-z]:[\\/]|[\\/])/.test(raw)) return undefined;
  let endpoint = raw;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    const scp = /^([^@/:\s]+)@([^:/\s]+):(.+)$/.exec(raw);
    endpoint =
      scp && (scp[1] === 'git' || !/^\d*\//.test(scp[3] ?? ''))
        ? 'ssh://' + scp[2]
        : 'https://' + raw;
  }
  try {
    const { protocol, hostname, port } = new URL(endpoint);
    if (!hostname) return undefined;
    // URL strips the standard HTTP(S) ports but leaves the SSH port.
    const suffix = protocol === 'ssh:' && port === '22' ? '' : port;
    return protocol + '//' + hostname.toLowerCase() + ':' + suffix;
  } catch {
    return undefined;
  }
}

/** The hosts whose repositories have a web page at https://host/path. */
const WEB_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org']);

/** How the page names a repository. */
interface RepositoryLabel {
  /** Host and path, without scheme, credentials or ".git". */
  name: string;
  /** The repository's web page, when its URL names one. */
  href?: string;
}

function trimRepoPath(path: string): string {
  return path
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+/, '');
}

function webPage(host: string, path: string): string | undefined {
  return WEB_HOSTS.has(host.toLowerCase())
    ? `https://${host}/${path}`
    : undefined;
}

/**
 * Removes credentials from text that may be shown to a user, such as a
 * repository URL or a Git error. The server redacts these too; this keeps
 * older servers and cached responses from exposing them in the page.
 */
export function redactGitText(text: string): string {
  return text
    .replace(/\b([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^\s"'<>]*@)/g, '$1REDACTED@')
    .replace(/\b([^\s:/@]+:[^\s/@]+)@([^\s/@]+)/g, 'REDACTED@$2')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 REDACTED')
    .replace(
      /\b((?:access[_-]?token|token|password|passwd|secret|api[_-]?key|authorization)\s*[:=]\s*)(?:(?:Bearer|Basic)\s+)?[^\s,;'"&]+/gi,
      '$1REDACTED'
    )
    .replace(
      /\b(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|glpat-[A-Za-z0-9_-]{10,})\b/g,
      'REDACTED'
    );
}

/**
 * Names a repository URL for reading: github.com/acme/dags for
 * https://github.com/acme/dags.git or git@github.com:acme/dags.git.
 */
export function repositoryLabel(url: string): RepositoryLabel {
  const trimmed = url.trim();
  // The scp form of SSH: [user@]host:path.
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(.+)$/.exec(trimmed);
  if (scp && !/^[a-z][\w+.-]*:\/\//i.test(trimmed)) {
    const host = scp[1] ?? '';
    const path = trimRepoPath(scp[2] ?? '');
    return { name: `${host}/${path}`, href: webPage(host, path) };
  }
  try {
    const parsed = new URL(trimmed);
    const path = trimRepoPath(decodeURIComponent(parsed.pathname));
    if (parsed.protocol === 'file:') {
      return { name: `/${path}` };
    }
    const name = parsed.host ? `${parsed.host}/${path}` : path;
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { name, href: `${parsed.protocol}//${parsed.host}/${path}` };
    }
    return { name, href: webPage(parsed.hostname, path) };
  } catch {
    return { name: redactGitText(trimmed) };
  }
}
