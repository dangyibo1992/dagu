// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export const connectionDetailUi = defineMessages({
  en: {
    'Testing connection…': 'Testing connection…',
    '{passed} of {total} checks passed': '{passed} of {total} checks passed',
    'No service checks returned': 'No service checks returned',
    'May change data': 'May change data',
  },
  'zh-CN': {
    'Testing connection…': '正在测试连接…',
    '{passed} of {total} checks passed': '已通过 {passed}/{total} 项检查',
    'No service checks returned': '未返回服务检查结果',
    'May change data': '可能修改数据',
  },
  ja: {
    'Testing connection…': '接続をテスト中…',
    '{passed} of {total} checks passed':
      '{total} 件中 {passed} 件のチェックに合格',
    'No service checks returned': 'サービスのチェック結果はありません',
    'May change data': 'データを変更する可能性あり',
  },
  de: {
    'Testing connection…': 'Verbindung wird getestet…',
    '{passed} of {total} checks passed':
      '{passed} von {total} Prüfungen bestanden',
    'No service checks returned':
      'Keine Ergebnisse der Dienstprüfungen erhalten',
    'May change data': 'Kann Daten ändern',
  },
  fr: {
    'Testing connection…': 'Test de la connexion en cours…',
    '{passed} of {total} checks passed':
      '{passed} vérifications réussies sur {total}',
    'No service checks returned': 'Aucun résultat de vérification des services',
    'May change data': 'Peut modifier des données',
  },
});

export default connectionDetailUi;
