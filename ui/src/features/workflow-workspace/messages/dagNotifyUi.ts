// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Run events': 'Run events',
    'Matching routes per event': 'Matching routes per event',
    'Select at least one event to save.': 'Select at least one event to save.',
    'This override mutes notifications. Reset it to inherit rules.':
      'This override mutes notifications. Reset it to inherit rules.',
    'No route matches failed runs.': 'No route matches failed runs.',
    'DAG now inherits notification rules':
      'DAG now inherits notification rules',
    'No destinations to test': 'No destinations to test',
    'Workflow notifications saved': 'Workflow notifications saved',
    'Some notifications could not be delivered.':
      'Some notifications could not be delivered.',
  },
  'zh-CN': {
    'Run events': '运行事件',
    'Matching routes per event': '各事件匹配的通知路径数',
    'Select at least one event to save.': '至少选择一个事件才能保存。',
    'This override mutes notifications. Reset it to inherit rules.':
      '此配置会关闭通知。如需继承规则，请重置配置。',
    'No route matches failed runs.': '运行失败时没有匹配的通知路径。',
    'DAG now inherits notification rules': '工作流已恢复继承通知规则',
    'No destinations to test': '没有可供测试的目标',
    'Workflow notifications saved': '已保存工作流通知配置',
    'Some notifications could not be delivered.': '部分通知未能送达。',
  },
  ja: {
    'Run events': '実行イベント',
    'Matching routes per event': 'イベントごとに一致するルート数',
    'Select at least one event to save.':
      '保存するにはイベントを 1 つ以上選択してください。',
    'This override mutes notifications. Reset it to inherit rules.':
      '通知は無効です。ルールを継承するには設定をリセットしてください。',
    'No route matches failed runs.':
      '失敗した実行に一致するルートがありません。',
    'DAG now inherits notification rules': '通知ルールの継承を再開しました',
    'No destinations to test': 'テストできる送信先がありません',
    'Workflow notifications saved': 'ワークフローの通知設定を保存しました',
    'Some notifications could not be delivered.':
      '一部の通知を配信できませんでした。',
  },
  de: {
    'Run events': 'Laufereignisse',
    'Matching routes per event': 'Passende Routen pro Ereignis',
    'Select at least one event to save.':
      'Zum Speichern mindestens ein Ereignis auswählen.',
    'This override mutes notifications. Reset it to inherit rules.':
      'Benachrichtigungen sind stummgeschaltet. Zum Übernehmen der Regeln die Einstellung zurücksetzen.',
    'No route matches failed runs.': 'Keine Route für fehlgeschlagene Läufe.',
    'DAG now inherits notification rules':
      'Der Workflow erbt wieder die Benachrichtigungsregeln',
    'No destinations to test': 'Keine Ziele zum Testen',
    'Workflow notifications saved': 'Workflow-Benachrichtigungen gespeichert',
    'Some notifications could not be delivered.':
      'Einige Benachrichtigungen konnten nicht zugestellt werden.',
  },
  fr: {
    'Run events': 'Événements d’exécution',
    'Matching routes per event': 'Règles applicables par événement',
    'Select at least one event to save.':
      'Sélectionnez au moins un événement pour enregistrer.',
    'This override mutes notifications. Reset it to inherit rules.':
      'Les notifications sont désactivées. Réinitialisez pour hériter des règles.',
    'No route matches failed runs.':
      'Aucune règle ne couvre les échecs d’exécution.',
    'DAG now inherits notification rules':
      'Le workflow hérite à nouveau des règles de notification',
    'No destinations to test': 'Aucune destination à tester',
    'Workflow notifications saved': 'Notifications du workflow enregistrées',
    'Some notifications could not be delivered.':
      'Certaines notifications n’ont pas pu être envoyées.',
  },
});
