// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Queue activity': 'Queue activity',
    'With queued runs': 'With queued runs',
    'No matching queues': 'No matching queues',
    'Queue {name}': 'Queue {name}',
    '{selected} selected of {loaded} loaded':
      '{selected} selected of {loaded} loaded',
    '{count} loaded': '{count} loaded',
    'Running ({count})': 'Running ({count})',
    'Queued ({count})': 'Queued ({count})',
    'Checked {time}': 'Checked {time}',
    'Failed to load queued items.': 'Failed to load queued items.',
    'Failed to dequeue DAG run': 'Failed to dequeue DAG run',
    'DAG run is already gone from the queue.':
      'DAG run is already gone from the queue.',
    'DAG run already left the queue.': 'DAG run already left the queue.',
    'Failed to refresh queue data.': 'Failed to refresh queue data.',
    'Cannot start': 'Cannot start',
    'Max Concurrency Reached': 'Max Concurrency Reached',
    'The DAG-run cannot start because the queue active-run concurrency limit has been reached.':
      'The DAG-run cannot start because the queue active-run concurrency limit has been reached.',
    'The queue active-run concurrency limit has been reached.':
      'The queue active-run concurrency limit has been reached.',
    'Worker assignment unavailable': 'Worker assignment unavailable',
    'Worker dispatch unavailable': 'Worker dispatch unavailable',
    'Queue state unavailable': 'Queue state unavailable',
    'Run liveness unavailable': 'Run liveness unavailable',
    'Startup not observed': 'Startup not observed',
    'Start status unknown': 'Start status unknown',
    'Concurrency status unknown': 'Concurrency status unknown',
    'Concurrency not ready': 'Concurrency not ready',
    'Worker readiness unknown': 'Worker readiness unknown',
    'Worker not ready': 'Worker not ready',
    'Queue not ready': 'Queue not ready',
    'Run record status unknown': 'Run record status unknown',
    'Run record not ready': 'Run record not ready',
    'Worker assignment status unknown': 'Worker assignment status unknown',
    'Worker assignment not ready': 'Worker assignment not ready',
    'Startup status unknown': 'Startup status unknown',
    'Condition status unknown': 'Condition status unknown',
    'Condition not ready': 'Condition not ready',
    'No Matching Worker': 'No Matching Worker',
    'No Healthy Worker': 'No Healthy Worker',
    'The DAG-run cannot start because no healthy worker matches the required selector.':
      'The DAG-run cannot start because no healthy worker matches the required selector.',
    'The DAG-run cannot start because no healthy distributed worker is available.':
      'The DAG-run cannot start because no healthy distributed worker is available.',
    'Worker availability is still being checked.':
      'Worker availability is still being checked.',
    'Worker State Unknown': 'Worker State Unknown',
    'Worker assignment is already pending.':
      'Worker assignment is already pending.',
    'The DAG-run is waiting while Dagu assigns it to a worker.':
      'The DAG-run is waiting while Dagu assigns it to a worker.',
    'Dagu cannot determine whether worker assignment can proceed.':
      'Dagu cannot determine whether worker assignment can proceed.',
    'Worker assignment is temporarily unavailable.':
      'Worker assignment is temporarily unavailable.',
    'The DAG-run cannot start because its queued attempt identity is incomplete.':
      'The DAG-run cannot start because its queued attempt identity is incomplete.',
    'The queued attempt is missing the identity required for worker assignment.':
      'The queued attempt is missing the identity required for worker assignment.',
    'The DAG-run cannot start because its persisted DAG snapshot could not be read.':
      'The DAG-run cannot start because its persisted DAG snapshot could not be read.',
    'The queued attempt exists, but its DAG snapshot is unavailable.':
      'The queued attempt exists, but its DAG snapshot is unavailable.',
    'No healthy worker matches the required worker selector.':
      'No healthy worker matches the required worker selector.',
    'No healthy distributed worker is available.':
      'No healthy distributed worker is available.',
    'Dagu attempted worker assignment, but assignment is temporarily unavailable.':
      'Dagu attempted worker assignment, but assignment is temporarily unavailable.',
    'Worker dispatch is temporarily unavailable.':
      'Worker dispatch is temporarily unavailable.',
    'The DAG-run cannot start because local launch failed before startup was observed.':
      'The DAG-run cannot start because local launch failed before startup was observed.',
    'Local launch failed before any started signal was observed.':
      'Local launch failed before any started signal was observed.',
    'The Dagu executable that launches DAG-runs does not exist.':
      'The Dagu executable that launches DAG-runs does not exist.',
    'Dagu attempted to start the DAG-run but has not observed a heartbeat, lease, or status transition.':
      'Dagu attempted to start the DAG-run but has not observed a heartbeat, lease, or status transition.',
    'No started signal was observed after the startup wait window.':
      'No started signal was observed after the startup wait window.',
    'Dagu could not check run liveness while waiting for startup.':
      'Dagu could not check run liveness while waiting for startup.',
    'The DAG-run cannot start because queue state could not be checked.':
      'The DAG-run cannot start because queue state could not be checked.',
    'Dagu could not inspect queue state needed for dispatch.':
      'Dagu could not inspect queue state needed for dispatch.',
    'No healthy matching worker runs agent.run. Upgrade the matching workers.':
      'No healthy matching worker runs agent.run. Upgrade the matching workers.',
    'No healthy matching worker supports connections. Upgrade the matching workers.':
      'No healthy matching worker supports connections. Upgrade the matching workers.',
    'The DAG-run cannot start because it has an agent.run step, and no healthy matching worker runs agent.run. Upgrade the matching workers.':
      'The DAG-run cannot start because it has an agent.run step, and no healthy matching worker runs agent.run. Upgrade the matching workers.',
    'The DAG-run cannot start because it belongs to another project than the default one, and every healthy matching worker runs a Dagu version without projects, or has projects off. Upgrade the matching workers and turn projects on.':
      'The DAG-run cannot start because it belongs to another project than the default one, and every healthy matching worker runs a Dagu version without projects, or has projects off. Upgrade the matching workers and turn projects on.',
    "No healthy matching worker runs other projects' runs. Upgrade the matching workers and turn projects on.":
      "No healthy matching worker runs other projects' runs. Upgrade the matching workers and turn projects on.",
    'The DAG-run cannot start because it declares connections, which no healthy matching worker supports. Upgrade the matching workers.':
      'The DAG-run cannot start because it declares connections, which no healthy matching worker supports. Upgrade the matching workers.',
    'The DAG-run cannot start because the Dagu executable that launches it does not exist. Restart the scheduler.':
      'The DAG-run cannot start because the Dagu executable that launches it does not exist. Restart the scheduler.',
    'Assignment Pending': 'Assignment Pending',
    'Assignment Unavailable': 'Assignment Unavailable',
    'Attempt Identity Missing': 'Attempt Identity Missing',
    'DAG Snapshot Unavailable': 'DAG Snapshot Unavailable',
    'No Available Worker': 'No Available Worker',
    'Worker Dispatch Unavailable': 'Worker Dispatch Unavailable',
    'Launch Failed': 'Launch Failed',
    'Executable Missing': 'Executable Missing',
    'Startup Not Observed': 'Startup Not Observed',
    'Run Liveness Unavailable': 'Run Liveness Unavailable',
    'Queue State Unavailable': 'Queue State Unavailable',
  },
  'zh-CN': {
    'Queue activity': '队列活动',
    'With queued runs': '有排队任务',
    'No matching queues': '没有符合条件的队列',
    'Queue {name}': '队列 {name}',
    '{selected} selected of {loaded} loaded':
      '已加载 {loaded} 项，已选择 {selected} 项',
    '{count} loaded': '已加载 {count} 项',
    'Running ({count})': '运行中（{count}）',
    'Queued ({count})': '排队中（{count}）',
    'Checked {time}': '检查时间 {time}',
    'Failed to load queued items.': '无法加载排队项。',
    'Failed to dequeue DAG run': '无法将运行移出队列',
    'DAG run is already gone from the queue.': '执行记录已不在队列中。',
    'DAG run already left the queue.': '运行已离开队列。',
    'Failed to refresh queue data.': '无法刷新队列数据。',
    'Cannot start': '无法启动',
    'Max Concurrency Reached': '已达并发上限',
    'The DAG-run cannot start because the queue active-run concurrency limit has been reached.':
      '队列已达到并发上限，当前运行无法启动。',
    'The queue active-run concurrency limit has been reached.':
      '队列已达到并发上限。',
    'Worker assignment unavailable': '无法分配执行节点',
    'Worker dispatch unavailable': '无法调度执行节点',
    'Queue state unavailable': '无法获取队列状态',
    'Run liveness unavailable': '无法确认运行是否仍在进行',
    'Startup not observed': '尚未检测到启动',
    'Start status unknown': '启动状态未知',
    'Concurrency status unknown': '并发状态未知',
    'Concurrency not ready': '暂无可用并发位置',
    'Worker readiness unknown': '执行节点就绪状态未知',
    'Worker not ready': '执行节点尚未就绪',
    'Queue not ready': '队列尚未就绪',
    'Run record status unknown': '运行记录状态未知',
    'Run record not ready': '运行记录尚未就绪',
    'Worker assignment status unknown': '执行节点分配状态未知',
    'Worker assignment not ready': '尚未分配执行节点',
    'Startup status unknown': '尚未确认启动状态',
    'Condition status unknown': '条件状态未知',
    'Condition not ready': '条件未满足',
    'No Matching Worker': '没有匹配的执行节点',
    'No Healthy Worker': '没有可用的执行节点',
    'The DAG-run cannot start because no healthy worker matches the required selector.':
      '没有可用执行节点符合筛选条件，无法启动该运行。',
    'The DAG-run cannot start because no healthy distributed worker is available.':
      '没有可用的分布式执行节点，无法启动该运行。',
    'Worker availability is still being checked.': '正在检查执行节点的可用性。',
    'Worker State Unknown': '执行节点状态未知',
    'Worker assignment is already pending.': '正在等待分配执行节点。',
    'The DAG-run is waiting while Dagu assigns it to a worker.':
      '正在等待 Dagu 为此运行分配执行节点。',
    'Dagu cannot determine whether worker assignment can proceed.':
      'Dagu 无法确定是否可分配执行节点。',
    'Worker assignment is temporarily unavailable.': '暂时无法分配执行节点。',
    'The DAG-run cannot start because its queued attempt identity is incomplete.':
      '排队中的运行尝试缺少完整标识，无法启动。',
    'The queued attempt is missing the identity required for worker assignment.':
      '排队中的运行尝试缺少分配执行节点所需的标识。',
    'The DAG-run cannot start because its persisted DAG snapshot could not be read.':
      '无法读取已保存的 DAG 快照，运行无法启动。',
    'The queued attempt exists, but its DAG snapshot is unavailable.':
      '排队中的运行尝试已存在，但其 DAG 快照不可用。',
    'No healthy worker matches the required worker selector.':
      '没有状态正常且符合筛选条件的执行节点。',
    'No healthy distributed worker is available.':
      '没有可用的正常分布式执行节点。',
    'Dagu attempted worker assignment, but assignment is temporarily unavailable.':
      'Dagu 已尝试分配执行节点，但分配服务暂不可用。',
    'Worker dispatch is temporarily unavailable.':
      '暂时无法将任务分派给执行节点。',
    'The DAG-run cannot start because local launch failed before startup was observed.':
      '本地启动在收到启动信号前失败，运行无法开始。',
    'Local launch failed before any started signal was observed.':
      '本地启动在收到启动信号前失败。',
    'The Dagu executable that launches DAG-runs does not exist.':
      '找不到启动 DAG 运行所需的 Dagu 可执行文件。',
    'Dagu attempted to start the DAG-run but has not observed a heartbeat, lease, or status transition.':
      'Dagu 已尝试启动运行，但未检测到心跳、租约或状态变化。',
    'No started signal was observed after the startup wait window.':
      '启动等待时间已结束，仍未收到启动信号。',
    'Dagu could not check run liveness while waiting for startup.':
      '等待启动期间，Dagu 无法检查运行是否存活。',
    'The DAG-run cannot start because queue state could not be checked.':
      '无法检查队列状态，运行无法启动。',
    'Dagu could not inspect queue state needed for dispatch.':
      'Dagu 无法检查分派所需的队列状态。',
    'No healthy matching worker runs agent.run. Upgrade the matching workers.':
      '没有符合条件且状态正常的执行节点支持 agent.run。请升级符合条件的执行节点。',
    'No healthy matching worker supports connections. Upgrade the matching workers.':
      '没有符合条件且状态正常的执行节点支持连接。请升级符合条件的执行节点。',
    'The DAG-run cannot start because it has an agent.run step, and no healthy matching worker runs agent.run. Upgrade the matching workers.':
      '此运行包含 agent.run 步骤，符合条件且状态正常的执行节点均不支持该步骤，无法启动。请升级符合条件的执行节点。',
    'The DAG-run cannot start because it belongs to another project than the default one, and every healthy matching worker runs a Dagu version without projects, or has projects off. Upgrade the matching workers and turn projects on.':
      '此运行不属于默认项目，符合条件且状态正常的执行节点均不支持或未启用项目功能，无法启动。请升级这些执行节点并启用项目功能。',
    "No healthy matching worker runs other projects' runs. Upgrade the matching workers and turn projects on.":
      '符合条件且状态正常的执行节点均无法处理其他项目的运行。请升级这些执行节点并启用项目功能。',
    'The DAG-run cannot start because it declares connections, which no healthy matching worker supports. Upgrade the matching workers.':
      '此运行声明了连接，符合条件且状态正常的执行节点均不支持连接，无法启动。请升级符合条件的执行节点。',
    'The DAG-run cannot start because the Dagu executable that launches it does not exist. Restart the scheduler.':
      '找不到启动运行所需的 Dagu 可执行文件，无法启动。请重启调度器。',
    'Assignment Pending': '等待分配',
    'Assignment Unavailable': '无法分配',
    'Attempt Identity Missing': '缺少尝试标识',
    'DAG Snapshot Unavailable': 'DAG 快照不可用',
    'No Available Worker': '没有可用的执行节点',
    'Worker Dispatch Unavailable': '无法分派到执行节点',
    'Launch Failed': '启动失败',
    'Executable Missing': '缺少可执行文件',
    'Startup Not Observed': '未检测到启动',
    'Run Liveness Unavailable': '无法检查运行是否存活',
    'Queue State Unavailable': '队列状态不可用',
  },
  ja: {
    'Queue activity': 'キューの稼働状況',
    'With queued runs': '待機あり',
    'No matching queues': '該当するキューはありません',
    'Queue {name}': 'キュー {name}',
    '{selected} selected of {loaded} loaded':
      '読み込み済み {loaded} 件のうち {selected} 件を選択',
    '{count} loaded': '{count} 件を読み込み済み',
    'Running ({count})': '実行中（{count}）',
    'Queued ({count})': '待機中（{count}）',
    'Checked {time}': '確認日時 {time}',
    'Failed to load queued items.': '待機項目を読み込めませんでした。',
    'Failed to dequeue DAG run': '実行をキューから削除できませんでした',
    'DAG run is already gone from the queue.':
      '実行はすでにキューにありません。',
    'DAG run already left the queue.': '実行はすでにキューから外れました。',
    'Failed to refresh queue data.': 'キューのデータを更新できませんでした。',
    'Cannot start': '開始できません',
    'Max Concurrency Reached': '同時実行数が上限に到達',
    'The DAG-run cannot start because the queue active-run concurrency limit has been reached.':
      'キューの同時実行数が上限に達したため開始できません。',
    'The queue active-run concurrency limit has been reached.':
      'キューの同時実行数が上限に達しました。',
    'Worker assignment unavailable': 'ワーカーの割り当てができません',
    'Worker dispatch unavailable': 'ワーカーにタスクを送信できません',
    'Queue state unavailable': 'キューの状態を取得できません',
    'Run liveness unavailable': '実行の継続を確認できません',
    'Startup not observed': '起動を検出していません',
    'Start status unknown': '起動状態が不明です',
    'Concurrency status unknown': '同時実行の状態が不明です',
    'Concurrency not ready': '同時実行枠がありません',
    'Worker readiness unknown': 'ワーカーの準備状況が不明です',
    'Worker not ready': 'ワーカーの準備ができていません',
    'Queue not ready': 'キューの準備ができていません',
    'Run record status unknown': '実行記録の状態が不明です',
    'Run record not ready': '実行記録の準備ができていません',
    'Worker assignment status unknown': 'ワーカーの割り当て状態が不明です',
    'Worker assignment not ready': 'ワーカーが未割り当てです',
    'Startup status unknown': '起動を確認できません',
    'Condition status unknown': '条件の状態が不明です',
    'Condition not ready': '条件が満たされていません',
    'No Matching Worker': '一致するワーカーなし',
    'No Healthy Worker': '正常なワーカーなし',
    'The DAG-run cannot start because no healthy worker matches the required selector.':
      '条件に合う正常なワーカーがないため実行を開始できません。',
    'The DAG-run cannot start because no healthy distributed worker is available.':
      '正常な分散ワーカーがないため実行を開始できません。',
    'Worker availability is still being checked.':
      'ワーカーの稼働状況を確認しています。',
    'Worker State Unknown': 'ワーカーの状態が不明です',
    'Worker assignment is already pending.': 'ワーカーの割り当て待ちです。',
    'The DAG-run is waiting while Dagu assigns it to a worker.':
      'Dagu が実行をワーカーに割り当てるまで待機しています。',
    'Dagu cannot determine whether worker assignment can proceed.':
      'Dagu はワーカーを割り当てられるか確認できません。',
    'Worker assignment is temporarily unavailable.':
      '一時的にワーカーを割り当てられません。',
    'The DAG-run cannot start because its queued attempt identity is incomplete.':
      'キュー内の試行の識別情報が不完全なため、実行を開始できません。',
    'The queued attempt is missing the identity required for worker assignment.':
      '待機中の試行にワーカーの割り当てに必要な識別情報がありません。',
    'The DAG-run cannot start because its persisted DAG snapshot could not be read.':
      '保存された DAG スナップショットを読み取れないため、実行を開始できません。',
    'The queued attempt exists, but its DAG snapshot is unavailable.':
      '待機中の試行は存在しますが、DAG スナップショットを利用できません。',
    'No healthy worker matches the required worker selector.':
      '指定されたセレクターに一致する正常なワーカーがありません。',
    'No healthy distributed worker is available.':
      '正常な分散ワーカーがありません。',
    'Dagu attempted worker assignment, but assignment is temporarily unavailable.':
      'Dagu はワーカーの割り当てを試みましたが、一時的に利用できません。',
    'Worker dispatch is temporarily unavailable.':
      '一時的にワーカーに処理を送信できません。',
    'The DAG-run cannot start because local launch failed before startup was observed.':
      '起動信号を受信する前にローカル起動に失敗したため、実行を開始できません。',
    'Local launch failed before any started signal was observed.':
      '起動信号を受信する前にローカル起動に失敗しました。',
    'The Dagu executable that launches DAG-runs does not exist.':
      'DAG 実行の起動に必要な Dagu 実行ファイルがありません。',
    'Dagu attempted to start the DAG-run but has not observed a heartbeat, lease, or status transition.':
      'Dagu は実行の開始を試みましたが、ハートビート、リース、状態遷移を検出できませんでした。',
    'No started signal was observed after the startup wait window.':
      '起動待機時間が過ぎても起動信号を受信できませんでした。',
    'Dagu could not check run liveness while waiting for startup.':
      '起動待ちの間、Dagu は実行の稼働状況を確認できませんでした。',
    'The DAG-run cannot start because queue state could not be checked.':
      'キューの状態を確認できないため、実行を開始できません。',
    'Dagu could not inspect queue state needed for dispatch.':
      'Dagu は処理の送信に必要なキューの状態を確認できませんでした。',
    'No healthy matching worker runs agent.run. Upgrade the matching workers.':
      '条件に一致する正常なワーカーが agent.run に対応していません。対象のワーカーを更新してください。',
    'No healthy matching worker supports connections. Upgrade the matching workers.':
      '条件に一致する正常なワーカーが接続に対応していません。対象のワーカーを更新してください。',
    'The DAG-run cannot start because it has an agent.run step, and no healthy matching worker runs agent.run. Upgrade the matching workers.':
      '実行に agent.run ステップが含まれていますが、条件に一致する正常なワーカーが対応していないため開始できません。対象のワーカーを更新してください。',
    'The DAG-run cannot start because it belongs to another project than the default one, and every healthy matching worker runs a Dagu version without projects, or has projects off. Upgrade the matching workers and turn projects on.':
      '既定以外のプロジェクトの実行ですが、対象の正常なワーカーがプロジェクトに未対応か、機能が無効なため開始できません。ワーカーを更新し、プロジェクトを有効にしてください。',
    "No healthy matching worker runs other projects' runs. Upgrade the matching workers and turn projects on.":
      '条件に一致する正常なワーカーが他のプロジェクトの実行に対応していません。ワーカーを更新し、プロジェクトを有効にしてください。',
    'The DAG-run cannot start because it declares connections, which no healthy matching worker supports. Upgrade the matching workers.':
      '接続が指定されていますが、条件に一致する正常なワーカーが接続に対応していないため実行を開始できません。対象のワーカーを更新してください。',
    'The DAG-run cannot start because the Dagu executable that launches it does not exist. Restart the scheduler.':
      'Dagu 実行ファイルがないため、実行を開始できません。スケジューラーを再起動してください。',
    'Assignment Pending': '割り当て待ち',
    'Assignment Unavailable': '割り当て不可',
    'Attempt Identity Missing': '試行の識別情報なし',
    'DAG Snapshot Unavailable': 'DAG スナップショットが利用不可',
    'No Available Worker': '利用可能なワーカーなし',
    'Worker Dispatch Unavailable': 'ワーカーへの送信不可',
    'Launch Failed': '起動失敗',
    'Executable Missing': '実行ファイルなし',
    'Startup Not Observed': '起動未検出',
    'Run Liveness Unavailable': '稼働状況を確認不可',
    'Queue State Unavailable': 'キューの状態が不明',
  },
  de: {
    'Queue activity': 'Warteschlangenaktivität',
    'With queued runs': 'Mit Rückstau',
    'No matching queues': 'Keine passenden Warteschlangen',
    'Queue {name}': 'Warteschlange {name}',
    '{selected} selected of {loaded} loaded':
      '{selected} von {loaded} geladenen Einträgen ausgewählt',
    '{count} loaded': '{count} geladen',
    'Running ({count})': 'In Ausführung ({count})',
    'Queued ({count})': 'In Warteschlange ({count})',
    'Checked {time}': 'Geprüft am {time}',
    'Failed to load queued items.': 'Einträge konnten nicht geladen werden.',
    'Failed to dequeue DAG run':
      'Lauf konnte nicht aus der Warteschlange entfernt werden',
    'DAG run is already gone from the queue.':
      'Der Lauf ist nicht mehr in der Warteschlange.',
    'DAG run already left the queue.':
      'Der Lauf hat die Warteschlange bereits verlassen.',
    'Failed to refresh queue data.':
      'Aktualisierung der Warteschlange fehlgeschlagen.',
    'Cannot start': 'Start nicht möglich',
    'Max Concurrency Reached': 'Parallelitätsgrenze erreicht',
    'The DAG-run cannot start because the queue active-run concurrency limit has been reached.':
      'Der Lauf kann nicht starten, da die Warteschlange ihre Parallelitätsgrenze erreicht hat.',
    'The queue active-run concurrency limit has been reached.':
      'Die Warteschlange hat ihre Parallelitätsgrenze erreicht.',
    'Worker assignment unavailable': 'Worker-Zuweisung nicht verfügbar',
    'Worker dispatch unavailable': 'Worker-Versand nicht verfügbar',
    'Queue state unavailable': 'Warteschlangenstatus nicht verfügbar',
    'Run liveness unavailable': 'Laufaktivität nicht abrufbar',
    'Startup not observed': 'Noch kein Start erkannt',
    'Start status unknown': 'Startstatus unbekannt',
    'Concurrency status unknown': 'Parallelitätsstatus unbekannt',
    'Concurrency not ready': 'Kein Ausführungsplatz frei',
    'Worker readiness unknown': 'Worker-Bereitschaft unbekannt',
    'Worker not ready': 'Worker nicht bereit',
    'Queue not ready': 'Warteschlange nicht bereit',
    'Run record status unknown': 'Status des Laufeintrags unbekannt',
    'Run record not ready': 'Laufeintrag nicht bereit',
    'Worker assignment status unknown': 'Status der Worker-Zuweisung unbekannt',
    'Worker assignment not ready': 'Worker noch nicht zugewiesen',
    'Startup status unknown': 'Startstatus noch unbekannt',
    'Condition status unknown': 'Bedingungsstatus unbekannt',
    'Condition not ready': 'Bedingung nicht erfüllt',
    'No Matching Worker': 'Kein passender Worker',
    'No Healthy Worker': 'Kein funktionsfähiger Worker',
    'The DAG-run cannot start because no healthy worker matches the required selector.':
      'Start nicht möglich, da kein funktionsfähiger Worker dem Selektor entspricht.',
    'The DAG-run cannot start because no healthy distributed worker is available.':
      'Start nicht möglich, da kein funktionsfähiger verteilter Worker verfügbar ist.',
    'Worker availability is still being checked.':
      'Die Verfügbarkeit der Worker wird noch geprüft.',
    'Worker State Unknown': 'Worker-Status unbekannt',
    'Worker assignment is already pending.':
      'Die Worker-Zuweisung steht bereits aus.',
    'The DAG-run is waiting while Dagu assigns it to a worker.':
      'Der Lauf wartet, bis Dagu ihn einem Worker zuweist.',
    'Dagu cannot determine whether worker assignment can proceed.':
      'Dagu kann nicht prüfen, ob ein Worker zugewiesen werden kann.',
    'Worker assignment is temporarily unavailable.':
      'Die Worker-Zuweisung ist vorübergehend nicht verfügbar.',
    'The DAG-run cannot start because its queued attempt identity is incomplete.':
      'Der Lauf kann nicht starten, da die Kennung des wartenden Versuchs unvollständig ist.',
    'The queued attempt is missing the identity required for worker assignment.':
      'Dem wartenden Versuch fehlt die für die Worker-Zuweisung nötige Kennung.',
    'The DAG-run cannot start because its persisted DAG snapshot could not be read.':
      'Der Lauf kann nicht starten, da der gespeicherte DAG-Snapshot nicht lesbar ist.',
    'The queued attempt exists, but its DAG snapshot is unavailable.':
      'Der wartende Versuch ist vorhanden, aber sein DAG-Snapshot ist nicht verfügbar.',
    'No healthy worker matches the required worker selector.':
      'Kein funktionsfähiger Worker entspricht dem erforderlichen Selektor.',
    'No healthy distributed worker is available.':
      'Kein funktionsfähiger verteilter Worker ist verfügbar.',
    'Dagu attempted worker assignment, but assignment is temporarily unavailable.':
      'Dagu hat versucht, einen Worker zuzuweisen, aber die Zuweisung ist vorübergehend nicht verfügbar.',
    'Worker dispatch is temporarily unavailable.':
      'Die Übergabe an einen Worker ist vorübergehend nicht verfügbar.',
    'The DAG-run cannot start because local launch failed before startup was observed.':
      'Der Lauf kann nicht starten, da der lokale Start vor dem Startsignal fehlgeschlagen ist.',
    'Local launch failed before any started signal was observed.':
      'Der lokale Start ist vor dem Startsignal fehlgeschlagen.',
    'The Dagu executable that launches DAG-runs does not exist.':
      'Die ausführbare Dagu-Datei zum Starten von DAG-Läufen fehlt.',
    'Dagu attempted to start the DAG-run but has not observed a heartbeat, lease, or status transition.':
      'Dagu hat den Start versucht, aber weder einen Heartbeat noch eine Lease oder einen Statuswechsel erkannt.',
    'No started signal was observed after the startup wait window.':
      'Nach Ablauf der Wartezeit lag kein Startsignal vor.',
    'Dagu could not check run liveness while waiting for startup.':
      'Dagu konnte während des Wartens auf den Start nicht prüfen, ob der Lauf aktiv ist.',
    'The DAG-run cannot start because queue state could not be checked.':
      'Der Lauf kann nicht starten, da der Warteschlangenstatus nicht geprüft werden konnte.',
    'Dagu could not inspect queue state needed for dispatch.':
      'Dagu konnte den für die Übergabe erforderlichen Warteschlangenstatus nicht prüfen.',
    'No healthy matching worker runs agent.run. Upgrade the matching workers.':
      'Kein passender funktionsfähiger Worker unterstützt agent.run. Aktualisieren Sie die passenden Worker.',
    'No healthy matching worker supports connections. Upgrade the matching workers.':
      'Kein passender funktionsfähiger Worker unterstützt Verbindungen. Aktualisieren Sie die passenden Worker.',
    'The DAG-run cannot start because it has an agent.run step, and no healthy matching worker runs agent.run. Upgrade the matching workers.':
      'Der Lauf enthält einen Schritt vom Typ agent.run und kann nicht starten, da kein passender funktionsfähiger Worker ihn unterstützt. Aktualisieren Sie die passenden Worker.',
    'The DAG-run cannot start because it belongs to another project than the default one, and every healthy matching worker runs a Dagu version without projects, or has projects off. Upgrade the matching workers and turn projects on.':
      'Der Lauf gehört nicht zum Standardprojekt und kann nicht starten. Alle passenden funktionsfähigen Worker unterstützen Projekte nicht oder haben sie deaktiviert. Aktualisieren Sie diese Worker und aktivieren Sie Projekte.',
    "No healthy matching worker runs other projects' runs. Upgrade the matching workers and turn projects on.":
      'Kein passender funktionsfähiger Worker führt Läufe anderer Projekte aus. Aktualisieren Sie diese Worker und aktivieren Sie Projekte.',
    'The DAG-run cannot start because it declares connections, which no healthy matching worker supports. Upgrade the matching workers.':
      'Der Lauf verwendet Verbindungen und kann nicht starten, da kein passender funktionsfähiger Worker sie unterstützt. Aktualisieren Sie die passenden Worker.',
    'The DAG-run cannot start because the Dagu executable that launches it does not exist. Restart the scheduler.':
      'Der Lauf kann nicht starten, da die ausführbare Dagu-Datei fehlt. Starten Sie den Scheduler neu.',
    'Assignment Pending': 'Zuweisung ausstehend',
    'Assignment Unavailable': 'Zuweisung nicht verfügbar',
    'Attempt Identity Missing': 'Versuchskennung fehlt',
    'DAG Snapshot Unavailable': 'DAG-Snapshot nicht verfügbar',
    'No Available Worker': 'Kein Worker verfügbar',
    'Worker Dispatch Unavailable': 'Übergabe an Worker nicht verfügbar',
    'Launch Failed': 'Start fehlgeschlagen',
    'Executable Missing': 'Ausführbare Datei fehlt',
    'Startup Not Observed': 'Start nicht erkannt',
    'Run Liveness Unavailable': 'Laufaktivität nicht prüfbar',
    'Queue State Unavailable': 'Warteschlangenstatus nicht verfügbar',
  },
  fr: {
    'Queue activity': 'Activité des files',
    'With queued runs': 'Avec attente',
    'No matching queues': 'Aucune file correspondante',
    'Queue {name}': 'File {name}',
    '{selected} selected of {loaded} loaded':
      '{selected} sélectionnés sur {loaded} chargés',
    '{count} loaded': '{count} chargés',
    'Running ({count})': 'En cours ({count})',
    'Queued ({count})': 'En attente ({count})',
    'Checked {time}': 'Vérifié le {time}',
    'Failed to load queued items.':
      'Échec du chargement des éléments en attente.',
    'Failed to dequeue DAG run': 'Échec du retrait de l’exécution de la file',
    'DAG run is already gone from the queue.':
      'L’exécution n’est plus dans la file.',
    'DAG run already left the queue.': 'L’exécution a déjà quitté la file.',
    'Failed to refresh queue data.': 'Échec de l’actualisation de la file.',
    'Cannot start': 'Démarrage impossible',
    'Max Concurrency Reached': 'Limite de simultanéité atteinte',
    'The DAG-run cannot start because the queue active-run concurrency limit has been reached.':
      'L’exécution ne peut pas démarrer car la file a atteint sa limite d’exécutions simultanées.',
    'The queue active-run concurrency limit has been reached.':
      'La file a atteint sa limite d’exécutions simultanées.',
    'Worker assignment unavailable': 'Affectation du worker indisponible',
    'Worker dispatch unavailable': 'Envoi au worker indisponible',
    'Queue state unavailable': 'État de la file indisponible',
    'Run liveness unavailable': 'Activité de l’exécution indisponible',
    'Startup not observed': 'Démarrage non détecté',
    'Start status unknown': 'État du démarrage inconnu',
    'Concurrency status unknown': 'État de la simultanéité inconnu',
    'Concurrency not ready': 'Aucune place disponible',
    'Worker readiness unknown': 'Disponibilité du worker inconnue',
    'Worker not ready': 'Worker non prêt',
    'Queue not ready': 'File non prête',
    'Run record status unknown': 'État de l’enregistrement inconnu',
    'Run record not ready': 'Enregistrement non prêt',
    'Worker assignment status unknown':
      'État de l’affectation du worker inconnu',
    'Worker assignment not ready': 'Worker non affecté',
    'Startup status unknown': 'Statut du démarrage inconnu',
    'Condition status unknown': 'État de la condition inconnu',
    'Condition not ready': 'Condition non remplie',
    'No Matching Worker': 'Aucun worker correspondant',
    'No Healthy Worker': 'Aucun worker opérationnel',
    'The DAG-run cannot start because no healthy worker matches the required selector.':
      'Aucun worker opérationnel ne correspond au sélecteur requis. Impossible de démarrer.',
    'The DAG-run cannot start because no healthy distributed worker is available.':
      'Aucun worker distribué opérationnel n’est disponible. Impossible de démarrer.',
    'Worker availability is still being checked.':
      'Vérification de la disponibilité des workers en cours.',
    'Worker State Unknown': 'État du worker inconnu',
    'Worker assignment is already pending.':
      'L’affectation à un worker est déjà en attente.',
    'The DAG-run is waiting while Dagu assigns it to a worker.':
      'L’exécution attend que Dagu l’affecte à un worker.',
    'Dagu cannot determine whether worker assignment can proceed.':
      'Dagu ne peut pas déterminer si un worker peut être affecté.',
    'Worker assignment is temporarily unavailable.':
      'L’affectation à un worker est temporairement indisponible.',
    'The DAG-run cannot start because its queued attempt identity is incomplete.':
      'L’exécution ne peut pas démarrer car l’identifiant de la tentative en attente est incomplet.',
    'The queued attempt is missing the identity required for worker assignment.':
      'La tentative en attente n’a pas l’identifiant requis pour l’affectation à un worker.',
    'The DAG-run cannot start because its persisted DAG snapshot could not be read.':
      'L’exécution ne peut pas démarrer car l’instantané enregistré du DAG est illisible.',
    'The queued attempt exists, but its DAG snapshot is unavailable.':
      'La tentative en attente existe, mais son instantané du DAG est indisponible.',
    'No healthy worker matches the required worker selector.':
      'Aucun worker opérationnel ne correspond au sélecteur requis.',
    'No healthy distributed worker is available.':
      'Aucun worker distribué opérationnel n’est disponible.',
    'Dagu attempted worker assignment, but assignment is temporarily unavailable.':
      'Dagu a tenté d’affecter un worker, mais le service d’affectation est temporairement indisponible.',
    'Worker dispatch is temporarily unavailable.':
      'L’envoi au worker est temporairement indisponible.',
    'The DAG-run cannot start because local launch failed before startup was observed.':
      'L’exécution ne peut pas démarrer car le lancement local a échoué avant le signal de démarrage.',
    'Local launch failed before any started signal was observed.':
      'Le lancement local a échoué avant le signal de démarrage.',
    'The Dagu executable that launches DAG-runs does not exist.':
      'L’exécutable Dagu nécessaire au lancement des DAG est introuvable.',
    'Dagu attempted to start the DAG-run but has not observed a heartbeat, lease, or status transition.':
      'Dagu a tenté de démarrer l’exécution, mais n’a détecté ni signal de vie, ni bail, ni changement d’état.',
    'No started signal was observed after the startup wait window.':
      'Aucun signal de démarrage reçu à la fin du délai d’attente.',
    'Dagu could not check run liveness while waiting for startup.':
      'En attendant le démarrage, Dagu n’a pas pu vérifier si l’exécution était active.',
    'The DAG-run cannot start because queue state could not be checked.':
      'L’exécution ne peut pas démarrer car l’état de la file n’a pas pu être vérifié.',
    'Dagu could not inspect queue state needed for dispatch.':
      'Dagu n’a pas pu vérifier l’état de la file nécessaire à l’envoi.',
    'No healthy matching worker runs agent.run. Upgrade the matching workers.':
      'Aucun worker opérationnel correspondant ne prend en charge agent.run. Mettez à jour les workers correspondants.',
    'No healthy matching worker supports connections. Upgrade the matching workers.':
      'Aucun worker opérationnel correspondant ne prend en charge les connexions. Mettez à jour les workers correspondants.',
    'The DAG-run cannot start because it has an agent.run step, and no healthy matching worker runs agent.run. Upgrade the matching workers.':
      'L’exécution contient une étape agent.run et ne peut pas démarrer car aucun worker opérationnel correspondant ne la prend en charge. Mettez à jour les workers correspondants.',
    'The DAG-run cannot start because it belongs to another project than the default one, and every healthy matching worker runs a Dagu version without projects, or has projects off. Upgrade the matching workers and turn projects on.':
      'L’exécution est hors du projet par défaut et ne peut pas démarrer. Tous les workers opérationnels correspondants ne prennent pas en charge les projets ou les ont désactivés. Mettez à jour ces workers et activez les projets.',
    "No healthy matching worker runs other projects' runs. Upgrade the matching workers and turn projects on.":
      'Aucun worker opérationnel correspondant ne traite les exécutions d’autres projets. Mettez à jour ces workers et activez les projets.',
    'The DAG-run cannot start because it declares connections, which no healthy matching worker supports. Upgrade the matching workers.':
      'L’exécution déclare des connexions et ne peut pas démarrer car aucun worker opérationnel correspondant ne les prend en charge. Mettez à jour les workers correspondants.',
    'The DAG-run cannot start because the Dagu executable that launches it does not exist. Restart the scheduler.':
      'L’exécution ne peut pas démarrer car l’exécutable Dagu est introuvable. Redémarrez le planificateur.',
    'Assignment Pending': 'Affectation en attente',
    'Assignment Unavailable': 'Affectation indisponible',
    'Attempt Identity Missing': 'Identifiant de tentative manquant',
    'DAG Snapshot Unavailable': 'Instantané du DAG indisponible',
    'No Available Worker': 'Aucun worker disponible',
    'Worker Dispatch Unavailable': 'Envoi au worker indisponible',
    'Launch Failed': 'Échec du lancement',
    'Executable Missing': 'Exécutable introuvable',
    'Startup Not Observed': 'Démarrage non détecté',
    'Run Liveness Unavailable': 'Activité de l’exécution inconnue',
    'Queue State Unavailable': 'État de la file indisponible',
  },
});
