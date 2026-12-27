// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Definition used by this run': 'Definition used by this run',
    'Definition ID': 'Definition ID',
    'Copy definition ID': 'Copy definition ID',
    'Matching Git commit': 'Matching Git commit',
    'Copy Git commit': 'Copy Git commit',
    'Copy YAML digest': 'Copy YAML digest',
    'Not recorded': 'Not recorded',
    Unconfirmed: 'Unconfirmed',
    'No definition version recorded for this run.':
      'No definition version recorded for this run.',
    'The digest covers only the workflow YAML. External files, base settings and run inputs are excluded.':
      'The digest covers only the workflow YAML. External files, base settings and run inputs are excluded.',
    'This worker has not advertised progress support. Older workers cannot send phase reports.':
      'This worker has not advertised progress support. Older workers cannot send phase reports.',
    'No progress reported yet.': 'No progress reported yet.',
    'Last progress report': 'Last progress report',
    '{elapsed} ago': '{elapsed} ago',
    'Some progress reports were missed. This gap does not indicate a step failure.':
      'Some progress reports were missed. This gap does not indicate a step failure.',
  },
  'zh-CN': {
    'Definition used by this run': '本次运行使用的定义',
    'Definition ID': '定义 ID',
    'Copy definition ID': '复制定义 ID',
    'Matching Git commit': '匹配的 Git 提交',
    'Copy Git commit': '复制 Git 提交号',
    'Copy YAML digest': '复制 YAML 摘要',
    'Not recorded': '未记录',
    Unconfirmed: '未确认',
    'No definition version recorded for this run.':
      '本次运行未记录工作流定义版本。',
    'The digest covers only the workflow YAML. External files, base settings and run inputs are excluded.':
      '摘要仅针对工作流 YAML，不包含外部文件、基础配置和运行输入。',
    'This worker has not advertised progress support. Older workers cannot send phase reports.':
      '此 Worker 未声明支持进度上报。旧版 Worker 无法发送阶段进度。',
    'No progress reported yet.': '尚未上报进度。',
    'Last progress report': '最后上报时间',
    '{elapsed} ago': '{elapsed}前',
    'Some progress reports were missed. This gap does not indicate a step failure.':
      '部分进度上报缺失。仅凭上报中断无法判定步骤失败。',
  },
  ja: {
    'Definition used by this run': 'この実行で使用した定義',
    'Definition ID': '定義 ID',
    'Copy definition ID': '定義 ID をコピー',
    'Matching Git commit': '一致する Git コミット',
    'Copy Git commit': 'Git コミット ID をコピー',
    'Copy YAML digest': 'YAML ダイジェストをコピー',
    'Not recorded': '記録なし',
    Unconfirmed: '未確認',
    'No definition version recorded for this run.':
      'この実行のワークフロー定義のバージョンは記録されていません。',
    'The digest covers only the workflow YAML. External files, base settings and run inputs are excluded.':
      'ダイジェストの対象はワークフローの YAML のみです。外部ファイル、基本設定、実行時の入力は含まれません。',
    'This worker has not advertised progress support. Older workers cannot send phase reports.':
      'このワーカーは進捗報告への対応を通知していません。古いワーカーはフェーズの進捗を送信できません。',
    'No progress reported yet.': '進捗はまだ報告されていません。',
    'Last progress report': '最終進捗報告',
    '{elapsed} ago': '{elapsed}前',
    'Some progress reports were missed. This gap does not indicate a step failure.':
      '一部の進捗報告が欠けています。報告が途切れても、ステップの失敗を意味するわけではありません。',
  },
  de: {
    'Definition used by this run': 'Verwendete Definition',
    'Definition ID': 'Definitions-ID',
    'Copy definition ID': 'Definitions-ID kopieren',
    'Matching Git commit': 'Passender Git-Commit',
    'Copy Git commit': 'Git-Commit-ID kopieren',
    'Copy YAML digest': 'YAML-Prüfsumme kopieren',
    'Not recorded': 'Nicht erfasst',
    Unconfirmed: 'Unbestätigt',
    'No definition version recorded for this run.':
      'Für diesen Lauf ist keine Definitionsversion erfasst.',
    'The digest covers only the workflow YAML. External files, base settings and run inputs are excluded.':
      'Die Prüfsumme gilt nur für das Workflow-YAML. Externe Dateien, Grundeinstellungen und Eingaben sind ausgenommen.',
    'This worker has not advertised progress support. Older workers cannot send phase reports.':
      'Dieser Worker hat keine Unterstützung für Fortschrittsmeldungen angegeben. Ältere Worker können keine Phasen melden.',
    'No progress reported yet.': 'Noch keine Fortschrittsmeldung.',
    'Last progress report': 'Letzte Fortschrittsmeldung',
    '{elapsed} ago': 'vor {elapsed}',
    'Some progress reports were missed. This gap does not indicate a step failure.':
      'Einige Fortschrittsmeldungen fehlen. Diese Lücke bedeutet nicht, dass der Schritt fehlgeschlagen ist.',
  },
  fr: {
    'Definition used by this run': 'Définition utilisée pour cette exécution',
    'Definition ID': 'ID de la définition',
    'Copy definition ID': 'Copier l’ID de la définition',
    'Matching Git commit': 'Commit Git correspondant',
    'Copy Git commit': 'Copier l’identifiant du commit Git',
    'Copy YAML digest': 'Copier l’empreinte YAML',
    'Not recorded': 'Non enregistré',
    Unconfirmed: 'Non confirmé',
    'No definition version recorded for this run.':
      'La version de la définition n’a pas été enregistrée pour cette exécution.',
    'The digest covers only the workflow YAML. External files, base settings and run inputs are excluded.':
      'L’empreinte couvre uniquement le YAML du workflow. Elle exclut les fichiers externes, les paramètres de base et les entrées d’exécution.',
    'This worker has not advertised progress support. Older workers cannot send phase reports.':
      'Ce worker n’a pas indiqué qu’il prend en charge les rapports de progression. Les anciennes versions ne peuvent pas transmettre les phases.',
    'No progress reported yet.': 'Aucune progression signalée pour le moment.',
    'Last progress report': 'Dernier rapport de progression',
    '{elapsed} ago': 'il y a {elapsed}',
    'Some progress reports were missed. This gap does not indicate a step failure.':
      'Certains rapports de progression manquent. Cela ne signifie pas que l’étape a échoué.',
  },
});
