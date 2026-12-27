// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Target step': 'Target step',
    'Upstream steps': 'Upstream steps',
    'These commands run for real and may change external systems.':
      'These commands run for real and may change external systems.',
    'Skip upstream steps': 'Skip upstream steps',
    'Reuse available outputs': 'Reuse available outputs',
    'Target + {count} checked': 'Target + {count} checked',
    'Target + all upstream ({count})': 'Target + all upstream ({count})',
    'Unchecked steps keep their earlier outputs if available.':
      'Unchecked steps keep their earlier outputs if available.',
  },
  'zh-CN': {
    'Target step': '目标步骤',
    'Upstream steps': '上游步骤',
    'These commands run for real and may change external systems.':
      '命令会实际执行，可能更改外部系统。',
    'Skip upstream steps': '跳过上游步骤',
    'Reuse available outputs': '复用已有输出',
    'Target + {count} checked': '目标及勾选的 {count} 个上游步骤',
    'Target + all upstream ({count})': '目标及全部 {count} 个上游步骤',
    'Unchecked steps keep their earlier outputs if available.':
      '未勾选的步骤将尽量复用之前的输出。',
  },
  ja: {
    'Target step': '対象ステップ',
    'Upstream steps': '上流ステップ',
    'These commands run for real and may change external systems.':
      'コマンドは実際に実行され、外部システムが変更される場合があります。',
    'Skip upstream steps': '上流ステップをスキップ',
    'Reuse available outputs': '利用可能な出力を再利用',
    'Target + {count} checked': '対象と選択した上流の {count} 件',
    'Target + all upstream ({count})': '対象と上流の全 {count} 件',
    'Unchecked steps keep their earlier outputs if available.':
      '選択しなかったステップは、利用可能な過去の出力を再利用します。',
  },
  de: {
    'Target step': 'Zielschritt',
    'Upstream steps': 'Vorgelagerte Schritte',
    'These commands run for real and may change external systems.':
      'Die Befehle werden ausgeführt und können externe Systeme verändern.',
    'Skip upstream steps': 'Vorgelagerte Schritte überspringen',
    'Reuse available outputs': 'Vorhandene Ausgaben nutzen',
    'Target + {count} checked': 'Ziel + Auswahl ({count})',
    'Target + all upstream ({count})': 'Ziel + alle Vorgänger ({count})',
    'Unchecked steps keep their earlier outputs if available.':
      'Abgewählte Schritte verwenden frühere Ausgaben, sofern verfügbar.',
  },
  fr: {
    'Target step': 'Étape cible',
    'Upstream steps': 'Étapes en amont',
    'These commands run for real and may change external systems.':
      'Ces commandes seront exécutées et peuvent modifier des systèmes externes.',
    'Skip upstream steps': 'Ignorer les étapes en amont',
    'Reuse available outputs': 'Réutiliser les sorties disponibles',
    'Target + {count} checked': 'Cible + sélection ({count})',
    'Target + all upstream ({count})': 'Cible + tout l’amont ({count})',
    'Unchecked steps keep their earlier outputs if available.':
      'Les étapes décochées réutilisent les sorties précédentes si elles sont disponibles.',
  },
});
