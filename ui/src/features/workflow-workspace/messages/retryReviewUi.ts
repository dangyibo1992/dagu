// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Downstream steps in this run ({count})':
      'Downstream steps in this run ({count})',
    'Edit the YAML, then preview the steps and outputs to reuse before creating a new run.':
      'Edit the YAML, then preview the steps and outputs to reuse before creating a new run.',
    'Step retry started': 'Step retry started',
    'Failed to retry DAG run': 'Failed to retry DAG run',
  },
  'zh-CN': {
    'Downstream steps in this run ({count})': '本次运行的下游步骤（{count}）',
    'Edit the YAML, then preview the steps and outputs to reuse before creating a new run.':
      '编辑 YAML 后，先预览要重新执行的步骤和可复用的输出，再创建新运行。',
    'Step retry started': '已开始重试步骤',
    'Failed to retry DAG run': '工作流运行重试失败',
  },
  ja: {
    'Downstream steps in this run ({count})':
      'この実行の後続ステップ（{count}）',
    'Edit the YAML, then preview the steps and outputs to reuse before creating a new run.':
      'YAML を編集したら、再実行するステップと再利用する出力を確認して、新しい実行を作成します。',
    'Step retry started': 'ステップの再試行を開始しました',
    'Failed to retry DAG run': 'ワークフローの再試行に失敗しました',
  },
  de: {
    'Downstream steps in this run ({count})':
      'Nachfolgende Schritte in diesem Lauf ({count})',
    'Edit the YAML, then preview the steps and outputs to reuse before creating a new run.':
      'Bearbeiten Sie die YAML-Datei und prüfen Sie vor dem neuen Lauf, welche Schritte erneut ausgeführt und welche Ausgaben übernommen werden sollen.',
    'Step retry started': 'Wiederholung des Schritts gestartet',
    'Failed to retry DAG run':
      'Der Workflow konnte nicht erneut ausgeführt werden.',
  },
  fr: {
    'Downstream steps in this run ({count})':
      'Étapes en aval dans cette exécution ({count})',
    'Edit the YAML, then preview the steps and outputs to reuse before creating a new run.':
      'Modifiez le YAML, puis vérifiez les étapes à relancer et les sorties à réutiliser avant de créer une exécution.',
    'Step retry started': 'Relance de l’étape en cours',
    'Failed to retry DAG run': 'Impossible de relancer le workflow',
  },
});
