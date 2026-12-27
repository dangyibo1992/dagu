// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import '@/components/ui/wiki-page-markdown-preview.css';

function relativePath(file: string, href?: string) {
  if (!href || /^[#/?]|:/.test(href)) return;
  const path = file.split('/').slice(0, -1);
  try {
    for (const part of decodeURIComponent(href.split(/[?#]/)[0]!).split('/')) {
      if (part === '..') {
        if (!path.pop()) return;
      } else if (part && part !== '.') path.push(part);
    }
  } catch {
    return;
  }
  return path.join('/');
}

export function SyncMarkdown({
  text,
  path,
  openPath,
}: {
  text: string;
  path: string;
  openPath?: (path: string) => void;
}) {
  return (
    <article className="wiki-page-preview break-words px-5 py-5 sm:px-8">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table>{children}</table>
            </div>
          ),
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, children }) => {
            if (href && /^https?:\/\//i.test(href))
              return (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              );
            const target = relativePath(path, href);
            if (!target || !openPath) return <span>{children}</span>;
            return (
              <button
                type="button"
                className="text-primary underline underline-offset-2"
                title={target}
                onClick={() => openPath(target)}
              >
                {children}
              </button>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </article>
  );
}
