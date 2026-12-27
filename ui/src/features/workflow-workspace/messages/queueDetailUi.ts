// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Search loaded runs by workflow or run ID':
      'Search loaded runs by workflow or run ID',
    'Select matching runs': 'Select matching runs',
    '{matches} matches in {loaded} loaded':
      '{matches} matches in {loaded} loaded',
    'No matches in loaded runs': 'No matches in loaded runs',
    '{count} read-only': '{count} read-only',
    'Waiting for {duration}': 'Waiting for {duration}',
    'Only the listed runs will be removed from the queue. Runs already in progress will continue.':
      'Only the listed runs will be removed from the queue. Runs already in progress will continue.',
    'Review the queue and selected runs': 'Review the queue and selected runs',
    'Dequeue progress': 'Dequeue progress',
    'Some selected runs are no longer available. Close this dialog and review the selection.':
      'Some selected runs are no longer available. Close this dialog and review the selection.',
  },
  'zh-CN': {
    'Search loaded runs by workflow or run ID':
      '按工作流或运行 ID 查找已加载项',
    'Select matching runs': '选择匹配项',
    '{matches} matches in {loaded} loaded':
      '已加载 {loaded} 项，匹配 {matches} 项',
    'No matches in loaded runs': '已加载的运行中没有匹配项',
    '{count} read-only': '只读 {count} 项',
    'Waiting for {duration}': '已等待 {duration}',
    'Only the listed runs will be removed from the queue. Runs already in progress will continue.':
      '只移出下列排队中的运行。已开始的运行将继续执行。',
    'Review the queue and selected runs': '核对队列与所选运行',
    'Dequeue progress': '移出进度',
    'Some selected runs are no longer available. Close this dialog and review the selection.':
      '部分所选运行已不可操作。请关闭对话框后重新核对。',
  },
  ja: {
    'Search loaded runs by workflow or run ID':
      '読み込み済みの実行をワークフロー名または実行 ID で検索',
    'Select matching runs': '一致する実行を選択',
    '{matches} matches in {loaded} loaded':
      '読み込み済み {loaded} 件のうち {matches} 件が一致',
    'No matches in loaded runs': '読み込み済みの実行に一致するものはありません',
    '{count} read-only': '読み取り専用 {count} 件',
    'Waiting for {duration}': '待機時間 {duration}',
    'Only the listed runs will be removed from the queue. Runs already in progress will continue.':
      '下記の待機中の実行のみをキューから削除します。開始済みの実行は継続します。',
    'Review the queue and selected runs': 'キューと選択した実行を確認',
    'Dequeue progress': 'キューからの削除状況',
    'Some selected runs are no longer available. Close this dialog and review the selection.':
      '一部の実行は操作できなくなりました。この画面を閉じて選択内容を確認してください。',
  },
  de: {
    'Search loaded runs by workflow or run ID':
      'Geladene Läufe nach Workflow oder ID durchsuchen',
    'Select matching runs': 'Treffer auswählen',
    '{matches} matches in {loaded} loaded':
      '{matches} Treffer in {loaded} geladenen Läufen',
    'No matches in loaded runs': 'Keine Treffer in den geladenen Läufen',
    '{count} read-only': '{count} schreibgeschützt',
    'Waiting for {duration}': 'Wartet seit {duration}',
    'Only the listed runs will be removed from the queue. Runs already in progress will continue.':
      'Nur die aufgeführten Läufe werden aus der Warteschlange entfernt. Laufende Ausführungen werden fortgesetzt.',
    'Review the queue and selected runs':
      'Warteschlange und ausgewählte Läufe prüfen',
    'Dequeue progress': 'Fortschritt beim Entfernen',
    'Some selected runs are no longer available. Close this dialog and review the selection.':
      'Einige ausgewählte Läufe sind nicht mehr verfügbar. Schließen Sie den Dialog und prüfen Sie die Auswahl.',
  },
  fr: {
    'Search loaded runs by workflow or run ID':
      'Rechercher un workflow ou un ID parmi les exécutions chargées',
    'Select matching runs': 'Sélectionner les résultats',
    '{matches} matches in {loaded} loaded':
      '{matches} résultats sur {loaded} exécutions chargées',
    'No matches in loaded runs': 'Aucun résultat parmi les exécutions chargées',
    '{count} read-only': '{count} en lecture seule',
    'Waiting for {duration}': 'En attente depuis {duration}',
    'Only the listed runs will be removed from the queue. Runs already in progress will continue.':
      'Seules les exécutions indiquées seront retirées de la file. Les exécutions en cours se poursuivront.',
    'Review the queue and selected runs':
      'Vérifier la file et les exécutions sélectionnées',
    'Dequeue progress': 'Progression du retrait',
    'Some selected runs are no longer available. Close this dialog and review the selection.':
      'Certaines exécutions ne sont plus disponibles. Fermez la fenêtre et vérifiez la sélection.',
  },
});
