// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { AliasMap } from './canvas/paletteModel';

export const APPROVAL_TERMS = new Set([
  '审批',
  '人工审批',
  'approve',
  'approval',
  '承認',
  'approbation',
  'freigabe',
  '审核',
  '审阅',
]);

/**
 * Words that users type for an action that has another name. Each word gives
 * the names of the actions to find. Every name must be in the catalog of the
 * DAG schema: a test checks it.
 */
export const ADD_STEP_ALIASES: AliasMap = {
  bash: ['run'],
  echo: ['run', 'log.write'],
  curl: ['http.request'],
  wget: ['http.request'],
  sleep: ['wait.duration'],
  delay: ['wait.duration'],
  email: ['mail.send'],
  mcp: ['mcp.call'],
  a2a: ['a2a.send', 'a2a.get_task'],
  sql: ['postgres.query', 'sqlite.query', 'clickhouse.query'],
  if: ['router.route', 'decision.evaluate'],
  switch: ['router.route'],
  subworkflow: ['dag.run', 'dag.enqueue'],
  数据库: [
    'postgres.query',
    'sqlite.query',
    'clickhouse.query',
    'postgres.import',
    'sqlite.import',
    'redis.get',
    'redis.set',
  ],
  excel: ['xlsx.read', 'xlsx.write', 'xlsx.append'],
  dag: ['dag.run', 'dag.enqueue'],
  workflow: ['dag.run', 'dag.enqueue'],
  工作流: ['dag.run', 'dag.enqueue'],
  子工作流: ['dag.run', 'dag.enqueue'],
  子流程: ['dag.run', 'dag.enqueue'],
  文件: ['file.read', 'file.write', 'file.copy', 'file.list'],
  命令: ['run', 'exec', 'ssh.run'],
  agent: ['agent.run', 'a2a.send', 'a2a.get_task'],
  kubernetes: ['kubernetes.run', 'k8s.run'],
  k8s: ['k8s.run', 'kubernetes.run'],
  邮件: ['mail.send', 'mail.search', 'mail.organize'],
  ssh: ['ssh.run'],
  http: ['http.request', 'wait.http'],
  脚本: ['run', 'js.run'],
  通知: ['mail.send'],
  日志: ['log.write'],
  条件: ['router.route', 'decision.evaluate'],
  ワークフロー: ['dag.run', 'dag.enqueue'],
  unterworkflow: ['dag.run', 'dag.enqueue'],
  'sous-flux': ['dag.run', 'dag.enqueue'],
  js: ['js.run'],
  ...Object.fromEntries(
    Array.from(APPROVAL_TERMS, (word) => [word, ['human.task']])
  ),
};
