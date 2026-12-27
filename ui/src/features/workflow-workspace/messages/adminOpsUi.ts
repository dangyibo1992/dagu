// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Search administration': 'Search administration',
    'Manage sign-in access for SSO accounts.':
      'Manage sign-in access for SSO accounts.',
    'Saved configurations · {count}/{total}':
      'Saved configurations · {count}/{total}',
    'Search SSO by username or ID': 'Search SSO by username or ID',
    'Only other non-admin SSO accounts are listed. Disabling an account ends its sessions.':
      'Only other non-admin SSO accounts are listed. Disabling an account ends its sessions.',
    'Could not verify SSO account status. Refresh before trying again.':
      'Could not verify SSO account status. Refresh before trying again.',
    'No eligible SSO accounts.': 'No eligible SSO accounts.',
    'Enable SSO account?': 'Enable SSO account?',
    'Disable SSO account?': 'Disable SSO account?',
    'This account can sign in again if permitted by the identity provider.':
      'This account can sign in again if permitted by the identity provider.',
    'All sessions for this account will end.':
      'All sessions for this account will end.',
    'Filter by actor, action or setting': 'Filter by actor, action or setting',
    'Find by username, ID or role': 'Find by username, ID or role',
  },
  'zh-CN': {
    'Search administration': '搜索管理功能',
    'Manage sign-in access for SSO accounts.': '管理单点登录账号的登录权限。',
    'Saved configurations · {count}/{total}': '已保存配置 · {count}/{total}',
    'Search SSO by username or ID': '按用户名或 ID 搜索单点登录账号',
    'Only other non-admin SSO accounts are listed. Disabling an account ends its sessions.':
      '仅显示其他非管理员的单点登录账号。禁用账号会结束该账号的所有会话。',
    'Could not verify SSO account status. Refresh before trying again.':
      '无法确认单点登录账号状态。请刷新列表后重试。',
    'No eligible SSO accounts.': '没有可管理的单点登录账号。',
    'Enable SSO account?': '启用此单点登录账号？',
    'Disable SSO account?': '禁用此单点登录账号？',
    'This account can sign in again if permitted by the identity provider.':
      '身份提供方允许时，此账号可重新登录。',
    'All sessions for this account will end.': '此账号的所有会话都将结束。',
    'Filter by actor, action or setting': '按操作人、操作或配置项筛选',
    'Find by username, ID or role': '按用户名、ID 或角色查找',
  },
  ja: {
    'Search administration': '管理機能を検索',
    'Manage sign-in access for SSO accounts.':
      'SSO アカウントのログイン権限を管理します。',
    'Saved configurations · {count}/{total}': '保存済み設定 · {count}/{total}',
    'Search SSO by username or ID': 'ユーザー名または ID で SSO を検索',
    'Only other non-admin SSO accounts are listed. Disabling an account ends its sessions.':
      '自分と管理者を除く SSO アカウントが表示されます。無効にするとそのアカウントの全セッションが終了します。',
    'Could not verify SSO account status. Refresh before trying again.':
      'SSO アカウントの状態を確認できません。更新してからもう一度お試しください。',
    'No eligible SSO accounts.': '管理できる SSO アカウントはありません。',
    'Enable SSO account?': 'SSO アカウントを有効にしますか？',
    'Disable SSO account?': 'SSO アカウントを無効にしますか？',
    'This account can sign in again if permitted by the identity provider.':
      'ID プロバイダーが許可していれば、このアカウントで再びログインできます。',
    'All sessions for this account will end.':
      'このアカウントのすべてのセッションが終了します。',
    'Filter by actor, action or setting': '実行者、操作、設定で絞り込み',
    'Find by username, ID or role': 'ユーザー名、ID、ロールで検索',
  },
  de: {
    'Search administration': 'Verwaltung durchsuchen',
    'Manage sign-in access for SSO accounts.':
      'Anmeldezugriff für SSO-Konten verwalten.',
    'Saved configurations · {count}/{total}':
      'Gespeicherte Konfigurationen · {count}/{total}',
    'Search SSO by username or ID': 'SSO nach Benutzername oder ID suchen',
    'Only other non-admin SSO accounts are listed. Disabling an account ends its sessions.':
      'Ihr Konto und Administratorkonten sind ausgeblendet. Beim Deaktivieren eines SSO-Kontos werden alle seine Sitzungen beendet.',
    'Could not verify SSO account status. Refresh before trying again.':
      'Der SSO-Kontostatus konnte nicht bestätigt werden. Aktualisieren Sie vor einem erneuten Versuch die Liste.',
    'No eligible SSO accounts.': 'Keine verwaltbaren SSO-Konten vorhanden.',
    'Enable SSO account?': 'SSO-Konto aktivieren?',
    'Disable SSO account?': 'SSO-Konto deaktivieren?',
    'This account can sign in again if permitted by the identity provider.':
      'Wenn der Identitätsanbieter es zulässt, kann sich dieses Konto wieder anmelden.',
    'All sessions for this account will end.':
      'Alle Sitzungen dieses Kontos werden beendet.',
    'Filter by actor, action or setting':
      'Nach Akteur, Aktion oder Einstellung filtern',
    'Find by username, ID or role': 'Nach Benutzername, ID oder Rolle suchen',
  },
  fr: {
    'Search administration': 'Rechercher dans l’administration',
    'Manage sign-in access for SSO accounts.':
      'Gérez les droits de connexion des comptes SSO.',
    'Saved configurations · {count}/{total}':
      'Configurations enregistrées · {count}/{total}',
    'Search SSO by username or ID': 'Rechercher un compte SSO par nom ou ID',
    'Only other non-admin SSO accounts are listed. Disabling an account ends its sessions.':
      'Votre compte et les comptes administrateurs sont masqués. Désactiver un compte SSO met fin à toutes ses sessions.',
    'Could not verify SSO account status. Refresh before trying again.':
      'Impossible de vérifier l’état du compte SSO. Actualisez la liste avant de réessayer.',
    'No eligible SSO accounts.': 'Aucun compte SSO à gérer.',
    'Enable SSO account?': 'Activer ce compte SSO\u00a0?',
    'Disable SSO account?': 'Désactiver ce compte SSO\u00a0?',
    'This account can sign in again if permitted by the identity provider.':
      'Ce compte pourra à nouveau se connecter si le fournisseur d’identité le permet.',
    'All sessions for this account will end.':
      'Toutes les sessions de ce compte prendront fin.',
    'Filter by actor, action or setting':
      'Filtrer par auteur, action ou paramètre',
    'Find by username, ID or role': 'Rechercher par nom, ID ou rôle',
  },
});
