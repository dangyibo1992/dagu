// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Review environment': 'Review environment',
    'Review paused': 'Review paused',
    'Reviewed files': 'Reviewed files',
    'Not verified': 'Not verified',
    'Files verified': 'Files verified',
    'No snapshot required': 'No snapshot required',
    'Review identifiers': 'Review identifiers',
    'The snapshot is missing or could not be verified. Restore the reviewed files or start a new run for approval.':
      'The snapshot is missing or could not be verified. Restore the reviewed files or start a new run for approval.',
    'Run permission is required to decide this review.':
      'Run permission is required to decide this review.',
    'Decision not confirmed. Reload the run before taking any further action.':
      'Decision not confirmed. Reload the run before taking any further action.',
    'The server still shows this review as pending. Refresh before deciding again.':
      'The server still shows this review as pending. Refresh before deciding again.',
    'The review changed. Check the latest run before taking any further action.':
      'The review changed. Check the latest run before taking any further action.',
  },
  'zh-CN': {
    'Review environment': '运行环境',
    'Review paused': '审批已暂停',
    'Reviewed files': '送审文件',
    'Not verified': '未核验',
    'Files verified': '文件已核验',
    'No snapshot required': '无需快照',
    'Review identifiers': '查看送审标识及摘要',
    'The snapshot is missing or could not be verified. Restore the reviewed files or start a new run for approval.':
      '快照缺失或无法核验。请恢复送审文件，或发起新的运行并重新送审。',
    'Run permission is required to decide this review.':
      '需要运行权限才能处理审批。',
    'Decision not confirmed. Reload the run before taking any further action.':
      '无法确认提交结果。请重新加载运行详情后再操作。',
    'The server still shows this review as pending. Refresh before deciding again.':
      '服务器仍显示待处理。请刷新后再决定是否重新提交。',
    'The review changed. Check the latest run before taking any further action.':
      '审批信息已变化。请核对最新运行状态后再操作。',
  },
  ja: {
    'Review environment': '実行環境',
    'Review paused': '承認を一時停止中',
    'Reviewed files': '審査対象ファイル',
    'Not verified': '未検証',
    'Files verified': '検証済み',
    'No snapshot required': 'スナップショット不要',
    'Review identifiers': '審査 ID とハッシュ',
    'The snapshot is missing or could not be verified. Restore the reviewed files or start a new run for approval.':
      'スナップショットが存在しないか、検証できません。審査対象ファイルを復元するか、新しい実行を承認に回してください。',
    'Run permission is required to decide this review.':
      'この承認を処理するには実行権限が必要です。',
    'Decision not confirmed. Reload the run before taking any further action.':
      '送信結果を確認できません。実行の詳細を再読み込みしてください。',
    'The server still shows this review as pending. Refresh before deciding again.':
      'サーバーではまだ保留中です。再送信の前に更新してください。',
    'The review changed. Check the latest run before taking any further action.':
      '審査内容が変わりました。最新の実行状況を確認してから操作してください。',
  },
  de: {
    'Review environment': 'Laufumgebung',
    'Review paused': 'Prüfung pausiert',
    'Reviewed files': 'Zu prüfende Dateien',
    'Not verified': 'Nicht verifiziert',
    'Files verified': 'Dateien verifiziert',
    'No snapshot required': 'Kein Snapshot nötig',
    'Review identifiers': 'Kennungen und Prüfsummen',
    'The snapshot is missing or could not be verified. Restore the reviewed files or start a new run for approval.':
      'Der Snapshot fehlt oder konnte nicht verifiziert werden. Stellen Sie die eingereichten Dateien wieder her oder starten Sie einen neuen Lauf zur Freigabe.',
    'Run permission is required to decide this review.':
      'Für diese Entscheidung ist die Berechtigung zum Ausführen erforderlich.',
    'Decision not confirmed. Reload the run before taking any further action.':
      'Die Entscheidung wurde nicht bestätigt. Laden Sie den Lauf vor der nächsten Aktion neu.',
    'The server still shows this review as pending. Refresh before deciding again.':
      'Der Server zeigt die Prüfung noch als ausstehend an. Aktualisieren Sie die Ansicht vor einer erneuten Entscheidung.',
    'The review changed. Check the latest run before taking any further action.':
      'Die Prüfung hat sich geändert. Prüfen Sie vor der nächsten Aktion den aktuellen Lauf.',
  },
  fr: {
    'Review environment': 'Environnement d’exécution',
    'Review paused': 'Examen en pause',
    'Reviewed files': 'Fichiers soumis',
    'Not verified': 'Non vérifiés',
    'Files verified': 'Fichiers vérifiés',
    'No snapshot required': 'Aucun instantané requis',
    'Review identifiers': 'Identifiants et empreintes',
    'The snapshot is missing or could not be verified. Restore the reviewed files or start a new run for approval.':
      'L’instantané est absent ou invérifiable. Restaurez les fichiers soumis ou démarrez une nouvelle exécution à approuver.',
    'Run permission is required to decide this review.':
      'Le droit d’exécution est requis pour traiter cette demande.',
    'Decision not confirmed. Reload the run before taking any further action.':
      'La décision n’a pas pu être confirmée. Rechargez l’exécution avant toute autre action.',
    'The server still shows this review as pending. Refresh before deciding again.':
      'La demande est toujours en attente sur le serveur. Actualisez avant de soumettre une nouvelle décision.',
    'The review changed. Check the latest run before taking any further action.':
      'La demande a changé. Consultez l’état actuel de l’exécution avant toute autre action.',
  },
});
