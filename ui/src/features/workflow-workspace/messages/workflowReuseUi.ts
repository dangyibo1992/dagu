// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Use a workflow template': 'Use a workflow template',
    'Start without a template': 'Start without a template',
    Destination: 'Destination',
    'Change template': 'Change template',
    'The copy starts disabled. Review its steps and settings before enabling it. Schedules, file watches, webhooks and restart policies are omitted.':
      'The copy starts disabled. Review its steps and settings before enabling it. Schedules, file watches, webhooks and restart policies are omitted.',
    'Copy step YAML': 'Copy step YAML',
    'Copy YAML for {step}': 'Copy YAML for {step}',
    'Paste under steps in the same YAML format. Check dependencies, inputs and secret references.':
      'Paste under steps in the same YAML format. Check dependencies, inputs and secret references.',
    'Share a saved workflow by adding template to its labels. Use secret references instead of credentials.':
      'Share a saved workflow by adding template to its labels. Use secret references instead of credentials.',
    'Current project': 'Current project',
    'Search templates': 'Search templates',
    'Cannot reuse this template. Check access and use one valid YAML document with steps, a template label and no aliases.':
      'Cannot reuse this template. Check access and use one valid YAML document with steps, a template label and no aliases.',
    'No templates found': 'No templates found',
    'The template changed or is unavailable. Select it again.':
      'The template changed or is unavailable. Select it again.',
    'A workflow with this name already exists.':
      'A workflow with this name already exists.',
    'Could not create the workflow. Check the name, access and YAML.':
      'Could not create the workflow. Check the name, access and YAML.',
  },
  'zh-CN': {
    'Use a workflow template': '使用工作流模板',
    'Start without a template': '不使用模板',
    Destination: '目标位置',
    'Change template': '更换模板',
    'The copy starts disabled. Review its steps and settings before enabling it. Schedules, file watches, webhooks and restart policies are omitted.':
      '副本默认禁用。启用前请检查步骤和配置。定时调度、文件监听、Webhook 和重启策略不会复制。',
    'Copy step YAML': '复制步骤 YAML',
    'Copy YAML for {step}': '复制 {step} 的 YAML',
    'Paste under steps in the same YAML format. Check dependencies, inputs and secret references.':
      '粘贴到相同 YAML 格式的 steps 下，核对依赖、输入和密钥引用。',
    'Share a saved workflow by adding template to its labels. Use secret references instead of credentials.':
      '给已保存的工作流添加 template 标签即可共享。请引用密钥，避免直接写入凭据。',
    'Current project': '当前项目',
    'Search templates': '搜索模板',
    'Cannot reuse this template. Check access and use one valid YAML document with steps, a template label and no aliases.':
      '无法复用此模板。请检查权限，并使用包含步骤和 template 标签、无别名的单个有效 YAML 文档。',
    'No templates found': '没有找到模板',
    'The template changed or is unavailable. Select it again.':
      '模板已变更或不可用，请重新选择。',
    'A workflow with this name already exists.': '同名工作流已存在。',
    'Could not create the workflow. Check the name, access and YAML.':
      '工作流创建失败。请检查名称、访问权限和 YAML。',
  },
  ja: {
    'Use a workflow template': 'ワークフローテンプレートを使用',
    'Start without a template': 'テンプレートを使わずに作成',
    Destination: '作成先',
    'Change template': 'テンプレートを変更',
    'The copy starts disabled. Review its steps and settings before enabling it. Schedules, file watches, webhooks and restart policies are omitted.':
      'コピーは無効な状態で作成されます。有効化する前にステップと設定を確認してください。スケジュール、ファイル監視、Webhook、再起動ポリシーは引き継がれません。',
    'Copy step YAML': 'ステップの YAML をコピー',
    'Copy YAML for {step}': '{step} の YAML をコピー',
    'Paste under steps in the same YAML format. Check dependencies, inputs and secret references.':
      '同じ YAML 形式の steps に貼り付け、依存関係、入力、シークレット参照を確認してください。',
    'Share a saved workflow by adding template to its labels. Use secret references instead of credentials.':
      '保存したワークフローに template ラベルを追加すると共有できます。認証情報は直接記入せず、シークレットを参照してください。',
    'Current project': '現在のプロジェクト',
    'Search templates': 'テンプレートを検索',
    'Cannot reuse this template. Check access and use one valid YAML document with steps, a template label and no aliases.':
      'このテンプレートは使用できません。権限を確認し、ステップと template ラベルを含む、エイリアスなしの有効な YAML 文書を 1 つ使用してください。',
    'No templates found': 'テンプレートが見つかりません',
    'The template changed or is unavailable. Select it again.':
      'テンプレートが変更されたか使用できません。選択し直してください。',
    'A workflow with this name already exists.':
      '同じ名前のワークフローが既に存在します。',
    'Could not create the workflow. Check the name, access and YAML.':
      'ワークフローを作成できませんでした。名前、権限、YAML を確認してください。',
  },
  de: {
    'Use a workflow template': 'Workflow-Vorlage verwenden',
    'Start without a template': 'Ohne Vorlage beginnen',
    Destination: 'Ziel',
    'Change template': 'Vorlage wechseln',
    'The copy starts disabled. Review its steps and settings before enabling it. Schedules, file watches, webhooks and restart policies are omitted.':
      'Die Kopie ist zunächst deaktiviert. Prüfen Sie vor der Aktivierung die Schritte und Einstellungen. Zeitpläne, Dateiüberwachung, Webhooks und Neustartrichtlinien werden ausgelassen.',
    'Copy step YAML': 'Schritt als YAML kopieren',
    'Copy YAML for {step}': 'YAML für {step} kopieren',
    'Paste under steps in the same YAML format. Check dependencies, inputs and secret references.':
      'Im selben YAML-Format unter steps einfügen. Prüfen Sie Abhängigkeiten, Eingaben und Secret-Verweise.',
    'Share a saved workflow by adding template to its labels. Use secret references instead of credentials.':
      'Teilen Sie einen gespeicherten Workflow mit dem Label template. Verwenden Sie Secret-Verweise statt direkter Zugangsdaten.',
    'Current project': 'Aktuelles Projekt',
    'Search templates': 'Vorlagen suchen',
    'Cannot reuse this template. Check access and use one valid YAML document with steps, a template label and no aliases.':
      'Vorlage nicht verfügbar. Prüfen Sie den Zugriff und verwenden Sie ein gültiges YAML-Dokument mit Schritten und dem Label template, ohne Aliase.',
    'No templates found': 'Keine Vorlagen gefunden',
    'The template changed or is unavailable. Select it again.':
      'Vorlage geändert oder nicht verfügbar. Wählen Sie sie erneut aus.',
    'A workflow with this name already exists.':
      'Ein Workflow mit diesem Namen existiert bereits.',
    'Could not create the workflow. Check the name, access and YAML.':
      'Erstellen fehlgeschlagen. Prüfen Sie Namen, Zugriffsrechte und YAML.',
  },
  fr: {
    'Use a workflow template': 'Utiliser un modèle de workflow',
    'Start without a template': 'Créer sans modèle',
    Destination: 'Emplacement cible',
    'Change template': 'Changer de modèle',
    'The copy starts disabled. Review its steps and settings before enabling it. Schedules, file watches, webhooks and restart policies are omitted.':
      'La copie est désactivée à la création. Vérifiez les étapes et les paramètres avant de l’activer. Les planifications, la surveillance de fichiers, les webhooks et les règles de redémarrage sont exclus.',
    'Copy step YAML': 'Copier le YAML de l’étape',
    'Copy YAML for {step}': 'Copier le YAML de {step}',
    'Paste under steps in the same YAML format. Check dependencies, inputs and secret references.':
      'Collez sous steps au même format YAML. Vérifiez les dépendances, les entrées et les références aux secrets.',
    'Share a saved workflow by adding template to its labels. Use secret references instead of credentials.':
      'Ajoutez le libellé template à un workflow enregistré pour le partager. Utilisez des références aux secrets plutôt que des identifiants en clair.',
    'Current project': 'Projet actuel',
    'Search templates': 'Rechercher des modèles',
    'Cannot reuse this template. Check access and use one valid YAML document with steps, a template label and no aliases.':
      'Modèle indisponible. Vérifiez les droits et utilisez un seul document YAML valide avec des étapes et le libellé template, sans alias.',
    'No templates found': 'Aucun modèle trouvé',
    'The template changed or is unavailable. Select it again.':
      'Le modèle a changé ou est indisponible. Sélectionnez-le à nouveau.',
    'A workflow with this name already exists.':
      'Un workflow du même nom existe déjà.',
    'Could not create the workflow. Check the name, access and YAML.':
      'Échec de la création du workflow. Vérifiez le nom, les droits et le YAML.',
  },
});
