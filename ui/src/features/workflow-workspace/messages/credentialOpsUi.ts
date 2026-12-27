// SPDX-License-Identifier: GPL-3.0-or-later
import { defineMessages } from './define';
export default defineMessages({
  en: {
    Operations: 'Operations',
    'Operations settings': 'Operations settings',
    'Revision {revision}': 'Revision {revision}',
    'Manage authentication, secret providers, and operational integrations.':
      'Manage authentication, secret providers, and operational integrations.',
    'Huawei Cloud': 'Huawei Cloud',
    'Store one long-term AK/SK pair for the named Huawei Cloud account. Jobs using this provider receive the credentials at runtime.':
      'Store one long-term AK/SK pair for the named Huawei Cloud account. Jobs using this provider receive the credentials at runtime.',
    'Account name': 'Account name',
    'Use the exact Huawei Cloud account name referenced by your DAG, not the IAM username.':
      'Use the exact Huawei Cloud account name referenced by your DAG, not the IAM username.',
    'Access Key ID (AK)': 'Access Key ID (AK)',
    'Secret Access Key (SK)': 'Secret Access Key (SK)',
    'Checks the account name with Huawei Cloud IAM in China. This does not save changes or check billing permissions. Replace both keys together.':
      'Checks the account name with Huawei Cloud IAM in China. This does not save changes or check billing permissions. Replace both keys together.',
    'Enter the Huawei Cloud account name.':
      'Enter the Huawei Cloud account name.',
    'Enter both AK and SK together.': 'Enter both AK and SK together.',
    'Cloud tools': 'Cloud tools',
    'Connect to the cloud tools service with a test account.':
      'Connect to the cloud tools service with a test account.',
    'Service URL': 'Service URL',
    'The account name used when testing the connection.':
      'The account name used when testing the connection.',
    'Testing uses the account above. It does not save this form.':
      'Testing uses the account above. It does not save this form.',
    'Resolve a secret field through Vault AppRole authentication.':
      'Resolve a secret field through Vault AppRole authentication.',
    'Vault URL': 'Vault URL',
    'Secret path': 'Secret path',
    'Secret field': 'Secret field',
    'Role ID': 'Role ID',
    'Secret ID': 'Secret ID',
    'Testing does not save this form.': 'Testing does not save this form.',
    'Custom secret': 'Custom secret',
    'Expose one named value as a custom secret provider.':
      'Expose one named value as a custom secret provider.',
    'Secret value': 'Secret value',
    'Test provider': 'Test provider',
    'Saved as enabled': 'Saved as enabled',
    'Saved as disabled': 'Saved as disabled',
    'A value is stored. Leave blank to retain it, or enter a replacement.':
      'A value is stored. Leave blank to retain it, or enter a replacement.',
    'The destination changed. Enter the credentials again.':
      'The destination changed. Enter the credentials again.',
    'Secret values are write-only and are never returned.':
      'Secret values are write-only and are never returned.',
    'Delete configuration': 'Delete configuration',
    'Delete the configuration and stored credentials for {provider}? Server defaults will apply again.':
      'Delete the configuration and stored credentials for {provider}? Server defaults will apply again.',
    '{provider} saved.': '{provider} saved.',
    '{provider} configuration deleted.': '{provider} configuration deleted.',
    'Enter a value for {field}.': 'Enter a value for {field}.',
    'Settings changed on the server': 'Settings changed on the server',
    'Operation failed': 'Operation failed',
    'Your revision is stale and the change was not applied. Reload the latest settings; this discards unsaved form drafts, including entered secrets.':
      'Your revision is stale and the change was not applied. Reload the latest settings; this discards unsaved form drafts, including entered secrets.',
    'Reload settings': 'Reload settings',
    'Loading settings…': 'Loading settings…',
    'Saving settings…': 'Saving settings…',
    'Running test…': 'Running test…',
    'Deleting configuration…': 'Deleting configuration…',
    'Test completed.': 'Test completed.',
    'Could not load operations settings.':
      'Could not load operations settings.',
    'Could not save operations settings.':
      'Could not save operations settings.',
    'Could not delete this configuration.':
      'Could not delete this configuration.',
    'The operation failed.': 'The operation failed.',
    'The server returned invalid operations settings.':
      'The server returned invalid operations settings.',
    'Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE on the server':
      'Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE on the server',
    'Settings changed. Reload before editing.':
      'Settings changed. Reload before editing.',
    'Settings could not be saved': 'Settings could not be saved',
    'Test failed. Check the endpoint, credentials, permissions and test target.':
      'Test failed. Check the endpoint, credentials, permissions and test target.',
    'Credential lookup succeeded.': 'Credential lookup succeeded.',
    'Secret value is configured.': 'Secret value is configured.',
    'Huawei Cloud IAM verified the account name and AK/SK.':
      'Huawei Cloud IAM verified the account name and AK/SK.',
    'IAM could not verify the Huawei Cloud account. Check the account name, key pair and IAM access.':
      'IAM could not verify the Huawei Cloud account. Check the account name, key pair and IAM access.',
    're-enter credentials when changing the destination':
      're-enter credentials when changing the destination',
    'enter both AK and SK together without whitespace':
      'enter both AK and SK together without whitespace',
    'use an HTTPS endpoint without embedded credentials, query or fragment':
      'use an HTTPS endpoint without embedded credentials, query or fragment',
  },
  'zh-CN': {
    Operations: '运维设置',
    'Operations settings': '运维设置',
    'Revision {revision}': '修订版 {revision}',
    'Manage authentication, secret providers, and operational integrations.':
      '管理身份验证、凭据提供方和运维集成。',
    'Huawei Cloud': '华为云',
    'Store one long-term AK/SK pair for the named Huawei Cloud account. Jobs using this provider receive the credentials at runtime.':
      '为指定的华为云账号保存一对长期 AK/SK。任务在运行时获取凭据。',
    'Account name': '账号名称',
    'Use the exact Huawei Cloud account name referenced by your DAG, not the IAM username.':
      '请填写工作流引用的华为云账号名，勿填 IAM 用户名。',
    'Access Key ID (AK)': '访问密钥 ID (AK)',
    'Secret Access Key (SK)': '私有访问密钥 (SK)',
    'Checks the account name with Huawei Cloud IAM in China. This does not save changes or check billing permissions. Replace both keys together.':
      '通过华为云中国站 IAM 核对账号名。测试不会保存更改或检查账单权限。请同时更换 AK 和 SK。',
    'Enter the Huawei Cloud account name.': '请填写华为云账号名。',
    'Enter both AK and SK together.': '请同时填写 AK 和 SK。',
    'Cloud tools': '云工具',
    'Connect to the cloud tools service with a test account.':
      '使用测试账号连接云工具服务。',
    'Service URL': '服务地址',
    'The account name used when testing the connection.':
      '测试连接时使用的账号名。',
    'Testing uses the account above. It does not save this form.':
      '使用上面的账号测试连接，不会保存更改。',
    'Resolve a secret field through Vault AppRole authentication.':
      '通过 Vault AppRole 身份验证读取指定密钥字段。',
    'Vault URL': 'Vault 地址',
    'Secret path': '密钥路径',
    'Secret field': '密钥字段',
    'Role ID': '角色 ID',
    'Secret ID': '密钥 ID',
    'Testing does not save this form.': '测试不会保存更改。',
    'Custom secret': '自定义凭据',
    'Expose one named value as a custom secret provider.':
      '保存一个具名凭据，供工作流按名称引用。',
    'Secret value': '密钥值',
    'Test provider': '测试提供方',
    'Saved as enabled': '已保存 · 启用',
    'Saved as disabled': '已保存 · 停用',
    'A value is stored. Leave blank to retain it, or enter a replacement.':
      '已保存凭据。留空保留原值，输入新值可替换。',
    'The destination changed. Enter the credentials again.':
      '目标已更改，请重新输入凭据。',
    'Secret values are write-only and are never returned.':
      '密钥值仅可写入，保存后无法查看。',
    'Delete configuration': '删除配置',
    'Delete the configuration and stored credentials for {provider}? Server defaults will apply again.':
      '删除{provider}的配置和已保存的凭据？删除后将恢复服务器默认值。',
    '{provider} saved.': '已保存{provider}。',
    '{provider} configuration deleted.': '已删除{provider}配置。',
    'Enter a value for {field}.': '请填写{field}。',
    'Settings changed on the server': '服务器配置已更改',
    'Operation failed': '操作失败',
    'Your revision is stale and the change was not applied. Reload the latest settings; this discards unsaved form drafts, including entered secrets.':
      '当前版本已过期，更改未生效。重新加载会丢弃所有未保存的草稿，包括已输入的密钥。',
    'Reload settings': '重新加载设置',
    'Loading settings…': '正在加载设置…',
    'Saving settings…': '正在保存设置…',
    'Running test…': '正在测试…',
    'Deleting configuration…': '正在删除配置…',
    'Test completed.': '测试完成。',
    'Could not load operations settings.': '无法加载运维设置。',
    'Could not save operations settings.': '无法保存运维设置。',
    'Could not delete this configuration.': '无法删除此配置。',
    'The operation failed.': '操作失败。',
    'The server returned invalid operations settings.':
      '服务器返回了无效的运维设置。',
    'Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE on the server':
      '请在服务器上配置 DAGU_OPS_DIR 和 DAGU_OPS_KEY_FILE',
    'Settings changed. Reload before editing.':
      '配置已更改，请重新加载后再编辑。',
    'Settings could not be saved': '无法保存设置',
    'Test failed. Check the endpoint, credentials, permissions and test target.':
      '测试失败，请检查端点、凭据、权限和测试目标。',
    'Credential lookup succeeded.': '已成功获取凭据。',
    'Secret value is configured.': '密钥值已配置。',
    'Huawei Cloud IAM verified the account name and AK/SK.':
      '华为云 IAM 已验证账号名和 AK/SK。',
    'IAM could not verify the Huawei Cloud account. Check the account name, key pair and IAM access.':
      'IAM 无法验证华为云账号，请检查账号名、密钥对和 IAM 访问权限。',
    're-enter credentials when changing the destination':
      '更改目标后，请重新输入凭据',
    'enter both AK and SK together without whitespace':
      '请同时输入 AK 和 SK，不含空格',
    'use an HTTPS endpoint without embedded credentials, query or fragment':
      '请使用 HTTPS 地址，且不要包含凭据、查询参数或片段',
  },
  ja: {
    Operations: '運用設定',
    'Operations settings': '運用設定',
    'Revision {revision}': 'リビジョン {revision}',
    'Manage authentication, secret providers, and operational integrations.':
      '認証、シークレットプロバイダー、運用連携を管理します。',
    'Huawei Cloud': 'Huawei Cloud アカウント',
    'Store one long-term AK/SK pair for the named Huawei Cloud account. Jobs using this provider receive the credentials at runtime.':
      '指定した Huawei Cloud アカウントの長期 AK/SK ペアを保存します。ジョブは実行時に認証情報を取得します。',
    'Account name': 'アカウント名',
    'Use the exact Huawei Cloud account name referenced by your DAG, not the IAM username.':
      'IAM ユーザー名ではなく、DAG が参照する Huawei Cloud のアカウント名を入力してください。',
    'Access Key ID (AK)': 'アクセスキー ID (AK)',
    'Secret Access Key (SK)': 'シークレットアクセスキー (SK)',
    'Checks the account name with Huawei Cloud IAM in China. This does not save changes or check billing permissions. Replace both keys together.':
      '中国の Huawei Cloud IAM でアカウント名を確認します。変更の保存や請求権限の確認は行いません。両方のキーを同時に更新してください。',
    'Enter the Huawei Cloud account name.':
      'Huawei Cloud のアカウント名を入力してください。',
    'Enter both AK and SK together.': 'AK と SK の両方を入力してください。',
    'Cloud tools': 'クラウドツール',
    'Connect to the cloud tools service with a test account.':
      'テストアカウントでクラウドツールに接続します。',
    'Service URL': 'サービス URL',
    'The account name used when testing the connection.':
      '接続テスト用のアカウント名です。',
    'Testing uses the account above. It does not save this form.':
      '上のアカウントでテストします。変更は保存されません。',
    'Resolve a secret field through Vault AppRole authentication.':
      'Vault AppRole 認証でシークレットのフィールドを取得します。',
    'Vault URL': 'Vault の URL',
    'Secret path': 'シークレットのパス',
    'Secret field': 'シークレットのフィールド',
    'Role ID': 'ロール ID',
    'Secret ID': 'シークレット ID',
    'Testing does not save this form.': 'テストでは変更を保存しません。',
    'Custom secret': 'カスタムシークレット',
    'Expose one named value as a custom secret provider.':
      'ワークフローで名前を指定して使えるシークレットを保存します。',
    'Secret value': 'シークレット値',
    'Test provider': 'プロバイダーをテスト',
    'Saved as enabled': '保存済み・有効',
    'Saved as disabled': '保存済み・無効',
    'A value is stored. Leave blank to retain it, or enter a replacement.':
      '保存済みです。空欄で保持し、新しい値を入力すると置き換えます。',
    'The destination changed. Enter the credentials again.':
      '接続先が変わりました。認証情報を再入力してください。',
    'Secret values are write-only and are never returned.':
      'シークレットは書き込み専用です。保存後は表示できません。',
    'Delete configuration': '設定を削除',
    'Delete the configuration and stored credentials for {provider}? Server defaults will apply again.':
      '{provider} の設定と保存済みの認証情報を削除しますか？サーバーの既定値に戻ります。',
    '{provider} saved.': '{provider} を保存しました。',
    '{provider} configuration deleted.': '{provider} の設定を削除しました。',
    'Enter a value for {field}.': '{field} を入力してください。',
    'Settings changed on the server': 'サーバー設定が変更されました',
    'Operation failed': '操作に失敗しました',
    'Your revision is stale and the change was not applied. Reload the latest settings; this discards unsaved form drafts, including entered secrets.':
      'リビジョンが古いため変更は適用されませんでした。再読み込みすると、入力したシークレットを含む未保存の変更が失われます。',
    'Reload settings': '設定を再読み込み',
    'Loading settings…': '設定を読み込み中…',
    'Saving settings…': '設定を保存中…',
    'Running test…': 'テスト中…',
    'Deleting configuration…': '設定を削除中…',
    'Test completed.': 'テストが完了しました。',
    'Could not load operations settings.': '運用設定を読み込めませんでした。',
    'Could not save operations settings.': '運用設定を保存できませんでした。',
    'Could not delete this configuration.': 'この設定を削除できませんでした。',
    'The operation failed.': '操作に失敗しました。',
    'The server returned invalid operations settings.':
      'サーバーから無効な運用設定が返されました。',
    'Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE on the server':
      'サーバーで DAGU_OPS_DIR と DAGU_OPS_KEY_FILE を設定してください',
    'Settings changed. Reload before editing.':
      '設定が変更されました。編集前に再読み込みしてください。',
    'Settings could not be saved': '設定を保存できませんでした',
    'Test failed. Check the endpoint, credentials, permissions and test target.':
      'テストに失敗しました。エンドポイント、認証情報、権限、テスト対象を確認してください。',
    'Credential lookup succeeded.': '認証情報を取得しました。',
    'Secret value is configured.': 'シークレット値を確認しました。',
    'Huawei Cloud IAM verified the account name and AK/SK.':
      'Huawei Cloud IAM でアカウント名と AK/SK を確認しました。',
    'IAM could not verify the Huawei Cloud account. Check the account name, key pair and IAM access.':
      'IAM で Huawei Cloud アカウントを確認できませんでした。アカウント名、キーペア、IAM 権限を確認してください。',
    're-enter credentials when changing the destination':
      '接続先を変更した場合は認証情報を再入力してください',
    'enter both AK and SK together without whitespace':
      'AK と SK を空白なしで両方入力してください',
    'use an HTTPS endpoint without embedded credentials, query or fragment':
      '認証情報、クエリ、フラグメントを含まない HTTPS URL を指定してください',
  },
  de: {
    Operations: 'Betrieb',
    'Operations settings': 'Betriebseinstellungen',
    'Revision {revision}': 'Versionsstand {revision}',
    'Manage authentication, secret providers, and operational integrations.':
      'Authentifizierung, Geheimnisanbieter und Integrationen verwalten.',
    'Huawei Cloud': 'Huawei-Cloud-Konto',
    'Store one long-term AK/SK pair for the named Huawei Cloud account. Jobs using this provider receive the credentials at runtime.':
      'Ein dauerhaftes Schlüsselpaar für das Huawei-Cloud-Konto speichern. Jobs erhalten es zur Laufzeit.',
    'Account name': 'Kontoname',
    'Use the exact Huawei Cloud account name referenced by your DAG, not the IAM username.':
      'Den im DAG angegebenen Huawei-Cloud-Kontonamen verwenden, keinen IAM-Benutzernamen.',
    'Access Key ID (AK)': 'Zugriffsschlüssel-ID (AK)',
    'Secret Access Key (SK)': 'Geheimer Zugriffsschlüssel (SK)',
    'Checks the account name with Huawei Cloud IAM in China. This does not save changes or check billing permissions. Replace both keys together.':
      'Prüft den Kontonamen über Huawei Cloud IAM in China. Änderungen werden nicht gespeichert, Abrechnungsrechte nicht geprüft. Beide Schlüssel zusammen ersetzen.',
    'Enter the Huawei Cloud account name.': 'Huawei-Cloud-Kontonamen eingeben.',
    'Enter both AK and SK together.': 'AK und SK zusammen eingeben.',
    'Cloud tools': 'Cloud-Tools',
    'Connect to the cloud tools service with a test account.':
      'Cloud-Dienst mit einem Testkonto verbinden.',
    'Service URL': 'Dienst-URL',
    'The account name used when testing the connection.':
      'Kontoname für den Verbindungstest.',
    'Testing uses the account above. It does not save this form.':
      'Testet mit dem obigen Konto, ohne Änderungen zu speichern.',
    'Resolve a secret field through Vault AppRole authentication.':
      'Geheimnisfeld über Vault AppRole abrufen.',
    'Vault URL': 'Vault-URL',
    'Secret path': 'Pfad zum Geheimnis',
    'Secret field': 'Geheimnisfeld',
    'Role ID': 'Rollen-ID',
    'Secret ID': 'Geheimnis-ID',
    'Testing does not save this form.': 'Der Test speichert keine Änderungen.',
    'Custom secret': 'Eigenes Geheimnis',
    'Expose one named value as a custom secret provider.':
      'Ein benanntes Geheimnis für Workflows bereitstellen.',
    'Secret value': 'Geheimniswert',
    'Test provider': 'Anbieter testen',
    'Saved as enabled': 'Aktiv gespeichert',
    'Saved as disabled': 'Inaktiv gespeichert',
    'A value is stored. Leave blank to retain it, or enter a replacement.':
      'Ein Wert ist gespeichert. Zum Beibehalten leer lassen oder einen neuen Wert eingeben.',
    'The destination changed. Enter the credentials again.':
      'Das Ziel hat sich geändert. Zugangsdaten erneut eingeben.',
    'Secret values are write-only and are never returned.':
      'Geheimnisse können nur geschrieben werden. Gespeicherte Werte bleiben verborgen.',
    'Delete configuration': 'Konfiguration löschen',
    'Delete the configuration and stored credentials for {provider}? Server defaults will apply again.':
      'Konfiguration und Zugangsdaten für {provider} löschen? Danach gelten wieder die Servervorgaben.',
    '{provider} saved.': '{provider} gespeichert.',
    '{provider} configuration deleted.':
      'Konfiguration für {provider} gelöscht.',
    'Enter a value for {field}.': 'Wert für {field} eingeben.',
    'Settings changed on the server': 'Servereinstellungen geändert',
    'Operation failed': 'Vorgang fehlgeschlagen',
    'Your revision is stale and the change was not applied. Reload the latest settings; this discards unsaved form drafts, including entered secrets.':
      'Diese Revision ist veraltet. Die Änderung wurde nicht übernommen. Beim Neuladen gehen alle Entwürfe einschließlich eingegebener Geheimnisse verloren.',
    'Reload settings': 'Einstellungen neu laden',
    'Loading settings…': 'Einstellungen werden geladen…',
    'Saving settings…': 'Einstellungen werden gespeichert…',
    'Running test…': 'Test läuft…',
    'Deleting configuration…': 'Konfiguration wird gelöscht…',
    'Test completed.': 'Test abgeschlossen.',
    'Could not load operations settings.':
      'Betriebseinstellungen konnten nicht geladen werden.',
    'Could not save operations settings.':
      'Betriebseinstellungen konnten nicht gespeichert werden.',
    'Could not delete this configuration.':
      'Konfiguration konnte nicht gelöscht werden.',
    'The operation failed.': 'Vorgang fehlgeschlagen.',
    'The server returned invalid operations settings.':
      'Der Server lieferte ungültige Betriebseinstellungen.',
    'Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE on the server':
      'DAGU_OPS_DIR und DAGU_OPS_KEY_FILE auf dem Server konfigurieren',
    'Settings changed. Reload before editing.':
      'Einstellungen geändert. Vor der Bearbeitung neu laden.',
    'Settings could not be saved':
      'Einstellungen konnten nicht gespeichert werden',
    'Test failed. Check the endpoint, credentials, permissions and test target.':
      'Test fehlgeschlagen. Endpunkt, Zugangsdaten, Berechtigungen und Testziel prüfen.',
    'Credential lookup succeeded.': 'Zugangsdaten erfolgreich abgerufen.',
    'Secret value is configured.': 'Geheimniswert ist konfiguriert.',
    'Huawei Cloud IAM verified the account name and AK/SK.':
      'Huawei Cloud IAM hat Kontonamen und AK/SK bestätigt.',
    'IAM could not verify the Huawei Cloud account. Check the account name, key pair and IAM access.':
      'IAM konnte das Huawei-Cloud-Konto nicht bestätigen. Kontoname, Schlüsselpaar und IAM-Zugriff prüfen.',
    're-enter credentials when changing the destination':
      'Bei Zielwechsel Zugangsdaten erneut eingeben',
    'enter both AK and SK together without whitespace':
      'AK und SK zusammen ohne Leerzeichen eingeben',
    'use an HTTPS endpoint without embedded credentials, query or fragment':
      'HTTPS-URL ohne Zugangsdaten, Abfrage oder Fragment verwenden',
  },
  fr: {
    Operations: 'Exploitation',
    'Operations settings': 'Paramètres d’exploitation',
    'Revision {revision}': 'Révision {revision}',
    'Manage authentication, secret providers, and operational integrations.':
      'Gérez l’authentification, les fournisseurs de secrets et les intégrations.',
    'Huawei Cloud': 'Compte Huawei Cloud',
    'Store one long-term AK/SK pair for the named Huawei Cloud account. Jobs using this provider receive the credentials at runtime.':
      'Enregistrez une paire AK/SK à long terme pour le compte Huawei Cloud. Les tâches y accèdent à l’exécution.',
    'Account name': 'Nom du compte',
    'Use the exact Huawei Cloud account name referenced by your DAG, not the IAM username.':
      'Saisissez le nom du compte Huawei Cloud référencé dans le DAG. Le nom d’utilisateur IAM ne convient pas.',
    'Access Key ID (AK)': 'ID de clé d’accès (AK)',
    'Secret Access Key (SK)': 'Clé d’accès secrète (SK)',
    'Checks the account name with Huawei Cloud IAM in China. This does not save changes or check billing permissions. Replace both keys together.':
      'Vérifie le nom du compte avec Huawei Cloud IAM en Chine, sans enregistrer les modifications ni vérifier les droits de facturation. Remplacez les deux clés ensemble.',
    'Enter the Huawei Cloud account name.':
      'Saisissez le nom du compte Huawei Cloud.',
    'Enter both AK and SK together.': 'Saisissez les deux clés AK et SK.',
    'Cloud tools': 'Outils cloud',
    'Connect to the cloud tools service with a test account.':
      'Connectez le service cloud avec un compte de test.',
    'Service URL': 'URL du service',
    'The account name used when testing the connection.':
      'Nom du compte pour le test de connexion.',
    'Testing uses the account above. It does not save this form.':
      'Teste le compte ci-dessus sans enregistrer les modifications.',
    'Resolve a secret field through Vault AppRole authentication.':
      'Lisez un champ secret avec l’authentification Vault AppRole.',
    'Vault URL': 'URL de Vault',
    'Secret path': 'Chemin du secret',
    'Secret field': 'Champ du secret',
    'Role ID': 'ID du rôle',
    'Secret ID': 'ID du secret',
    'Testing does not save this form.':
      'Le test n’enregistre aucune modification.',
    'Custom secret': 'Secret personnalisé',
    'Expose one named value as a custom secret provider.':
      'Enregistrez un secret que les workflows peuvent référencer par son nom.',
    'Secret value': 'Valeur du secret',
    'Test provider': 'Tester le fournisseur',
    'Saved as enabled': 'Activé à l’enregistrement',
    'Saved as disabled': 'Désactivé à l’enregistrement',
    'A value is stored. Leave blank to retain it, or enter a replacement.':
      'Une valeur est enregistrée. Laissez le champ vide pour la conserver ou saisissez une nouvelle valeur.',
    'The destination changed. Enter the credentials again.':
      'La destination a changé. Saisissez à nouveau les identifiants.',
    'Secret values are write-only and are never returned.':
      'Les secrets sont en écriture seule et ne sont jamais renvoyés.',
    'Delete configuration': 'Supprimer la configuration',
    'Delete the configuration and stored credentials for {provider}? Server defaults will apply again.':
      'Supprimer la configuration et les identifiants de {provider} ? Les valeurs par défaut du serveur s’appliqueront à nouveau.',
    '{provider} saved.': 'Configuration de {provider} enregistrée.',
    '{provider} configuration deleted.':
      'Configuration de {provider} supprimée.',
    'Enter a value for {field}.': 'Saisissez une valeur pour {field}.',
    'Settings changed on the server': 'Paramètres du serveur modifiés',
    'Operation failed': 'Échec de l’opération',
    'Your revision is stale and the change was not applied. Reload the latest settings; this discards unsaved form drafts, including entered secrets.':
      'La révision est obsolète. La modification n’a pas été appliquée. Le rechargement efface les brouillons, y compris les secrets saisis.',
    'Reload settings': 'Recharger les paramètres',
    'Loading settings…': 'Chargement des paramètres…',
    'Saving settings…': 'Enregistrement des paramètres…',
    'Running test…': 'Test en cours…',
    'Deleting configuration…': 'Suppression de la configuration…',
    'Test completed.': 'Test terminé.',
    'Could not load operations settings.':
      'Impossible de charger les paramètres d’exploitation.',
    'Could not save operations settings.':
      'Impossible d’enregistrer les paramètres d’exploitation.',
    'Could not delete this configuration.':
      'Impossible de supprimer cette configuration.',
    'The operation failed.': 'Échec de l’opération.',
    'The server returned invalid operations settings.':
      'Le serveur a renvoyé des paramètres d’exploitation non valides.',
    'Configure DAGU_OPS_DIR and DAGU_OPS_KEY_FILE on the server':
      'Configurez DAGU_OPS_DIR et DAGU_OPS_KEY_FILE sur le serveur',
    'Settings changed. Reload before editing.':
      'Les paramètres ont changé. Rechargez-les avant toute modification.',
    'Settings could not be saved': 'Impossible d’enregistrer les paramètres',
    'Test failed. Check the endpoint, credentials, permissions and test target.':
      'Échec du test. Vérifiez le point de terminaison, les identifiants, les droits et la cible.',
    'Credential lookup succeeded.': 'Identifiants récupérés.',
    'Secret value is configured.': 'Valeur du secret configurée.',
    'Huawei Cloud IAM verified the account name and AK/SK.':
      'Huawei Cloud IAM a vérifié le nom du compte et la paire AK/SK.',
    'IAM could not verify the Huawei Cloud account. Check the account name, key pair and IAM access.':
      'IAM n’a pas pu vérifier le compte Huawei Cloud. Vérifiez son nom, la paire de clés et l’accès IAM.',
    're-enter credentials when changing the destination':
      'Saisissez à nouveau les identifiants après un changement de destination',
    'enter both AK and SK together without whitespace':
      'Saisissez AK et SK ensemble sans espaces',
    'use an HTTPS endpoint without embedded credentials, query or fragment':
      'Utilisez une URL HTTPS sans identifiants, paramètres ni fragment',
  },
});
