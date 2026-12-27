// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'At capacity': 'At capacity',
    'Free slots': 'Free slots',
    'Capacity unknown': 'Capacity unknown',
    'Sort queues': 'Sort queues',
    'Most queued first': 'Most queued first',
    'Highest utilization first': 'Highest utilization first',
    'Scheduling is paused. Queued runs will wait until it resumes.':
      'Scheduling is paused. Queued runs will wait until it resumes.',
  },
  'zh-CN': {
    'At capacity': '已满载',
    'Free slots': '空闲并发数',
    'Capacity unknown': '并发上限未知',
    'Sort queues': '队列排序',
    'Most queued first': '排队数量从多到少',
    'Highest utilization first': '使用率从高到低',
    'Scheduling is paused. Queued runs will wait until it resumes.':
      '调度已暂停，排队中的任务将等待调度恢复。',
  },
  ja: {
    'At capacity': '上限到達',
    'Free slots': '空き枠',
    'Capacity unknown': '同時実行上限は不明',
    'Sort queues': 'キューの並べ替え',
    'Most queued first': '待機数が多い順',
    'Highest utilization first': '使用率が高い順',
    'Scheduling is paused. Queued runs will wait until it resumes.':
      'スケジューラーは一時停止中です。キュー内の実行は再開まで待機します。',
  },
  de: {
    'At capacity': 'Ausgelastet',
    'Free slots': 'Freie Plätze',
    'Capacity unknown': 'Kapazität unbekannt',
    'Sort queues': 'Warteschlangen sortieren',
    'Most queued first': 'Meiste wartende Läufe zuerst',
    'Highest utilization first': 'Höchste Auslastung zuerst',
    'Scheduling is paused. Queued runs will wait until it resumes.':
      'Die Planung ist pausiert. Eingereihte Läufe warten bis zur Fortsetzung.',
  },
  fr: {
    'At capacity': 'À pleine capacité',
    'Free slots': 'Places libres',
    'Capacity unknown': 'Capacité inconnue',
    'Sort queues': 'Trier les files',
    'Most queued first': 'Nombre en attente décroissant',
    'Highest utilization first': 'Taux d’utilisation décroissant',
    'Scheduling is paused. Queued runs will wait until it resumes.':
      'La planification est suspendue. Les exécutions en file attendent sa reprise.',
  },
});
