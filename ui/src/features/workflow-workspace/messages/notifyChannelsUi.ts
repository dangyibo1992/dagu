// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Password configured': 'Password configured',
    'Refresh token configured': 'Refresh token configured',
    'Client secret configured': 'Client secret configured',
    'Service-account JSON': 'Service-account JSON',
    'Service-account JSON configured': 'Service-account JSON configured',
    'Failed to save email delivery': 'Failed to save email delivery',
    'Email delivery saved': 'Email delivery saved',
    'Failed to save channel': 'Failed to save channel',
    'Failed to delete channel': 'Failed to delete channel',
    'Not used by email delivery': 'Not used by email delivery',
    'Command hidden': 'Command hidden',
    'Confirm test delivery': 'Confirm test delivery',
    'Testing runs the saved command on the selected server.':
      'Testing runs the saved command on the selected server.',
    'This sends a real test message to the saved destination.':
      'This sends a real test message to the saved destination.',
    'The channel will stay disabled after the test.':
      'The channel will stay disabled after the test.',
    'Email channels using this sender · {count}':
      'Email channels using this sender · {count}',
  },
  'zh-CN': {
    'Password configured': '已配置密码',
    'Refresh token configured': '已配置刷新令牌',
    'Client secret configured': '已配置客户端密钥',
    'Service-account JSON': '服务账号 JSON',
    'Service-account JSON configured': '已配置服务账号 JSON',
    'Failed to save email delivery':
      '无法保存邮件发送配置，请检查发件设置和凭据。',
    'Email delivery saved': '邮件发送配置已保存',
    'Failed to save channel': '无法保存通知通道',
    'Failed to delete channel': '无法删除通知通道',
    'Not used by email delivery': '当前邮件发送未使用此连接',
    'Command hidden': '已隐藏命令',
    'Confirm test delivery': '确认发送测试通知',
    'Testing runs the saved command on the selected server.':
      '测试会在所选服务器上执行已保存的命令。',
    'This sends a real test message to the saved destination.':
      '测试消息将实际发送至已保存的目标。',
    'The channel will stay disabled after the test.':
      '测试后此渠道仍保持停用。',
    'Email channels using this sender · {count}':
      '共用此发件配置的邮件渠道 · {count}',
  },
  ja: {
    'Password configured': 'パスワード設定済み',
    'Refresh token configured': '更新トークン設定済み',
    'Client secret configured': 'クライアントシークレット設定済み',
    'Service-account JSON': 'サービスアカウント JSON',
    'Service-account JSON configured': 'サービスアカウント JSON 設定済み',
    'Failed to save email delivery':
      'メール配信を保存できません。送信設定と認証情報をご確認ください。',
    'Email delivery saved': 'メール配信設定を保存しました',
    'Failed to save channel': 'チャンネルを保存できませんでした',
    'Failed to delete channel': 'チャンネルを削除できませんでした',
    'Not used by email delivery': 'メール配信には未使用',
    'Command hidden': 'コマンドは非表示です',
    'Confirm test delivery': 'テスト送信の確認',
    'Testing runs the saved command on the selected server.':
      'テストすると、選択したサーバーで保存済みのコマンドが実行されます。',
    'This sends a real test message to the saved destination.':
      '保存済みの宛先にテストメッセージが実際に送信されます。',
    'The channel will stay disabled after the test.':
      'テスト後もチャンネルは無効のままです。',
    'Email channels using this sender · {count}':
      'この送信設定を使うメールチャンネル · {count}',
  },
  de: {
    'Password configured': 'Passwort hinterlegt',
    'Refresh token configured': 'Aktualisierungstoken hinterlegt',
    'Client secret configured': 'Clientgeheimnis hinterlegt',
    'Service-account JSON': 'Dienstkonto-JSON',
    'Service-account JSON configured': 'Dienstkonto-JSON hinterlegt',
    'Failed to save email delivery':
      'Versand nicht gespeichert. Bitte Absender und Zugangsdaten prüfen.',
    'Email delivery saved': 'E-Mail-Versand gespeichert',
    'Failed to save channel': 'Kanal konnte nicht gespeichert werden',
    'Failed to delete channel': 'Kanal konnte nicht gelöscht werden',
    'Not used by email delivery': 'Nicht für den E-Mail-Versand verwendet',
    'Command hidden': 'Befehl ausgeblendet',
    'Confirm test delivery': 'Testversand bestätigen',
    'Testing runs the saved command on the selected server.':
      'Der Test führt den gespeicherten Befehl auf dem ausgewählten Server aus.',
    'This sends a real test message to the saved destination.':
      'Eine echte Testnachricht wird an das gespeicherte Ziel gesendet.',
    'The channel will stay disabled after the test.':
      'Der Kanal bleibt nach dem Test deaktiviert.',
    'Email channels using this sender · {count}':
      'E-Mail-Kanäle mit diesem Absender · {count}',
  },
  fr: {
    'Password configured': 'Mot de passe configuré',
    'Refresh token configured': 'Jeton de renouvellement configuré',
    'Client secret configured': 'Secret client configuré',
    'Service-account JSON': 'JSON du compte de service',
    'Service-account JSON configured': 'JSON du compte de service configuré',
    'Failed to save email delivery':
      'Enregistrement impossible. Vérifiez les paramètres et les identifiants.',
    'Email delivery saved': 'Paramètres d’envoi enregistrés',
    'Failed to save channel': 'Impossible d’enregistrer le canal',
    'Failed to delete channel': 'Impossible de supprimer le canal',
    'Not used by email delivery': 'Connexion non utilisée pour les e-mails',
    'Command hidden': 'Commande masquée',
    'Confirm test delivery': 'Confirmer l’envoi du test',
    'Testing runs the saved command on the selected server.':
      'Le test exécute la commande enregistrée sur le serveur sélectionné.',
    'This sends a real test message to the saved destination.':
      'Un message de test sera réellement envoyé à la destination enregistrée.',
    'The channel will stay disabled after the test.':
      'Le canal restera désactivé après le test.',
    'Email channels using this sender · {count}':
      'Canaux utilisant cet expéditeur · {count}',
  },
});
