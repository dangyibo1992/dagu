// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Review inputs': 'Review inputs',
    'Enter {field}': 'Enter {field}',
    'Approving saves this decision and allows the workflow to continue.':
      'Approving saves this decision and allows the workflow to continue.',
    'Retry runs this step again for a new review.':
      'Retry runs this step again for a new review.',
    'Rejecting this step rejects the run.':
      'Rejecting this step rejects the run.',
    'Retry resume': 'Retry resume',
    'Resuming...': 'Resuming...',
    'Retrying resumes the run without submitting the approval again.':
      'Retrying resumes the run without submitting the approval again.',
    'Run permission is required to resume.':
      'Run permission is required to resume.',
    'Failed to resume DAG-run': 'Failed to resume DAG-run',
    'Failed to approve step': 'Failed to approve step',
    'Failed to retry step': 'Failed to retry step',
    'DAG run rejected': 'DAG run rejected',
    'Failed to reject DAG run': 'Failed to reject DAG run',
    'Network request failed': 'Network request failed',
    'Submitting decision…': 'Submitting decision…',
  },
  'zh-CN': {
    'Review inputs': '审批输入',
    'Enter {field}': '填写 {field}',
    'Approving saves this decision and allows the workflow to continue.':
      '批准后将保存决定，工作流可以继续执行。',
    'Retry runs this step again for a new review.':
      '重试会重新执行此步骤，并再次送审。',
    'Rejecting this step rejects the run.': '拒绝此步骤将拒绝本次运行。',
    'Retry resume': '重试恢复运行',
    'Resuming...': '正在恢复…',
    'Retrying resumes the run without submitting the approval again.':
      '恢复运行时无需重复提交审批。',
    'Run permission is required to resume.': '需要运行权限才能恢复。',
    'Failed to resume DAG-run': '恢复运行失败',
    'Failed to approve step': '批准步骤失败',
    'Failed to retry step': '重试步骤失败',
    'DAG run rejected': '已拒绝本次运行',
    'Failed to reject DAG run': '拒绝运行失败',
    'Network request failed': '网络请求失败',
    'Submitting decision…': '正在提交决定…',
  },
  ja: {
    'Review inputs': '承認の入力項目',
    'Enter {field}': '{field} を入力',
    'Approving saves this decision and allows the workflow to continue.':
      '承認を保存し、ワークフローの続行を許可します。',
    'Retry runs this step again for a new review.':
      'ステップを再実行し、再度承認を求めます。',
    'Rejecting this step rejects the run.':
      'このステップを拒否すると、実行全体が拒否されます。',
    'Retry resume': '再開を再試行',
    'Resuming...': '再開中…',
    'Retrying resumes the run without submitting the approval again.':
      '承認を再送信せずに実行を再開します。',
    'Run permission is required to resume.': '再開するには実行権限が必要です。',
    'Failed to resume DAG-run': '実行を再開できませんでした',
    'Failed to approve step': 'ステップを承認できませんでした',
    'Failed to retry step': 'ステップを再試行できませんでした',
    'DAG run rejected': '実行を拒否しました',
    'Failed to reject DAG run': '実行を拒否できませんでした',
    'Network request failed': 'ネットワーク要求に失敗しました',
    'Submitting decision…': '送信中…',
  },
  de: {
    'Review inputs': 'Eingaben zur Prüfung',
    'Enter {field}': '{field} eingeben',
    'Approving saves this decision and allows the workflow to continue.':
      'Die Freigabe wird gespeichert und der Workflow kann fortgesetzt werden.',
    'Retry runs this step again for a new review.':
      'Dieser Schritt wird erneut ausgeführt und zur Prüfung vorgelegt.',
    'Rejecting this step rejects the run.':
      'Die Ablehnung dieses Schritts lehnt den gesamten Lauf ab.',
    'Retry resume': 'Fortsetzen erneut versuchen',
    'Resuming...': 'Wird fortgesetzt…',
    'Retrying resumes the run without submitting the approval again.':
      'Der Lauf wird ohne erneute Freigabe fortgesetzt.',
    'Run permission is required to resume.':
      'Zum Fortsetzen ist die Ausführungsberechtigung erforderlich.',
    'Failed to resume DAG-run': 'Fortsetzen fehlgeschlagen',
    'Failed to approve step': 'Freigabe fehlgeschlagen',
    'Failed to retry step': 'Erneuter Versuch fehlgeschlagen',
    'DAG run rejected': 'Lauf abgelehnt',
    'Failed to reject DAG run': 'Ablehnung des Laufs fehlgeschlagen',
    'Network request failed': 'Netzwerkanfrage fehlgeschlagen',
    'Submitting decision…': 'Wird übermittelt…',
  },
  fr: {
    'Review inputs': 'Champs de validation',
    'Enter {field}': 'Saisir {field}',
    'Approving saves this decision and allows the workflow to continue.':
      'La décision sera enregistrée et le workflow pourra continuer.',
    'Retry runs this step again for a new review.':
      'Cette étape sera réexécutée et soumise à une nouvelle validation.',
    'Rejecting this step rejects the run.':
      'Le rejet de cette étape entraîne le rejet de l’exécution.',
    'Retry resume': 'Réessayer la reprise',
    'Resuming...': 'Reprise en cours…',
    'Retrying resumes the run without submitting the approval again.':
      'La reprise ne soumet pas de nouveau la validation.',
    'Run permission is required to resume.':
      'La reprise nécessite le droit d’exécution.',
    'Failed to resume DAG-run': 'Échec de la reprise',
    'Failed to approve step': 'Échec de l’approbation',
    'Failed to retry step': 'Échec de la nouvelle tentative',
    'DAG run rejected': 'Exécution rejetée',
    'Failed to reject DAG run': 'Échec du rejet de l’exécution',
    'Network request failed': 'Échec de la requête réseau',
    'Submitting decision…': 'Envoi en cours…',
  },
});
