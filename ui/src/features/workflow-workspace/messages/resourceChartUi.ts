// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Inspect {metric} samples': 'Inspect {metric} samples',
    'Snapshot at opening, newest first. Times are local.':
      'Snapshot at opening, newest first. Times are local.',
    'Sample time': 'Sample time',
    'Average {value}': 'Average {value}',
    '{value} pp': '{value} pp',
    'Change since first sample: {value}': 'Change since first sample: {value}',
    'Invalid samples omitted: {count}': 'Invalid samples omitted: {count}',
  },
  'zh-CN': {
    'Inspect {metric} samples': '查看{metric}采样',
    'Snapshot at opening, newest first. Times are local.':
      '显示打开时的采样快照，按本地时间从新到旧排列。',
    'Sample time': '采样时间',
    'Average {value}': '平均值 {value}',
    '{value} pp': '{value} 个百分点',
    'Change since first sample: {value}': '与首次采样相比变化 {value}',
    'Invalid samples omitted: {count}': '已忽略无效采样 {count} 条',
  },
  ja: {
    'Inspect {metric} samples': '{metric} の測定値を確認',
    'Snapshot at opening, newest first. Times are local.':
      '開いた時点の測定値を現地時間の新しい順に表示します。',
    'Sample time': '測定時刻',
    'Average {value}': '平均 {value}',
    '{value} pp': '{value} ポイント',
    'Change since first sample: {value}': '最初の測定からの変化 {value}',
    'Invalid samples omitted: {count}': '無効な測定値を {count} 件除外しました',
  },
  de: {
    'Inspect {metric} samples': 'Messwerte für {metric} anzeigen',
    'Snapshot at opening, newest first. Times are local.':
      'Stand beim Öffnen, neueste Messwerte zuerst. Zeitangaben in Ortszeit.',
    'Sample time': 'Messzeit',
    'Average {value}': 'Mittelwert {value}',
    '{value} pp': '{value} Pp.',
    'Change since first sample: {value}':
      'Änderung seit der ersten Messung: {value}',
    'Invalid samples omitted: {count}':
      'Ungültige Messwerte ausgelassen: {count}',
  },
  fr: {
    'Inspect {metric} samples': 'Voir les mesures de {metric}',
    'Snapshot at opening, newest first. Times are local.':
      'Mesures à l’ouverture, de la plus récente à la plus ancienne, en heure locale.',
    'Sample time': 'Heure de mesure',
    'Average {value}': 'Moyenne {value}',
    '{value} pp': '{value} pts',
    'Change since first sample: {value}':
      'Variation depuis la première mesure : {value}',
    'Invalid samples omitted: {count}': 'Mesures invalides exclues : {count}',
  },
});
