// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'View DAGs and history': 'View DAGs and history',
    'Run and stop DAGs': 'Run and stop DAGs',
    'Create and edit DAGs': 'Create and edit DAGs',
    'Delete DAGs': 'Delete DAGs',
    'List users and enable or disable non-admin SSO accounts':
      'List users and enable or disable non-admin SSO accounts',
    'Use at most 128 bytes for the role name.':
      'Use at most 128 bytes for the role name.',
    'This name belongs to a built-in role.':
      'This name belongs to a built-in role.',
    'Role names must be unique.': 'Role names must be unique.',
    'Search roles': 'Search roles',
    'Filter by assignment': 'Filter by assignment',
    Assigned: 'Assigned',
    Unassigned: 'Unassigned',
    'Create role': 'Create role',
    'No custom roles yet. Create a role, choose its permissions, then save.':
      'No custom roles yet. Create a role, choose its permissions, then save.',
    'Select permissions separately. Include View to browse DAGs. Server restrictions still apply.':
      'Select permissions separately. Include View to browse DAGs. Server restrictions still apply.',
    'No matching roles.': 'No matching roles.',
    'Role name {index}': 'Role name {index}',
    'Role name': 'Role name',
    'Permissions {count}/{total}': 'Permissions {count}/{total}',
    'Remove role': 'Remove role',
    'Remove local user assignments and OIDC rules before deleting this role.':
      'Remove local user assignments and OIDC rules before deleting this role.',
    'Role still assigned to a local user.':
      'This role is still assigned to a local user.',
    'This removal takes effect when you save.':
      'This removal takes effect when you save.',
    'View, run and stop DAGs': 'View, run and stop DAGs',
    'View, run, stop, edit and delete DAGs':
      'View, run, stop, edit and delete DAGs',
    'Developer access and project audit logs':
      'Developer access and project audit logs',
    'Full system access including user management':
      'Full system access including user management',
    'Role assignments (RBAC)': 'Role assignments (RBAC)',
    'Groups {groups} · Users {users}': 'Groups {groups} · Users {users}',
    'Match an exact OIDC group or subject (sub). Only matching identities get new accounts. User rules override groups. Built-in group roles take priority, otherwise custom permissions combine.':
      'Match an exact OIDC group or subject (sub). Only matching identities get new accounts. User rules override groups. Built-in group roles take priority, otherwise custom permissions combine.',
    'Principal type {index}': 'Principal type {index}',
    'Principal {index}': 'Principal {index}',
    'Group name or ID': 'Group name or ID',
    'Role {index}': 'Role {index}',
    'Custom roles': 'Custom roles',
    'Built-in roles': 'Built-in roles',
    'Remove rule {index}': 'Remove rule {index}',
    'Remove assignment': 'Remove assignment',
  },
  'zh-CN': {
    'View DAGs and history': '查看工作流和历史记录',
    'Run and stop DAGs': '运行和停止工作流',
    'Create and edit DAGs': '创建和编辑工作流',
    'Delete DAGs': '删除工作流',
    'List users and enable or disable non-admin SSO accounts':
      '查看用户列表，启用或停用非管理员 SSO 账号',
    'Use at most 128 bytes for the role name.': '角色名称不能超过 128 字节。',
    'This name belongs to a built-in role.': '此名称已由内置角色使用。',
    'Role names must be unique.': '角色名称不能重复。',
    'Search roles': '搜索角色',
    'Filter by assignment': '按分配状态筛选',
    Assigned: '已分配',
    Unassigned: '未分配',
    'Create role': '创建角色',
    'No custom roles yet. Create a role, choose its permissions, then save.':
      '暂无自定义角色。创建角色并选择权限后保存。',
    'Select permissions separately. Include View to browse DAGs. Server restrictions still apply.':
      '各项权限独立生效。浏览工作流需要查看权限，服务器限制仍然有效。',
    'No matching roles.': '没有符合条件的角色。',
    'Role name {index}': '角色名称 {index}',
    'Role name': '角色名称',
    'Permissions {count}/{total}': '权限 {count}/{total}',
    'Remove role': '移除角色',
    'Remove local user assignments and OIDC rules before deleting this role.':
      '删除前，请先解除本地用户和 OIDC 规则对该角色的引用。',
    'Role still assigned to a local user.': '仍有本地用户使用此角色。',
    'This removal takes effect when you save.': '移除将在保存后生效。',
    'View, run and stop DAGs': '查看、运行和停止工作流',
    'View, run, stop, edit and delete DAGs':
      '查看、运行、停止、编辑和删除工作流',
    'Developer access and project audit logs':
      '开发者权限及项目审计日志查看权限',
    'Full system access including user management':
      '完整系统权限，包含用户管理',
    'Role assignments (RBAC)': '角色分配（RBAC）',
    'Groups {groups} · Users {users}': '组 {groups} · 用户 {users}',
    'Match an exact OIDC group or subject (sub). Only matching identities get new accounts. User rules override groups. Built-in group roles take priority, otherwise custom permissions combine.':
      '精确匹配 OIDC 组或用户主体（sub），只有匹配的身份才会自动创建账号。用户规则优先于组规则。匹配多个组时，优先采用内置角色，否则合并自定义权限。',
    'Principal type {index}': '授权对象类型 {index}',
    'Principal {index}': '授权对象 {index}',
    'Group name or ID': '组名称或 ID',
    'Role {index}': '角色 {index}',
    'Custom roles': '自定义角色',
    'Built-in roles': '内置角色',
    'Remove rule {index}': '移除规则 {index}',
    'Remove assignment': '移除角色分配',
  },
  ja: {
    'View DAGs and history': 'ワークフローと履歴の表示',
    'Run and stop DAGs': 'ワークフローの実行と停止',
    'Create and edit DAGs': 'ワークフローの作成と編集',
    'Delete DAGs': 'ワークフローの削除',
    'List users and enable or disable non-admin SSO accounts':
      'ユーザー一覧の表示と管理者以外の SSO アカウントの有効化・無効化',
    'Use at most 128 bytes for the role name.':
      'ロール名は 128 バイト以内にしてください。',
    'This name belongs to a built-in role.':
      '組み込みロールの名前は使えません。',
    'Role names must be unique.': 'ロール名が重複しています。',
    'Search roles': 'ロールを検索',
    'Filter by assignment': '割り当て状況で絞り込む',
    Assigned: '割り当て済み',
    Unassigned: '未割り当て',
    'Create role': 'ロールを作成',
    'No custom roles yet. Create a role, choose its permissions, then save.':
      'カスタムロールはまだありません。ロールを作成し、権限を選んで保存してください。',
    'Select permissions separately. Include View to browse DAGs. Server restrictions still apply.':
      '権限は個別に選択します。閲覧には表示権限が必要です。サーバーの制限は引き続き適用されます。',
    'No matching roles.': '該当するロールはありません。',
    'Role name {index}': 'ロール名 {index}',
    'Role name': 'ロール名',
    'Permissions {count}/{total}': '権限 {count}/{total}',
    'Remove role': 'ロールを削除',
    'Remove local user assignments and OIDC rules before deleting this role.':
      '削除する前に、ローカルユーザーの割り当てと OIDC ルールを解除してください。',
    'Role still assigned to a local user.':
      'このロールはローカルユーザーに割り当てられています。',
    'This removal takes effect when you save.':
      '保存すると削除が反映されます。',
    'View, run and stop DAGs': 'ワークフローの表示・実行・停止',
    'View, run, stop, edit and delete DAGs':
      'ワークフローの表示・実行・停止・編集・削除',
    'Developer access and project audit logs':
      '開発者権限とプロジェクト監査ログの閲覧',
    'Full system access including user management':
      'ユーザー管理を含むシステムの全権限',
    'Role assignments (RBAC)': 'ロールの割り当て（RBAC）',
    'Groups {groups} · Users {users}': 'グループ {groups} · ユーザー {users}',
    'Match an exact OIDC group or subject (sub). Only matching identities get new accounts. User rules override groups. Built-in group roles take priority, otherwise custom permissions combine.':
      'OIDC グループまたはサブジェクト（sub）が完全一致した場合のみアカウントを作成します。ユーザーのルールはグループより優先されます。複数グループでは組み込みロールを優先し、なければカスタム権限を統合します。',
    'Principal type {index}': '対象の種類 {index}',
    'Principal {index}': '割り当て先 {index}',
    'Group name or ID': 'グループ名または ID',
    'Role {index}': 'ロール {index}',
    'Custom roles': 'カスタムロール',
    'Built-in roles': '組み込みロール',
    'Remove rule {index}': 'ルール {index} を削除',
    'Remove assignment': '割り当てを解除',
  },
  de: {
    'View DAGs and history': 'Workflows und Verlauf anzeigen',
    'Run and stop DAGs': 'Workflows ausführen und stoppen',
    'Create and edit DAGs': 'Workflows erstellen und bearbeiten',
    'Delete DAGs': 'Workflows löschen',
    'List users and enable or disable non-admin SSO accounts':
      'Benutzer auflisten und SSO-Konten ohne Adminrechte aktivieren oder deaktivieren',
    'Use at most 128 bytes for the role name.':
      'Der Rollenname darf höchstens 128 Byte lang sein.',
    'This name belongs to a built-in role.':
      'Dieser Name ist für eine integrierte Rolle reserviert.',
    'Role names must be unique.': 'Rollennamen müssen eindeutig sein.',
    'Search roles': 'Rollen suchen',
    'Filter by assignment': 'Nach Zuweisung filtern',
    Assigned: 'Zugewiesen',
    Unassigned: 'Nicht zugewiesen',
    'Create role': 'Rolle erstellen',
    'No custom roles yet. Create a role, choose its permissions, then save.':
      'Noch keine eigenen Rollen. Erstellen Sie eine Rolle, wählen Sie die Rechte und speichern Sie die Änderungen.',
    'Select permissions separately. Include View to browse DAGs. Server restrictions still apply.':
      'Rechte einzeln wählen. Zum Durchsuchen von Workflows ist das Leserecht erforderlich. Serverbeschränkungen gelten weiterhin.',
    'No matching roles.': 'Keine passenden Rollen.',
    'Role name {index}': 'Rollenname {index}',
    'Role name': 'Rollenname',
    'Permissions {count}/{total}': 'Rechte {count}/{total}',
    'Remove role': 'Rolle entfernen',
    'Remove local user assignments and OIDC rules before deleting this role.':
      'Vor dem Löschen die Zuweisungen für lokale Benutzer und die OIDC-Regeln entfernen.',
    'Role still assigned to a local user.':
      'Diese Rolle ist noch einem lokalen Benutzer zugewiesen.',
    'This removal takes effect when you save.':
      'Das Entfernen wird beim Speichern wirksam.',
    'View, run and stop DAGs': 'Workflows anzeigen, ausführen und stoppen',
    'View, run, stop, edit and delete DAGs':
      'Workflows anzeigen, ausführen, stoppen, bearbeiten und löschen',
    'Developer access and project audit logs':
      'Entwicklerrechte und Zugriff auf Projektprüfprotokolle',
    'Full system access including user management':
      'Voller Systemzugriff einschließlich Benutzerverwaltung',
    'Role assignments (RBAC)': 'Rollenzuweisungen (RBAC)',
    'Groups {groups} · Users {users}': 'Gruppen {groups} · Benutzer {users}',
    'Match an exact OIDC group or subject (sub). Only matching identities get new accounts. User rules override groups. Built-in group roles take priority, otherwise custom permissions combine.':
      'Neue Konten erfordern eine exakte OIDC-Gruppe oder Subjekt-ID (sub). Benutzerregeln haben Vorrang vor Gruppen. Bei mehreren Gruppen gehen integrierte Rollen vor, sonst werden eigene Rechte kombiniert.',
    'Principal type {index}': 'Identitätstyp {index}',
    'Principal {index}': 'Identität {index}',
    'Group name or ID': 'Gruppenname oder ID',
    'Role {index}': 'Rolle {index}',
    'Custom roles': 'Eigene Rollen',
    'Built-in roles': 'Integrierte Rollen',
    'Remove rule {index}': 'Regel {index} entfernen',
    'Remove assignment': 'Zuweisung entfernen',
  },
  fr: {
    'View DAGs and history': 'Consulter les workflows et leur historique',
    'Run and stop DAGs': 'Exécuter et arrêter les workflows',
    'Create and edit DAGs': 'Créer et modifier les workflows',
    'Delete DAGs': 'Supprimer les workflows',
    'List users and enable or disable non-admin SSO accounts':
      'Lister les utilisateurs et activer ou désactiver les comptes SSO non administrateurs',
    'Use at most 128 bytes for the role name.':
      'Le nom du rôle est limité à 128 octets.',
    'This name belongs to a built-in role.':
      'Ce nom est réservé à un rôle intégré.',
    'Role names must be unique.': 'Les noms de rôle doivent être uniques.',
    'Search roles': 'Rechercher un rôle',
    'Filter by assignment': 'Filtrer par attribution',
    Assigned: 'Attribué',
    Unassigned: 'Non attribué',
    'Create role': 'Créer un rôle',
    'No custom roles yet. Create a role, choose its permissions, then save.':
      'Aucun rôle personnalisé. Créez un rôle, choisissez ses autorisations puis enregistrez.',
    'Select permissions separately. Include View to browse DAGs. Server restrictions still apply.':
      'Les autorisations sont indépendantes. Activez la consultation pour parcourir les workflows. Les restrictions du serveur restent en vigueur.',
    'No matching roles.': 'Aucun rôle correspondant.',
    'Role name {index}': 'Nom du rôle {index}',
    'Role name': 'Nom du rôle',
    'Permissions {count}/{total}': 'Droits {count}/{total}',
    'Remove role': 'Retirer le rôle',
    'Remove local user assignments and OIDC rules before deleting this role.':
      'Retirez les attributions locales et les règles OIDC avant de supprimer ce rôle.',
    'Role still assigned to a local user.':
      'Ce rôle est encore attribué à un utilisateur local.',
    'This removal takes effect when you save.':
      'Le retrait prendra effet à l’enregistrement.',
    'View, run and stop DAGs': 'Consulter, exécuter et arrêter les workflows',
    'View, run, stop, edit and delete DAGs':
      'Consulter, exécuter, arrêter, modifier et supprimer les workflows',
    'Developer access and project audit logs':
      'Droits de développement et accès aux journaux d’audit du projet',
    'Full system access including user management':
      'Accès complet au système, y compris la gestion des utilisateurs',
    'Role assignments (RBAC)': 'Attribution des rôles (RBAC)',
    'Groups {groups} · Users {users}':
      'Groupes {groups} · Utilisateurs {users}',
    'Match an exact OIDC group or subject (sub). Only matching identities get new accounts. User rules override groups. Built-in group roles take priority, otherwise custom permissions combine.':
      'Seule une correspondance exacte du groupe OIDC ou du sujet (sub) crée un compte. Les règles utilisateur priment sur les groupes. Entre groupes, les rôles intégrés priment, sinon les droits personnalisés se cumulent.',
    'Principal type {index}': 'Type d’identité {index}',
    'Principal {index}': 'Identité {index}',
    'Group name or ID': 'Nom ou ID du groupe',
    'Role {index}': 'Rôle {index}',
    'Custom roles': 'Rôles personnalisés',
    'Built-in roles': 'Rôles intégrés',
    'Remove rule {index}': 'Retirer la règle {index}',
    'Remove assignment': 'Retirer l’attribution',
  },
});
