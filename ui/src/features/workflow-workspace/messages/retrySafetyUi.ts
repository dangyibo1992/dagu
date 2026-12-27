// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'The result is uncertain. Check the latest run before submitting again.':
      'The result is uncertain. Check the latest run before submitting again.',
    'This run cannot be retried. Check the saved inputs and submit a new run for review.':
      'This run cannot be retried. Check the saved inputs and submit a new run for review.',
    'Retry uses the stored workflow. Check completed side effects before repeating failed steps.':
      'Retry uses the stored workflow. Check completed side effects before repeating failed steps.',
    'A new run starts from the beginning. Previously completed actions may run again.':
      'A new run starts from the beginning. Previously completed actions may run again.',
    'The reviewed snapshot is missing or damaged. Start a new run and request approval again.':
      'The reviewed snapshot is missing or damaged. Start a new run and request approval again.',
    'The reviewed snapshot could not be verified. Check storage and refresh before resuming.':
      'The reviewed snapshot could not be verified. Check storage and refresh before resuming.',
    'This run is queued. Check queue capacity before submitting another run.':
      'This run is queued. Check queue capacity before submitting another run.',
    'The decision was saved. Resume the existing run without repeating the decision.':
      'The decision was saved. Resume the existing run without repeating the decision.',
    'Open the waiting step to complete the required review or task.':
      'Open the waiting step to complete the required review or task.',
    'Review the rejection before requesting approval in a new run.':
      'Review the rejection before requesting approval in a new run.',
    'Check the Worker heartbeat and confirm the original process stopped before retrying.':
      'Check the Worker heartbeat and confirm the original process stopped before retrying.',
    'Open the failed step log. Check side effects before retrying the step or its downstream steps.':
      'Open the failed step log. Check side effects before retrying the step or its downstream steps.',
    'Approval steps cannot be marked manually.':
      'Approval steps cannot be marked manually.',
    'This changes the recorded result without executing the step. A successful step may be skipped on retry.':
      'This changes the recorded result without executing the step. A successful step may be skipped on retry.',
    'Check the selected run and refresh before retrying.':
      'Check the selected run and refresh before retrying.',
    'Retry started': 'Retry started',
    'approval and human task steps require a new decision for an edited run':
      'approval and human task steps require a new decision for an edited run',
  },
  'zh-CN': {
    'The result is uncertain. Check the latest run before submitting again.':
      '结果尚未确认。再次提交前，请先核对最新运行记录。',
    'This run cannot be retried. Check the saved inputs and submit a new run for review.':
      '此运行不可重试。请核对已保存的输入，重新发起运行并送审。',
    'Retry uses the stored workflow. Check completed side effects before repeating failed steps.':
      '重试沿用已保存的工作流。请先核对失败步骤已经产生的影响，避免重复操作。',
    'A new run starts from the beginning. Previously completed actions may run again.':
      '新运行从头开始，已完成的操作可能再次执行。',
    'The reviewed snapshot is missing or damaged. Start a new run and request approval again.':
      '送审文件快照缺失或损坏。请发起新运行并重新送审。',
    'The reviewed snapshot could not be verified. Check storage and refresh before resuming.':
      '暂时无法核验送审文件快照。请检查存储并刷新，确认后再恢复。',
    'This run is queued. Check queue capacity before submitting another run.':
      '此运行正在排队。提交其他运行前，请检查队列容量。',
    'The decision was saved. Resume the existing run without repeating the decision.':
      '决定已保存。请恢复本次运行，无需重复提交决定。',
    'Open the waiting step to complete the required review or task.':
      '打开等待中的步骤，完成审批或人工任务。',
    'Review the rejection before requesting approval in a new run.':
      '先核对驳回原因，再发起新运行并送审。',
    'Check the Worker heartbeat and confirm the original process stopped before retrying.':
      '检查 Worker 心跳，确认原进程已停止后再重试。',
    'Open the failed step log. Check side effects before retrying the step or its downstream steps.':
      '打开失败步骤的日志，核对已产生的影响后再重试该步骤或其下游步骤。',
    'Approval steps cannot be marked manually.': '审批步骤不能手动修改状态。',
    'This changes the recorded result without executing the step. A successful step may be skipped on retry.':
      '此操作只修改记录，不执行步骤。标记成功后，重试时可能跳过该步骤。',
    'Check the selected run and refresh before retrying.':
      '请核对所选运行并刷新，再进行重试。',
    'Retry started': '重试已开始',
    'approval and human task steps require a new decision for an edited run':
      '编辑后重新运行时，审批和人工任务需要重新确认。',
  },
  ja: {
    'The result is uncertain. Check the latest run before submitting again.':
      '結果を確認できません。再送信の前に最新の実行履歴を確認してください。',
    'This run cannot be retried. Check the saved inputs and submit a new run for review.':
      'この実行は再試行できません。保存された入力を確認し、新しく実行して承認を依頼してください。',
    'Retry uses the stored workflow. Check completed side effects before repeating failed steps.':
      '保存されたワークフローで再試行します。失敗したステップがすでに行った変更を確認してください。',
    'A new run starts from the beginning. Previously completed actions may run again.':
      '新しい実行は先頭から始まるため、完了済みの処理も繰り返す場合があります。',
    'The reviewed snapshot is missing or damaged. Start a new run and request approval again.':
      '承認対象のスナップショットが見つからないか破損しています。新しい実行で承認を依頼してください。',
    'The reviewed snapshot could not be verified. Check storage and refresh before resuming.':
      '承認対象のスナップショットを検証できません。再開前にストレージを確認し、再読み込みしてください。',
    'This run is queued. Check queue capacity before submitting another run.':
      'この実行は待機中です。別の実行を送信する前にキューの容量を確認してください。',
    'The decision was saved. Resume the existing run without repeating the decision.':
      '決定は保存済みです。再送信せずにこの実行を再開してください。',
    'Open the waiting step to complete the required review or task.':
      '待機中のステップを開き、承認またはタスクを完了してください。',
    'Review the rejection before requesting approval in a new run.':
      '却下理由を確認してから、新しい実行で承認を依頼してください。',
    'Check the Worker heartbeat and confirm the original process stopped before retrying.':
      'ワーカーのハートビートと元のプロセスの停止を確認してから再試行してください。',
    'Open the failed step log. Check side effects before retrying the step or its downstream steps.':
      '失敗したステップのログを開き、変更内容を確認してから、このステップや後続のステップを再試行してください。',
    'Approval steps cannot be marked manually.':
      '承認ステップの状態は手動で変更できません。',
    'This changes the recorded result without executing the step. A successful step may be skipped on retry.':
      'ステップを実行せず記録上の結果を変更します。成功にすると再試行時にスキップされる場合があります。',
    'Check the selected run and refresh before retrying.':
      '選択した実行を確認し、再読み込みしてから再試行してください。',
    'Retry started': '再試行を開始しました',
    'approval and human task steps require a new decision for an edited run':
      '編集後に再実行する場合、承認と手動タスクは再度確認が必要です。',
  },
  de: {
    'The result is uncertain. Check the latest run before submitting again.':
      'Ergebnis unklar. Prüfen Sie den letzten Lauf vor dem erneuten Senden.',
    'This run cannot be retried. Check the saved inputs and submit a new run for review.':
      'Dieser Lauf lässt sich nicht wiederholen. Prüfen Sie die gespeicherten Eingaben und reichen Sie einen neuen Lauf zur Prüfung ein.',
    'Retry uses the stored workflow. Check completed side effects before repeating failed steps.':
      'Der gespeicherte Workflow wird verwendet. Prüfen Sie vor dem erneuten Ausführen fehlgeschlagener Schritte, welche Änderungen bereits erfolgt sind.',
    'A new run starts from the beginning. Previously completed actions may run again.':
      'Ein neuer Lauf beginnt von vorn. Bereits abgeschlossene Aktionen können erneut ausgeführt werden.',
    'The reviewed snapshot is missing or damaged. Start a new run and request approval again.':
      'Der geprüfte Snapshot fehlt oder ist beschädigt. Starten Sie einen neuen Lauf und fordern Sie erneut die Freigabe an.',
    'The reviewed snapshot could not be verified. Check storage and refresh before resuming.':
      'Der geprüfte Snapshot konnte nicht verifiziert werden. Prüfen Sie den Speicher und aktualisieren Sie vor dem Fortsetzen die Ansicht.',
    'This run is queued. Check queue capacity before submitting another run.':
      'Dieser Lauf steht in der Warteschlange. Prüfen Sie deren Kapazität vor dem Start eines weiteren Laufs.',
    'The decision was saved. Resume the existing run without repeating the decision.':
      'Die Entscheidung ist gespeichert. Setzen Sie den Lauf fort, ohne die Entscheidung erneut zu senden.',
    'Open the waiting step to complete the required review or task.':
      'Öffnen Sie den wartenden Schritt und schließen Sie die Prüfung oder Aufgabe ab.',
    'Review the rejection before requesting approval in a new run.':
      'Prüfen Sie die Ablehnung, bevor Sie für einen neuen Lauf die Freigabe anfordern.',
    'Check the Worker heartbeat and confirm the original process stopped before retrying.':
      'Prüfen Sie vor dem erneuten Versuch den Worker-Heartbeat und ob der ursprüngliche Prozess beendet ist.',
    'Open the failed step log. Check side effects before retrying the step or its downstream steps.':
      'Öffnen Sie das Protokoll des fehlgeschlagenen Schritts. Prüfen Sie die Auswirkungen vor dem Wiederholen dieses Schritts oder der Folgeschritte.',
    'Approval steps cannot be marked manually.':
      'Der Status eines Freigabeschritts kann nicht manuell geändert werden.',
    'This changes the recorded result without executing the step. A successful step may be skipped on retry.':
      'Ändert das gespeicherte Ergebnis, ohne den Schritt auszuführen. Erfolgreiche Schritte können beim erneuten Versuch übersprungen werden.',
    'Check the selected run and refresh before retrying.':
      'Prüfen Sie den ausgewählten Lauf und aktualisieren Sie die Ansicht vor dem nächsten Versuch.',
    'Retry started': 'Erneuter Versuch gestartet',
    'approval and human task steps require a new decision for an edited run':
      'Nach einer Änderung müssen Freigaben und manuelle Aufgaben erneut bestätigt werden.',
  },
  fr: {
    'The result is uncertain. Check the latest run before submitting again.':
      'Résultat incertain. Vérifiez la dernière exécution avant de renvoyer la demande.',
    'This run cannot be retried. Check the saved inputs and submit a new run for review.':
      'Nouvel essai impossible. Vérifiez les entrées enregistrées et soumettez une nouvelle exécution à validation.',
    'Retry uses the stored workflow. Check completed side effects before repeating failed steps.':
      'Le nouvel essai utilise le workflow enregistré. Vérifiez les effets déjà produits par les étapes en échec avant de les relancer.',
    'A new run starts from the beginning. Previously completed actions may run again.':
      'Une nouvelle exécution reprend au début. Des actions déjà terminées peuvent se répéter.',
    'The reviewed snapshot is missing or damaged. Start a new run and request approval again.':
      'L’instantané soumis est absent ou endommagé. Lancez une nouvelle exécution et demandez à nouveau une approbation.',
    'The reviewed snapshot could not be verified. Check storage and refresh before resuming.':
      'Impossible de vérifier l’instantané soumis. Vérifiez le stockage et actualisez avant de reprendre.',
    'This run is queued. Check queue capacity before submitting another run.':
      'Exécution en file d’attente. Vérifiez la capacité de la file avant de lancer une autre exécution.',
    'The decision was saved. Resume the existing run without repeating the decision.':
      'La décision est enregistrée. Reprenez l’exécution sans soumettre à nouveau la décision.',
    'Open the waiting step to complete the required review or task.':
      'Ouvrez l’étape en attente pour terminer la validation ou la tâche.',
    'Review the rejection before requesting approval in a new run.':
      'Examinez le refus avant de demander l’approbation d’une nouvelle exécution.',
    'Check the Worker heartbeat and confirm the original process stopped before retrying.':
      'Vérifiez le signal du worker et l’arrêt du processus initial avant de réessayer.',
    'Open the failed step log. Check side effects before retrying the step or its downstream steps.':
      'Ouvrez le journal de l’étape en échec. Vérifiez les effets déjà produits avant de relancer cette étape ou les suivantes.',
    'Approval steps cannot be marked manually.':
      'L’état des étapes d’approbation ne peut pas être modifié manuellement.',
    'This changes the recorded result without executing the step. A successful step may be skipped on retry.':
      'Le résultat enregistré change sans exécuter l’étape. Une étape marquée comme réussie peut être ignorée lors du prochain essai.',
    'Check the selected run and refresh before retrying.':
      'Vérifiez l’exécution sélectionnée et actualisez avant de réessayer.',
    'Retry started': 'Nouvel essai lancé',
    'approval and human task steps require a new decision for an edited run':
      'Après modification, les approbations et les tâches manuelles nécessitent une nouvelle décision.',
  },
});
