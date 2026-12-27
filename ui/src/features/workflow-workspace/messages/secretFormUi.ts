// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export const secretFormUi = defineMessages({
  en: {
    'Dagu Managed': 'Dagu Managed',
    'Use lowercase letters, numbers and hyphens. Separate names with a slash and start each with a letter or number.':
      'Use lowercase letters, numbers and hyphens. Separate names with a slash and start each with a letter or number.',
    'Value is required': 'Value is required',
    'Provider ref is required': 'Provider ref is required',
    'Failed to save secret': 'Failed to save secret',
    'Failed to create secret': 'Failed to create secret',
    'Failed to rotate secret': 'Failed to rotate secret',
    'This ref already exists in the selected scope.':
      'This ref already exists in the selected scope.',
    '{ref} created': '{ref} created',
    '{ref} updated': '{ref} updated',
    '{ref} rotated': '{ref} rotated',
    'To change the value, rotate the secret.':
      'To change the value, rotate the secret.',
    'Use this ref in secrets[].ref in your workflow.':
      'Use this ref in secrets[].ref in your workflow.',
    'Saving creates a new version. Workflows keep the same ref.':
      'Saving creates a new version. Workflows keep the same ref.',
    'Show value': 'Show value',
  },
  'zh-CN': {
    'Dagu Managed': 'Dagu 托管',
    'Use lowercase letters, numbers and hyphens. Separate names with a slash and start each with a letter or number.':
      '仅使用小写字母、数字和连字符。用斜杠分隔各段，每段以字母或数字开头。',
    'Value is required': '请输入值',
    'Provider ref is required': '请输入提供方引用',
    'Failed to save secret': '保存密钥失败',
    'Failed to create secret': '创建密钥失败',
    'Failed to rotate secret': '轮换密钥失败',
    'This ref already exists in the selected scope.':
      '所选作用域中已存在此引用。',
    '{ref} created': '已创建 {ref}',
    '{ref} updated': '已更新 {ref}',
    '{ref} rotated': '已轮换 {ref}',
    'To change the value, rotate the secret.':
      '如需更改密钥值，请使用轮换功能。',
    'Use this ref in secrets[].ref in your workflow.':
      '在工作流的 secrets[].ref 中填写此引用。',
    'Saving creates a new version. Workflows keep the same ref.':
      '保存后将创建新版本，工作流仍使用原引用。',
    'Show value': '显示密钥值',
  },
  ja: {
    'Dagu Managed': 'Dagu 管理',
    'Use lowercase letters, numbers and hyphens. Separate names with a slash and start each with a letter or number.':
      '小文字の英字、数字、ハイフンを使用し、各部分をスラッシュで区切ってください。各部分の先頭は英字か数字にしてください。',
    'Value is required': '値を入力してください',
    'Provider ref is required': 'プロバイダーの参照を入力してください',
    'Failed to save secret': 'シークレットを保存できませんでした',
    'Failed to create secret': 'シークレットを作成できませんでした',
    'Failed to rotate secret': 'シークレットをローテーションできませんでした',
    'This ref already exists in the selected scope.':
      '選択したスコープにこの参照が既に存在します。',
    '{ref} created': '{ref} を作成しました',
    '{ref} updated': '{ref} を更新しました',
    '{ref} rotated': '{ref} をローテーションしました',
    'To change the value, rotate the secret.':
      '値を変更するには、シークレットをローテーションしてください。',
    'Use this ref in secrets[].ref in your workflow.':
      'ワークフローの secrets[].ref にこの参照を指定します。',
    'Saving creates a new version. Workflows keep the same ref.':
      '保存すると新しいバージョンが作成されます。ワークフローの参照は変わりません。',
    'Show value': '値を表示',
  },
  de: {
    'Dagu Managed': 'Von Dagu verwaltet',
    'Use lowercase letters, numbers and hyphens. Separate names with a slash and start each with a letter or number.':
      'Kleinbuchstaben, Ziffern und Bindestriche verwenden. Namen mit einem Schrägstrich trennen und jeweils mit einem Buchstaben oder einer Ziffer beginnen.',
    'Value is required': 'Ein Wert ist erforderlich',
    'Provider ref is required': 'Eine Anbieterreferenz ist erforderlich',
    'Failed to save secret': 'Das Geheimnis konnte nicht gespeichert werden',
    'Failed to create secret': 'Das Geheimnis konnte nicht erstellt werden',
    'Failed to rotate secret': 'Das Geheimnis konnte nicht gewechselt werden',
    'This ref already exists in the selected scope.':
      'Die Referenz ist im gewählten Bereich bereits vorhanden.',
    '{ref} created': '{ref} erstellt',
    '{ref} updated': '{ref} aktualisiert',
    '{ref} rotated': '{ref} gewechselt',
    'To change the value, rotate the secret.':
      'Wechseln Sie das Geheimnis, um den Wert zu ändern.',
    'Use this ref in secrets[].ref in your workflow.':
      'Verwenden Sie diese Referenz in secrets[].ref im Workflow.',
    'Saving creates a new version. Workflows keep the same ref.':
      'Beim Speichern entsteht eine neue Version. Workflows nutzen weiterhin dieselbe Referenz.',
    'Show value': 'Wert anzeigen',
  },
  fr: {
    'Dagu Managed': 'Géré par Dagu',
    'Use lowercase letters, numbers and hyphens. Separate names with a slash and start each with a letter or number.':
      'Utilisez des minuscules, des chiffres et des traits d’union. Séparez les noms par une barre oblique et commencez chacun par une lettre ou un chiffre.',
    'Value is required': 'La valeur est obligatoire',
    'Provider ref is required': 'La référence du fournisseur est obligatoire',
    'Failed to save secret': 'Impossible d’enregistrer le secret',
    'Failed to create secret': 'Impossible de créer le secret',
    'Failed to rotate secret': 'Impossible de renouveler le secret',
    'This ref already exists in the selected scope.':
      'Cette référence existe déjà dans la portée sélectionnée.',
    '{ref} created': '{ref} a été créé',
    '{ref} updated': '{ref} a été mis à jour',
    '{ref} rotated': '{ref} a été renouvelé',
    'To change the value, rotate the secret.':
      'Pour modifier la valeur, renouvelez le secret.',
    'Use this ref in secrets[].ref in your workflow.':
      'Indiquez cette référence dans secrets[].ref dans votre workflow.',
    'Saving creates a new version. Workflows keep the same ref.':
      'L’enregistrement crée une nouvelle version. Les workflows conservent la même référence.',
    'Show value': 'Afficher la valeur',
  },
});
