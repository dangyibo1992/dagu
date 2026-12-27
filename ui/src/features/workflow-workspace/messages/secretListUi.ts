// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export const secretListUi = defineMessages({
  en: {
    'Failed to load secret refs': 'Failed to load secret refs',
    'Search by ref or provider': 'Search by ref or provider',
    'Last resolved': 'Last resolved',
    'No matching secret refs.': 'No matching secret refs.',
    'Failed to disable secret': 'Failed to disable secret',
    'Failed to enable secret': 'Failed to enable secret',
    'Failed to delete secret': 'Failed to delete secret',
    'Failed to update secret': 'Failed to update secret',
    '{name} disabled': '{name} disabled',
    '{name} enabled': '{name} enabled',
    '{name} deleted': '{name} deleted',
  },
  'zh-CN': {
    'Failed to load secret refs': '加载密钥引用失败',
    'Search by ref or provider': '按引用或提供方搜索',
    'Last resolved': '上次解析',
    'No matching secret refs.': '没有匹配的密钥引用。',
    'Failed to disable secret': '禁用密钥失败',
    'Failed to enable secret': '启用密钥失败',
    'Failed to delete secret': '删除密钥失败',
    'Failed to update secret': '更新密钥失败',
    '{name} disabled': '已禁用 {name}',
    '{name} enabled': '已启用 {name}',
    '{name} deleted': '已删除 {name}',
  },
  ja: {
    'Failed to load secret refs': 'シークレット参照を読み込めませんでした',
    'Search by ref or provider': '参照名またはプロバイダーで検索',
    'Last resolved': '最終解決日時',
    'No matching secret refs.': '一致するシークレット参照がありません。',
    'Failed to disable secret': 'シークレットを無効にできませんでした',
    'Failed to enable secret': 'シークレットを有効にできませんでした',
    'Failed to delete secret': 'シークレットを削除できませんでした',
    'Failed to update secret': 'シークレットを更新できませんでした',
    '{name} disabled': '{name} を無効にしました',
    '{name} enabled': '{name} を有効にしました',
    '{name} deleted': '{name} を削除しました',
  },
  de: {
    'Failed to load secret refs':
      'Secret-Referenzen konnten nicht geladen werden',
    'Search by ref or provider': 'Nach Referenz oder Anbieter suchen',
    'Last resolved': 'Zuletzt aufgelöst',
    'No matching secret refs.': 'Keine passenden Secret-Referenzen.',
    'Failed to disable secret': 'Secret konnte nicht deaktiviert werden',
    'Failed to enable secret': 'Secret konnte nicht aktiviert werden',
    'Failed to delete secret': 'Secret konnte nicht gelöscht werden',
    'Failed to update secret': 'Secret konnte nicht aktualisiert werden',
    '{name} disabled': '{name} deaktiviert',
    '{name} enabled': '{name} aktiviert',
    '{name} deleted': '{name} gelöscht',
  },
  fr: {
    'Failed to load secret refs':
      'Impossible de charger les références de secrets',
    'Search by ref or provider': 'Rechercher par référence ou fournisseur',
    'Last resolved': 'Dernière résolution',
    'No matching secret refs.': 'Aucune référence de secret correspondante.',
    'Failed to disable secret': 'Impossible de désactiver le secret',
    'Failed to enable secret': 'Impossible d’activer le secret',
    'Failed to delete secret': 'Impossible de supprimer le secret',
    'Failed to update secret': 'Impossible de mettre à jour le secret',
    '{name} disabled': '{name} désactivé',
    '{name} enabled': '{name} activé',
    '{name} deleted': '{name} supprimé',
  },
});

export default secretListUi;
