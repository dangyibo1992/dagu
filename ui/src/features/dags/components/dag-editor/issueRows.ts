// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ValidationIssueSeverity, type components } from '@/api/v1/schema';
import type { IssueTranslate } from '@/features/visual-editor/inspector/issues';

type ValidationIssue = components['schemas']['ValidationIssue'];

/** One line of the list of issues. */
export interface IssueRow {
  message: string;
  /** The structured issue of the message, when there is one. */
  issue?: ValidationIssue;
}

const POSITION_PREFIX = /^\[\d+:\d+\]\s*/;

// Translate only known diagnostics at display time. Matching and quick fixes
// use the original message, and names supplied by the user stay verbatim.
const NAMED_MESSAGES: [RegExp, string][] = [
  [
    /^step .+? depends on non-existent step (.+)$/,
    'Depends on the unknown step "{name}".',
  ],
  [/^Unknown field "([^"]*)"\.$/, 'Unknown field "{name}".'],
  [/^Unknown action "([^"]*)"\.$/, 'Unknown action "{name}".'],
  [/^Duplicate step name "([^"]*)"\.$/, 'Duplicate step name "{name}".'],
  [/^Duplicate step ID "([^"]*)"\.$/, 'Duplicate step ID "{name}".'],
  [
    /^Depends on the unknown step "([^"]*)"\.$/,
    'Depends on the unknown step "{name}".',
  ],
  [
    /^The schedule "([^"]*)" is not a cron expression that the editor can read\.$/,
    'The schedule "{name}" is not a cron expression that the editor can read.',
  ],
];

export function issueText(message: string, ts: IssueTranslate): string {
  const text = plain(message);
  const prefix = message.slice(0, message.length - text.length);
  for (const [pattern, key] of NAMED_MESSAGES) {
    const match = pattern.exec(text);
    if (match) return prefix + ts(key, { name: match[1]! });
  }
  const output = /^The step "([^"]*)" has no output "([^"]*)"\.$/.exec(text);
  if (output) {
    return (
      prefix +
      ts('The step "{name}" has no output "{output}".', {
        name: output[1]!,
        output: output[2]!,
      })
    );
  }
  const required = /^([\w.-]+) is required\.$/.exec(text);
  if (required)
    return prefix + ts('{field} is required.', { field: required[1]! });
  switch (text) {
    case 'Action is empty.':
    case 'The step has no action and no command.':
    case 'The step has no id, as the other steps have.':
    case 'id is required when the step declares outputs.':
      return prefix + ts(text);
    default:
      return message;
  }
}

function plain(message: string): string {
  return message.replace(POSITION_PREFIX, '');
}

// Two messages with positions match only at the same position.
function sameText(a: string, b: string): boolean {
  if (POSITION_PREFIX.test(a) && POSITION_PREFIX.test(b)) return a === b;
  return plain(a) === plain(b);
}

function rowsOf(
  severity: ValidationIssueSeverity,
  messages: string[],
  issues: ValidationIssue[]
): IssueRow[] {
  const own = issues.filter((issue) => issue.severity === severity);
  const used = new Set<ValidationIssue>();
  const rows: IssueRow[] = messages.map((message) => {
    const issue = own.find(
      (item) => !used.has(item) && sameText(item.message, message)
    );
    if (issue) used.add(issue);
    return issue ? { message, issue } : { message };
  });
  // An issue that no message says (the client found it) has a row too.
  for (const issue of own) {
    if (!used.has(issue)) rows.push({ message: issue.message, issue });
  }
  return rows;
}

/**
 * The rows of the errors and of the warnings. The messages of the server
 * come first, each with its structured issue when one has the same text;
 * the structured issues that no message says come after them. A notice has
 * no row.
 */
export function issueRows(input: {
  warnings: string[];
  errors: string[];
  issues?: ValidationIssue[];
}): { errors: IssueRow[]; warnings: IssueRow[] } {
  const issues = input.issues ?? [];
  return {
    errors: rowsOf(ValidationIssueSeverity.error, input.errors, issues),
    warnings: rowsOf(ValidationIssueSeverity.warning, input.warnings, issues),
  };
}
