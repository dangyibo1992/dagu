// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from '@/features/workflow-workspace/messages/define';

export const feishuMessages = defineMessages({
  en: {
    'Uses the enterprise app configured in Operations.':
      'Uses the enterprise app configured in Operations.',
    'Work email': 'Work email',
    'Enter a valid work email for read-only notifications.':
      'Enter a valid work email for read-only notifications.',
    'Use the app configured in Operations. Ask an administrator for its IDs and connection status.':
      'Use the app configured in Operations. Ask an administrator for its IDs and connection status.',
    'Changing the bot URL drops the old signing secret. Enter the new secret if signing is enabled.':
      'Changing the bot URL drops the old signing secret. Enter the new secret if signing is enabled.',
    'Approval cards use a fixed layout. Choose an allowlisted waiting step in workflow notifications.':
      'Approval cards use a fixed layout. Choose an allowlisted waiting step in workflow notifications.',
    'Manage Feishu, Lark, Slack, email, webhook, Telegram, Teams and local command destinations.':
      'Manage Feishu, Lark, Slack, email, webhook, Telegram, Teams and local command destinations.',
    'Message template': 'Message template',
    Feishu: 'Feishu',
    Lark: 'Lark',
    Platform: 'Platform',
    'Delivery mode': 'Delivery mode',
    'Enterprise app': 'Enterprise app',
    'Custom bot webhook': 'Custom bot webhook',
    'Message format': 'Message format',
    'Plain text': 'Plain text',
    'Rich text': 'Rich text',
    'Notification card': 'Notification card',
    'Approval card': 'Approval card',
    'App ID': 'App ID',
    'Tenant key': 'Tenant key',
    Recipient: 'Recipient',
    Group: 'Group',
    Person: 'Person',
    'Group chat ID': 'Group chat ID',
    'Open ID': 'Open ID',
    'Bot webhook URL': 'Bot webhook URL',
    'Signing secret (optional)': 'Signing secret (optional)',
    'Leave blank to keep the saved value':
      'Leave blank to keep the saved value',
    'Remove saved signing secret': 'Remove saved signing secret',
    'Sample preview': 'Sample preview',
    'Approval step': 'Approval step',
    'Select a waiting step': 'Select a waiting step',
    'No eligible approval steps found.': 'No eligible approval steps found.',
    'Custom bots cannot receive approval actions.':
      'Custom bots cannot receive approval actions.',
    'Invalid signing secret.': 'Invalid signing secret.',
    'Enter a group chat ID starting with oc_.':
      'Enter a group chat ID starting with oc_.',
    'Enter a personal Open ID starting with ou_.':
      'Enter a personal Open ID starting with ou_.',
    'Enter the app ID and tenant key from Operations.':
      'Enter the app ID and tenant key from Operations.',
    'Enter an official bot URL for this platform.':
      'Enter an official bot URL for this platform.',
    'Use only the listed variables and up to 4096 bytes.':
      'Use only the listed variables and up to 4096 bytes.',
    'Send a read-only sample to {destination}?':
      'Send a read-only sample to {destination}?',
    'Only one approval destination is allowed per step.':
      'Only one approval destination is allowed per step.',
    'Enable Waiting in workflow events before saving an approval route.':
      'Enable Waiting in workflow events before saving an approval route.',
    'This channel is disabled. Enable it in Channels.':
      'This channel is disabled. Enable it in Channels.',
    'Only Waiting events for an allowlisted step can request approval.':
      'Only Waiting events for an allowlisted step can request approval.',
    'Read-only notifications. Choose an app approval card to enable decisions.':
      'Read-only notifications. Choose an app approval card to enable decisions.',
  },
  'zh-CN': {
    'Uses the enterprise app configured in Operations.':
      '使用运维设置中的企业应用。',
    'Work email': '企业邮箱',
    'Enter a valid work email for read-only notifications.':
      '请输入有效的企业邮箱，仅用于普通通知。',
    'Use the app configured in Operations. Ask an administrator for its IDs and connection status.':
      '使用系统管理中配置的应用。请向管理员确认应用 ID、租户标识和连接状态。',
    'Changing the bot URL drops the old signing secret. Enter the new secret if signing is enabled.':
      '更换机器人地址会清除原签名密钥。启用签名后，请输入新密钥。',
    'Approval cards use a fixed layout. Choose an allowlisted waiting step in workflow notifications.':
      '审批卡片采用固定格式。请在工作流通知中选择允许列表里的审批步骤。',
    'Manage Feishu, Lark, Slack, email, webhook, Telegram, Teams and local command destinations.':
      '管理飞书、Lark、Slack、邮件、Webhook、Telegram、Teams 和本地命令通知目标。',
    'Message template': '消息模板',
    Feishu: '飞书',
    Lark: 'Lark',
    Platform: '平台',
    'Delivery mode': '发送方式',
    'Enterprise app': '企业自建应用',
    'Custom bot webhook': '自定义机器人 Webhook',
    'Message format': '消息格式',
    'Plain text': '纯文本',
    'Rich text': '富文本',
    'Notification card': '通知卡片',
    'Approval card': '审批卡片',
    'App ID': '应用 ID',
    'Tenant key': '租户标识',
    Recipient: '接收者',
    Group: '群聊',
    Person: '个人',
    'Group chat ID': '群聊 ID',
    'Open ID': '用户 Open ID',
    'Bot webhook URL': '机器人 Webhook 地址',
    'Signing secret (optional)': '签名密钥（可选）',
    'Leave blank to keep the saved value': '留空保留已保存的值',
    'Remove saved signing secret': '清除已保存的签名密钥',
    'Sample preview': '示例预览',
    'Approval step': '审批步骤',
    'Select a waiting step': '选择等待审批的步骤',
    'No eligible approval steps found.': '未找到符合条件的审批步骤。',
    'Custom bots cannot receive approval actions.':
      '自定义机器人不支持交互式审批。',
    'Invalid signing secret.': '签名密钥无效。',
    'Enter a group chat ID starting with oc_.': '请输入以 oc_ 开头的群聊 ID。',
    'Enter a personal Open ID starting with ou_.':
      '请输入以 ou_ 开头的个人 Open ID。',
    'Enter the app ID and tenant key from Operations.':
      '请输入系统管理中配置的应用 ID 和租户标识。',
    'Enter an official bot URL for this platform.':
      '请输入对应平台的官方机器人地址。',
    'Use only the listed variables and up to 4096 bytes.':
      '只支持所列变量，长度上限为 4096 字节。',
    'Send a read-only sample to {destination}?':
      '将只读测试消息发送到 {destination}？',
    'Only one approval destination is allowed per step.':
      '每个审批步骤只能指定一个审批目标。',
    'Enable Waiting in workflow events before saving an approval route.':
      '保存审批规则前，请在工作流事件中勾选“等待”。',
    'This channel is disabled. Enable it in Channels.':
      '此渠道已停用，请先在渠道管理中启用。',
    'Only Waiting events for an allowlisted step can request approval.':
      '仅允许列表中步骤的等待事件可触发审批。',
    'Read-only notifications. Choose an app approval card to enable decisions.':
      '此渠道仅发送通知。需要审批时，请选择应用审批卡片。',
  },
  ja: {
    'Uses the enterprise app configured in Operations.':
      '運用設定の企業アプリを使用します。',
    'Work email': '勤務先メール',
    'Enter a valid work email for read-only notifications.':
      '通知専用の有効な勤務先メールを入力してください。',
    'Use the app configured in Operations. Ask an administrator for its IDs and connection status.':
      '運用設定のアプリを使用します。ID と接続状態は管理者に確認してください。',
    'Changing the bot URL drops the old signing secret. Enter the new secret if signing is enabled.':
      'URL を変更すると以前の署名シークレットが削除されます。署名が有効なら新しい値を入力してください。',
    'Approval cards use a fixed layout. Choose an allowlisted waiting step in workflow notifications.':
      '承認カードは固定形式です。ワークフロー通知で許可済みの承認ステップを選択してください。',
    'Manage Feishu, Lark, Slack, email, webhook, Telegram, Teams and local command destinations.':
      'Feishu、Lark、Slack、メール、Webhook、Telegram、Teams とローカルコマンドの送信先を管理します。',
    'Message template': 'メッセージテンプレート',
    Feishu: 'Feishu',
    Lark: 'Lark',
    Platform: 'プラットフォーム',
    'Delivery mode': '配信方法',
    'Enterprise app': '企業アプリ',
    'Custom bot webhook': 'カスタムボットの Webhook',
    'Message format': 'メッセージ形式',
    'Plain text': 'プレーンテキスト',
    'Rich text': 'リッチテキスト',
    'Notification card': '通知カード',
    'Approval card': '承認カード',
    'App ID': 'アプリ ID',
    'Tenant key': 'テナントキー',
    Recipient: '送信先',
    Group: 'グループ',
    Person: '個人',
    'Group chat ID': 'グループチャット ID',
    'Open ID': 'Open ID',
    'Bot webhook URL': 'ボットの Webhook URL',
    'Signing secret (optional)': '署名シークレット（任意）',
    'Leave blank to keep the saved value': '空欄の場合は保存済みの値を保持',
    'Remove saved signing secret': '保存済みの署名シークレットを削除',
    'Sample preview': 'サンプルプレビュー',
    'Approval step': '承認ステップ',
    'Select a waiting step': '承認待ちステップを選択',
    'No eligible approval steps found.': '対象の承認ステップがありません。',
    'Custom bots cannot receive approval actions.':
      'カスタムボットは承認操作を受信できません。',
    'Invalid signing secret.': '署名シークレットが無効です。',
    'Enter a group chat ID starting with oc_.':
      'oc_ で始まるグループ ID を入力してください。',
    'Enter a personal Open ID starting with ou_.':
      'ou_ で始まる Open ID を入力してください。',
    'Enter the app ID and tenant key from Operations.':
      '運用設定のアプリ ID とテナントキーを入力してください。',
    'Enter an official bot URL for this platform.':
      'このプラットフォームの公式ボット URL を入力してください。',
    'Use only the listed variables and up to 4096 bytes.':
      '一覧の変数のみ使用できます。上限は 4096 バイトです。',
    'Send a read-only sample to {destination}?':
      '{destination} に閲覧専用のサンプルを送信しますか？',
    'Only one approval destination is allowed per step.':
      '各ステップの承認先は 1 つまでです。',
    'Enable Waiting in workflow events before saving an approval route.':
      '承認ルールを保存する前に待機イベントを有効にしてください。',
    'This channel is disabled. Enable it in Channels.':
      'チャンネル管理で有効にしてください。',
    'Only Waiting events for an allowlisted step can request approval.':
      '許可したステップの待機イベントだけが承認を要求できます。',
    'Read-only notifications. Choose an app approval card to enable decisions.':
      '通知専用です。承認にはアプリの承認カードを選択してください。',
  },
  de: {
    'Uses the enterprise app configured in Operations.':
      'Nutzt die im Betrieb konfigurierte Unternehmens-App.',
    'Work email': 'Geschäftliche E-Mail',
    'Enter a valid work email for read-only notifications.':
      'Gültige geschäftliche E-Mail für reine Benachrichtigungen eingeben.',
    'Use the app configured in Operations. Ask an administrator for its IDs and connection status.':
      'Die konfigurierte App verwenden. IDs und Verbindungsstatus beim Administrator erfragen.',
    'Changing the bot URL drops the old signing secret. Enter the new secret if signing is enabled.':
      'Beim Ändern der Bot-URL wird der alte Schlüssel entfernt. Bei aktiver Signatur den neuen Schlüssel eingeben.',
    'Approval cards use a fixed layout. Choose an allowlisted waiting step in workflow notifications.':
      'Genehmigungskarten haben ein festes Format. Einen zugelassenen Schritt in den Workflow-Benachrichtigungen auswählen.',
    'Manage Feishu, Lark, Slack, email, webhook, Telegram, Teams and local command destinations.':
      'Ziele für Feishu, Lark, Slack, E-Mail, Webhooks, Telegram, Teams und lokale Befehle verwalten.',
    'Message template': 'Nachrichtenvorlage',
    Feishu: 'Feishu',
    Lark: 'Lark',
    Platform: 'Plattform',
    'Delivery mode': 'Versandart',
    'Enterprise app': 'Unternehmens-App',
    'Custom bot webhook': 'Webhook für eigenen Bot',
    'Message format': 'Nachrichtenformat',
    'Plain text': 'Nur Text',
    'Rich text': 'Rich Text',
    'Notification card': 'Benachrichtigungskarte',
    'Approval card': 'Genehmigungskarte',
    'App ID': 'App-ID',
    'Tenant key': 'Mandantenschlüssel',
    Recipient: 'Empfänger',
    Group: 'Gruppe',
    Person: 'Person',
    'Group chat ID': 'Gruppenchat-ID',
    'Open ID': 'Open ID',
    'Bot webhook URL': 'Bot-Webhook-URL',
    'Signing secret (optional)': 'Signaturschlüssel (optional)',
    'Leave blank to keep the saved value':
      'Leer lassen, um den Wert zu behalten',
    'Remove saved signing secret': 'Gespeicherten Signaturschlüssel entfernen',
    'Sample preview': 'Beispielvorschau',
    'Approval step': 'Genehmigungsschritt',
    'Select a waiting step': 'Wartenden Schritt wählen',
    'No eligible approval steps found.':
      'Keine passenden Genehmigungsschritte gefunden.',
    'Custom bots cannot receive approval actions.':
      'Eigene Bots unterstützen keine Genehmigungen.',
    'Invalid signing secret.': 'Ungültiger Signaturschlüssel.',
    'Enter a group chat ID starting with oc_.':
      'Eine Gruppen-ID mit oc_ eingeben.',
    'Enter a personal Open ID starting with ou_.':
      'Eine Open ID mit ou_ eingeben.',
    'Enter the app ID and tenant key from Operations.':
      'App-ID und Mandantenschlüssel aus den Betriebseinstellungen eingeben.',
    'Enter an official bot URL for this platform.':
      'Offizielle Bot-URL dieser Plattform eingeben.',
    'Use only the listed variables and up to 4096 bytes.':
      'Nur aufgeführte Variablen und maximal 4096 Byte verwenden.',
    'Send a read-only sample to {destination}?':
      'Schreibgeschütztes Beispiel an {destination} senden?',
    'Only one approval destination is allowed per step.':
      'Pro Schritt ist nur ein Genehmigungsziel zulässig.',
    'Enable Waiting in workflow events before saving an approval route.':
      'Vor dem Speichern das Warteereignis aktivieren.',
    'This channel is disabled. Enable it in Channels.':
      'Diesen Kanal unter Kanäle aktivieren.',
    'Only Waiting events for an allowlisted step can request approval.':
      'Nur Warteereignisse zugelassener Schritte können Genehmigungen anfordern.',
    'Read-only notifications. Choose an app approval card to enable decisions.':
      'Nur Benachrichtigungen. Für Entscheidungen eine App-Genehmigungskarte auswählen.',
  },
  fr: {
    'Uses the enterprise app configured in Operations.':
      'Utilise l’application d’entreprise configurée dans les opérations.',
    'Work email': 'E-mail professionnel',
    'Enter a valid work email for read-only notifications.':
      'Saisissez une adresse professionnelle valide pour les notifications en lecture seule.',
    'Use the app configured in Operations. Ask an administrator for its IDs and connection status.':
      'Utilisez l’application configurée. Demandez ses identifiants et son état de connexion à l’administrateur.',
    'Changing the bot URL drops the old signing secret. Enter the new secret if signing is enabled.':
      'La modification de l’URL supprime le secret précédent. Saisissez le nouveau secret si la signature est activée.',
    'Approval cards use a fixed layout. Choose an allowlisted waiting step in workflow notifications.':
      'Les cartes d’approbation ont un format fixe. Choisissez une étape autorisée dans les notifications du workflow.',
    'Manage Feishu, Lark, Slack, email, webhook, Telegram, Teams and local command destinations.':
      'Gérez les destinations Feishu, Lark, Slack, e-mail, webhook, Telegram, Teams et commandes locales.',
    'Message template': 'Modèle de message',
    Feishu: 'Feishu',
    Lark: 'Lark',
    Platform: 'Plateforme',
    'Delivery mode': 'Mode d’envoi',
    'Enterprise app': 'Application d’entreprise',
    'Custom bot webhook': 'Webhook de robot personnalisé',
    'Message format': 'Format de message',
    'Plain text': 'Texte brut',
    'Rich text': 'Texte enrichi',
    'Notification card': 'Carte de notification',
    'Approval card': 'Carte d’approbation',
    'App ID': 'ID de l’application',
    'Tenant key': 'Clé du locataire',
    Recipient: 'Destinataire',
    Group: 'Groupe',
    Person: 'Personne',
    'Group chat ID': 'ID du groupe',
    'Open ID': 'Open ID',
    'Bot webhook URL': 'URL du webhook du robot',
    'Signing secret (optional)': 'Secret de signature (facultatif)',
    'Leave blank to keep the saved value':
      'Laisser vide pour conserver la valeur',
    'Remove saved signing secret': 'Supprimer le secret enregistré',
    'Sample preview': 'Aperçu',
    'Approval step': 'Étape d’approbation',
    'Select a waiting step': 'Choisir une étape en attente',
    'No eligible approval steps found.':
      'Aucune étape d’approbation compatible.',
    'Custom bots cannot receive approval actions.':
      'Les robots personnalisés ne permettent pas les approbations.',
    'Invalid signing secret.': 'Secret de signature incorrect.',
    'Enter a group chat ID starting with oc_.':
      'Saisissez un ID de groupe commençant par oc_.',
    'Enter a personal Open ID starting with ou_.':
      'Saisissez un Open ID commençant par ou_.',
    'Enter the app ID and tenant key from Operations.':
      'Saisissez l’ID de l’application et la clé du locataire configurés dans les paramètres.',
    'Enter an official bot URL for this platform.':
      'Saisissez l’URL officielle du robot pour cette plateforme.',
    'Use only the listed variables and up to 4096 bytes.':
      'Utilisez uniquement les variables indiquées et 4096 octets au maximum.',
    'Send a read-only sample to {destination}?':
      'Envoyer un exemple en lecture seule à {destination} ?',
    'Only one approval destination is allowed per step.':
      'Une seule destination est autorisée par étape d’approbation.',
    'Enable Waiting in workflow events before saving an approval route.':
      'Activez l’événement d’attente avant d’enregistrer la règle.',
    'This channel is disabled. Enable it in Channels.':
      'Activez ce canal dans la liste des canaux.',
    'Only Waiting events for an allowlisted step can request approval.':
      'Seuls les événements d’attente des étapes autorisées peuvent demander une approbation.',
    'Read-only notifications. Choose an app approval card to enable decisions.':
      'Notifications en lecture seule. Choisissez une carte d’approbation pour les décisions.',
  },
});
