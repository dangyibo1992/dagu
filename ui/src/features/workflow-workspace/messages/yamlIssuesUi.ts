// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Filter by issue type': 'Filter by issue type',
    'Fix errors before saving.': 'Fix errors before saving.',
    'Action is empty.': 'Action is empty.',
    'The step has no action and no command.':
      'The step has no action and no command.',
    'The step has no id, as the other steps have.':
      'The step has no id, as the other steps have.',
    'id is required when the step declares outputs.':
      'id is required when the step declares outputs.',
    'Depends on the unknown step "{name}".':
      'Depends on the unknown step "{name}".',
    'Duplicate step name "{name}".': 'Duplicate step name "{name}".',
    'Duplicate step ID "{name}".': 'Duplicate step ID "{name}".',
    'Unknown action "{name}".': 'Unknown action "{name}".',
    'Unknown field "{name}".': 'Unknown field "{name}".',
    'The step "{name}" has no output "{output}".':
      'The step "{name}" has no output "{output}".',
    '{field} is required.': '{field} is required.',
    'The schedule "{name}" is not a cron expression that the editor can read.':
      'The schedule "{name}" is not a cron expression that the editor can read.',
  },
  'zh-CN': {
    'Filter by issue type': '按问题类型筛选',
    'Fix errors before saving.': '请先修复错误再保存。',
    'Action is empty.': '操作不能为空。',
    'The step has no action and no command.': '此步骤没有配置操作或命令。',
    'The step has no id, as the other steps have.':
      '其他步骤都有 id，此步骤缺少 id。',
    'id is required when the step declares outputs.':
      '声明 outputs 的步骤必须设置 id。',
    'Depends on the unknown step "{name}".': '依赖的步骤“{name}”不存在。',
    'Duplicate step name "{name}".': '步骤名称“{name}”重复。',
    'Duplicate step ID "{name}".': '步骤 ID“{name}”重复。',
    'Unknown action "{name}".': '未知操作“{name}”。',
    'Unknown field "{name}".': '未知字段“{name}”。',
    'The step "{name}" has no output "{output}".':
      '步骤“{name}”没有名为“{output}”的输出。',
    '{field} is required.': '必须填写 {field}。',
    'The schedule "{name}" is not a cron expression that the editor can read.':
      '编辑器无法解析 Cron 表达式“{name}”。',
  },
  ja: {
    'Filter by issue type': '問題の種類で絞り込む',
    'Fix errors before saving.': 'エラーを修正してから保存してください。',
    'Action is empty.': 'アクションが空です。',
    'The step has no action and no command.':
      'このステップにはアクションもコマンドもありません。',
    'The step has no id, as the other steps have.':
      '他のステップと異なり、このステップには id がありません。',
    'id is required when the step declares outputs.':
      'outputs を宣言したステップには id が必要です。',
    'Depends on the unknown step "{name}".':
      '依存先のステップ「{name}」が見つかりません。',
    'Duplicate step name "{name}".': 'ステップ名「{name}」が重複しています。',
    'Duplicate step ID "{name}".': 'ステップ ID「{name}」が重複しています。',
    'Unknown action "{name}".': '不明なアクション「{name}」です。',
    'Unknown field "{name}".': '不明なフィールド「{name}」です。',
    'The step "{name}" has no output "{output}".':
      'ステップ「{name}」には出力「{output}」がありません。',
    '{field} is required.': '{field} は必須です。',
    'The schedule "{name}" is not a cron expression that the editor can read.':
      'エディターは cron 式「{name}」を解釈できません。',
  },
  de: {
    'Filter by issue type': 'Nach Problemtyp filtern',
    'Fix errors before saving.': 'Vor dem Speichern die Fehler beheben.',
    'Action is empty.': 'Die Aktion ist leer.',
    'The step has no action and no command.':
      'Dieser Schritt hat weder eine Aktion noch einen Befehl.',
    'The step has no id, as the other steps have.':
      'Diesem Schritt fehlt im Gegensatz zu den anderen Schritten die ID.',
    'id is required when the step declares outputs.':
      'Schritte mit outputs benötigen eine ID (id).',
    'Depends on the unknown step "{name}".':
      'Die Abhängigkeit „{name}“ verweist auf einen unbekannten Schritt.',
    'Duplicate step name "{name}".':
      'Der Schrittname „{name}“ ist doppelt vergeben.',
    'Duplicate step ID "{name}".':
      'Die Schritt-ID „{name}“ ist doppelt vergeben.',
    'Unknown action "{name}".': 'Unbekannte Aktion „{name}“.',
    'Unknown field "{name}".': 'Unbekanntes Feld „{name}“.',
    'The step "{name}" has no output "{output}".':
      'Der Schritt „{name}“ hat keine Ausgabe „{output}“.',
    '{field} is required.': '{field} ist erforderlich.',
    'The schedule "{name}" is not a cron expression that the editor can read.':
      'Der Editor kann den Cron-Ausdruck „{name}“ nicht lesen.',
  },
  fr: {
    'Filter by issue type': 'Filtrer par type de problème',
    'Fix errors before saving.': 'Corrigez les erreurs avant d’enregistrer.',
    'Action is empty.': 'L’action est vide.',
    'The step has no action and no command.':
      'Cette étape ne contient ni action ni commande.',
    'The step has no id, as the other steps have.':
      'Cette étape n’a pas d’identifiant, contrairement aux autres.',
    'id is required when the step declares outputs.':
      'Une étape qui déclare des sorties (outputs) doit avoir un identifiant (id).',
    'Depends on the unknown step "{name}".':
      'L’étape « {name} » indiquée comme dépendance est inconnue.',
    'Duplicate step name "{name}".':
      'Le nom d’étape « {name} » est utilisé plusieurs fois.',
    'Duplicate step ID "{name}".':
      'L’identifiant d’étape « {name} » est utilisé plusieurs fois.',
    'Unknown action "{name}".': 'Action inconnue « {name} ».',
    'Unknown field "{name}".': 'Champ inconnu « {name} ».',
    'The step "{name}" has no output "{output}".':
      'L’étape « {name} » n’a pas de sortie « {output} ».',
    '{field} is required.': 'Le champ {field} est obligatoire.',
    'The schedule "{name}" is not a cron expression that the editor can read.':
      'L’éditeur ne peut pas lire l’expression cron « {name} ».',
  },
});
