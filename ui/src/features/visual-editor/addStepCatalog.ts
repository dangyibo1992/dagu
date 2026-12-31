// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ActionCatalogEntry } from './contracts';
import { rankCatalog, type AliasMap } from './canvas/paletteModel';

/** The actions that most workflows need, shown first when nothing is typed. */
const POPULAR_ACTIONS = [
  'run',
  'http.request',
  'dag.run',
  'router.route',
  'jq.filter',
  'log.write',
];

/**
 * A short line for the popular actions whose catalog text is missing or only
 * repeats the action name.
 */
const POPULAR_BLURBS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    'http.request': 'Call a URL and keep the response.',
    'dag.run': 'Run another workflow as a step.',
    'router.route': 'Send the run down one branch by a value.',
    'jq.filter': 'Reshape JSON with a jq expression.',
  })
);

interface Category {
  id: string;
  title: string;
  actions: Record<string, { keywords: string; description?: string }>;
}

// Display order and search synonyms only. The schema supplies the actual
// actions, titles and templates. Unrecognized actions remain discoverable.
const categories: Category[] = [
  {
    id: 'execution',
    title: 'Scripts & execution',
    actions: {
      run: {
        keywords:
          '执行脚本 · Run command · コマンド実行 · Exécuter un script · Skript ausführen · bash shell sh zsh powershell command echo script 命令 运行命令 运行脚本 执行命令 终端 脚本 スクリプト シェル commande befehl',
        description: 'Run a shell command or script.',
      },
      exec: {
        keywords:
          '执行程序 · Run executable · プログラム実行 · Exécuter un programme · Programm starten · command binary 程序 可执行文件 命令 二进制',
        description: 'Specify the program and arguments',
      },
      'js.run': {
        keywords:
          '执行 JavaScript · Run JavaScript · JavaScript を実行 · Exécuter JavaScript · JavaScript ausführen · js script javascript 脚本 执行脚本 スクリプト skript',
        description: 'Run a JavaScript program.',
      },
      'ssh.run': {
        keywords:
          'SSH 远程执行 · Run via SSH · SSH で実行 · Exécuter via SSH · Per SSH ausführen · ssh 远程命令 远程执行 服务器 登录 remote shell 遠隔 distant fernzugriff',
        description: 'Run a command on a remote host via SSH.',
      },
      'docker.run': {
        keywords:
          '运行 Docker 容器 · Run Docker container · Docker コンテナ実行 · Lancer un conteneur Docker · Docker-Container starten · docker 容器',
        description: 'Run a command in a Docker container.',
      },
      'container.run': {
        keywords:
          '运行容器 · Run container · コンテナ実行 · Exécuter un conteneur · Container starten · 容器 container',
        description: 'Run a command in a container.',
      },
      'kubernetes.run': {
        keywords:
          '运行 Kubernetes 任务 · Run Kubernetes job · Kubernetes ジョブ実行 · Lancer un job Kubernetes · Kubernetes-Job starten · k8s kube kubernetes job 容器 集群',
        description: 'Run a command as a Kubernetes job.',
      },
      'k8s.run': {
        keywords:
          '运行 K8s 任务 · Run K8s job · K8s ジョブ実行 · Lancer un job K8s · K8s-Job starten · kubernetes kube job 容器 集群',
        description: 'Run a command as a Kubernetes job.',
      },
    },
  },
  {
    id: 'flow',
    title: 'Flow control',
    actions: {
      'dag.run': {
        keywords:
          '运行子工作流 · Run sub-workflow · 子ワークフローを実行 · Exécuter un sous-flux · Unterworkflow starten · 工作流 子流程 子任务 运行工作流 调用工作流 workflow subworkflow subdag dag call sous-flux ワークフロー',
      },
      'dag.enqueue': {
        keywords:
          '子工作流入队 · Queue sub-workflow · 子ワークフローをキューに追加 · Mettre un sous-flux en file · Unterworkflow einreihen · 工作流 子流程 队列 子任务 排队 workflow subworkflow subdag async queue sous-flux',
        description: 'Queue a sub-workflow and continue.',
      },
      'router.route': {
        keywords:
          '条件路由 · Route by value · 条件分岐 · Routage conditionnel · Bedingte Verzweigung · if else switch case condition branch 条件 判断 条件判断 分支 路由 条件分支 ルート 分岐 branche bedingung',
      },
      'decision.evaluate': {
        keywords:
          '评估决策 · Evaluate decision · 判断を評価 · Évaluer une décision · Entscheidung bewerten · if 条件 判断 决策 评估 condition decision',
        description: 'Evaluate questions with a model',
      },
      'human.task': {
        keywords:
          '人工任务 · Human task · 手動タスク · Tâche humaine · Manuelle Aufgabe · review form 人工 审阅 审核 填写表单 人工处理 人工复核 user person formulaire formular',
        description: 'Ask a person to review or fill in a form.',
      },
      'wait.duration': {
        keywords:
          '等待一段时间 · Wait for duration · 指定時間だけ待機 · Attendre une durée · Zeitspanne warten · sleep delay 等待时间 延时 延迟 暂停 休眠 待ち時間 délai verzögerung',
        description: 'Wait for a length of time.',
      },
      'wait.until': {
        keywords:
          '等待指定时间 · Wait until · 指定時刻まで待機 · Attendre jusqu’à · Bis Zeitpunkt warten · 等待时间 定时 指定日期 日期 date time',
        description: 'Wait until a time of day or a date.',
      },
      'wait.file': {
        keywords:
          '等待文件 · Wait for file · ファイルを待機 · Attendre un fichier · Auf Datei warten · 等待文件 文件存在 文件消失 file',
        description: 'Wait until a file exists, or is gone.',
      },
      'wait.http': {
        keywords:
          '等待 HTTP 响应 · Wait for HTTP · HTTP 応答を待機 · Attendre une réponse HTTP · Auf HTTP warten · 轮询 健康检查 响应 状态码 服务就绪 health poll url',
        description: 'Wait until a URL answers with the expected status.',
      },
    },
  },
  {
    id: 'network',
    title: 'Network & integrations',
    actions: {
      'http.request': {
        keywords:
          'HTTP 请求 · HTTP request · HTTP リクエスト · Requête HTTP · HTTP-Anfrage · curl wget api rest http请求 调用http 调用url 接口 请求 网络 请求地址 get post put 调用接口 リクエスト',
      },
      'mail.send': {
        keywords:
          '发送邮件 · Send email · メール送信 · Envoyer un e-mail · E-Mail senden · email smtp 发邮件 邮件发送 发送电子邮件 通知 mail 邮箱 メール courriel',
        description: 'Send an email.',
      },
      'mail.search': {
        keywords:
          '搜索邮件 · Search emails · メール検索 · Rechercher des e-mails · E-Mails suchen · email 查找邮件 检索邮件 邮箱',
        description: 'Find messages in a mailbox.',
      },
      'mail.organize': {
        keywords:
          '整理邮件 · Organize emails · メール整理 · Classer les e-mails · E-Mails sortieren · email 标记邮件 邮件管理 邮箱',
        description: 'Mark or move email messages.',
      },
      'git.checkout': {
        keywords:
          '检出 Git 仓库 · Git checkout · Git チェックアウト · Extraire un dépôt Git · Git auschecken · git clone repo 分支 仓库 切换分支 拉取',
        description: 'Check out a repository to a path.',
      },
      'git.worktree.add': {
        keywords:
          '创建 Git 工作树 · Add Git worktree · Git 作業ツリーを追加 · Ajouter un worktree Git · Git-Worktree hinzufügen · git 分支 工作区',
        description: 'Add a Git working tree.',
      },
      'git.worktree.remove': {
        keywords:
          '移除 Git 工作树 · Remove Git worktree · Git 作業ツリーを削除 · Retirer un worktree Git · Git-Worktree entfernen · git 删除 工作区',
        description: 'Remove a Git working tree.',
      },
      'sftp.upload': {
        keywords:
          'SFTP 上传文件 · Upload via SFTP · SFTP アップロード · Envoyer via SFTP · SFTP-Upload · sftp upload 文件传输 传输文件 上传文件 téléverser hochladen',
        description: 'Upload files over SFTP.',
      },
      'sftp.download': {
        keywords:
          'SFTP 下载文件 · Download via SFTP · SFTP ダウンロード · Télécharger via SFTP · SFTP-Download · sftp download 文件传输 传输文件 下载文件 herunterladen',
        description: 'Download files over SFTP.',
      },
    },
  },
  {
    id: 'databases',
    title: 'Databases',
    actions: {
      'postgres.query': {
        keywords:
          '查询 PostgreSQL · Query PostgreSQL · PostgreSQL クエリ · Interroger PostgreSQL · PostgreSQL abfragen · sql pg psql postgres query sql查询 执行sql 查询数据库 requête abfrage',
        description: 'Run a SQL query on PostgreSQL.',
      },
      'sqlite.query': {
        keywords:
          '查询 SQLite · Query SQLite · SQLite クエリ · Interroger SQLite · SQLite abfragen · sql query sql查询 执行sql 查询数据库 requête abfrage',
        description: 'Run a SQL query on SQLite.',
      },
      'clickhouse.query': {
        keywords:
          '查询 ClickHouse · Query ClickHouse · ClickHouse クエリ · Interroger ClickHouse · ClickHouse abfragen · sql query sql查询 执行sql 查询数据库 requête abfrage',
        description: 'Run a SQL query on ClickHouse.',
      },
      'postgres.import': {
        keywords:
          '导入 PostgreSQL · Import into PostgreSQL · PostgreSQL に取り込む · Importer dans PostgreSQL · In PostgreSQL importieren · 导入数据 pg psql postgres 数据导入',
        description: 'Import a data file into a PostgreSQL table.',
      },
      'sqlite.import': {
        keywords:
          '导入 SQLite · Import into SQLite · SQLite に取り込む · Importer dans SQLite · In SQLite importieren · 导入数据 数据导入',
        description: 'Import a data file into a SQLite table.',
      },
      'redis.get': {
        keywords:
          '读取 Redis 键 · Get Redis key · Redis キーを取得 · Lire une clé Redis · Redis-Schlüssel lesen · 缓存 读取键值 cache',
        description: 'Read a key from Redis.',
      },
      'redis.set': {
        keywords:
          '写入 Redis 键 · Set Redis key · Redis キーを設定 · Définir une clé Redis · Redis-Schlüssel setzen · 缓存 写入键值 cache',
        description: 'Store a value in Redis.',
      },
    },
  },
  {
    id: 'files',
    title: 'Files & storage',
    actions: {
      'file.read': {
        keywords:
          '读取文件 · Read file · ファイルを読む · Lire un fichier · Datei lesen · cat 文件读取 查看文件',
        description: 'Read the content of a file.',
      },
      'file.write': {
        keywords:
          '写入文件 · Write file · ファイルを書き込む · Écrire un fichier · Datei schreiben · 保存文件 创建文件 写文件',
        description: 'Write content to a file.',
      },
      'file.copy': {
        keywords:
          '复制文件或目录 · Copy file or folder · ファイルをコピー · Copier un fichier · Datei kopieren · cp 拷贝文件 复制目录 复制文件夹 folder',
        description: 'Copy a file or folder.',
      },
      'file.move': {
        keywords:
          '移动或重命名文件 · Move or rename file · ファイルを移動 · Déplacer un fichier · Datei verschieben · mv rename 移动文件 文件夹 改名',
        description: 'Move or rename a file or folder.',
      },
      'file.delete': {
        keywords:
          '删除文件或目录 · Delete file or folder · ファイルを削除 · Supprimer un fichier · Datei löschen · rm 删除目录 删除文件夹',
        description: 'Delete a file or folder.',
      },
      'file.mkdir': {
        keywords:
          '创建目录 · Create folder · フォルダーを作成 · Créer un dossier · Ordner erstellen · mkdir 创建文件夹 新建目录 directory',
        description: 'Create a folder.',
      },
      'file.list': {
        keywords:
          '列出文件 · List files · ファイル一覧 · Lister les fichiers · Dateien auflisten · ls 列出目录 文件列表 文件夹',
        description: 'List the files in a folder.',
      },
      'file.stat': {
        keywords:
          '查看文件属性 · Inspect file · ファイル情報 · Inspecter un fichier · Dateiinformationen · stat 文件信息 文件大小 metadata',
        description: 'Read the size, type and times of a file.',
      },
      'archive.create': {
        keywords:
          '压缩文件 · Create archive · 圧縮する · Créer une archive · Archiv erstellen · 归档 zip tar gzip 打包 compress',
        description: 'Pack files into an archive.',
      },
      'archive.extract': {
        keywords:
          '解压文件 · Extract archive · 解凍する · Décompresser · Archiv entpacken · zip tar unzip 归档 解压缩 解包',
        description: 'Unpack an archive into a folder.',
      },
      'archive.list': {
        keywords:
          '列出压缩包内容 · List archive contents · アーカイブ一覧 · Lister une archive · Archivinhalt anzeigen · zip tar 归档 压缩包列表',
        description: 'List the files in an archive.',
      },
      'artifact.list': {
        keywords:
          '列出运行产物 · List artifacts · 成果物一覧 · Lister les artefacts · Artefakte auflisten · 构件 制品 产物列表',
        description: 'List the artifacts of the run.',
      },
      'artifact.read': {
        keywords:
          '读取运行产物 · Read artifact · 成果物を読む · Lire un artefact · Artefakt lesen · 构件 制品 读取产物',
        description: 'Read an artifact of the run.',
      },
      'artifact.write': {
        keywords:
          '保存运行产物 · Write artifact · 成果物を保存 · Écrire un artefact · Artefakt schreiben · 构件 制品 写入产物 保存产物',
        description: 'Write content to an artifact of the run.',
      },
      's3.upload': {
        keywords:
          '上传文件到 S3 · Upload to S3 · S3 にアップロード · Envoyer vers S3 · In S3 hochladen · s3上传 上传文件 对象存储 bucket upload téléverser',
        description: 'Upload files to S3.',
      },
      's3.download': {
        keywords:
          '从 S3 下载文件 · Download from S3 · S3 からダウンロード · Télécharger depuis S3 · Aus S3 herunterladen · s3下载 下载文件 对象存储 bucket download',
        description: 'Download objects from S3.',
      },
      's3.list': {
        keywords:
          '列出 S3 对象 · List S3 objects · S3 オブジェクト一覧 · Lister les objets S3 · S3-Objekte auflisten · 对象存储 bucket 文件列表',
        description: 'List the objects in an S3 bucket.',
      },
      's3.delete': {
        keywords:
          '删除 S3 对象 · Delete S3 objects · S3 オブジェクト削除 · Supprimer des objets S3 · S3-Objekte löschen · 对象存储 bucket 删除文件',
        description: 'Delete objects from S3.',
      },
    },
  },
  {
    id: 'data',
    title: 'Data processing',
    actions: {
      'data.convert': {
        keywords:
          '转换数据格式 · Convert data · データ変換 · Convertir des données · Daten konvertieren · 格式转换 数据转换',
        description: 'Convert data between formats.',
      },
      'data.filter': {
        keywords:
          '筛选数据 · Filter data · データ抽出 · Filtrer les données · Daten filtern · 条件筛选 过滤数据 数据过滤',
        description: 'Keep rows that match a condition.',
      },
      'data.pick': {
        keywords:
          '选择数据字段 · Select fields · フィールド選択 · Sélectionner des champs · Felder auswählen · 提取字段 字段提取 select 列',
        description: 'Select fields from the input.',
      },
      'jq.filter': {
        keywords:
          '筛选 JSON · Filter JSON with jq · jq で JSON を抽出 · Filtrer JSON avec jq · JSON mit jq filtern · jq JSON 过滤json 转换json 筛选数据',
      },
      'template.render': {
        keywords:
          '渲染模板 · Render template · テンプレート描画 · Générer un modèle · Vorlage rendern · 模板渲染',
        description: 'Render a template with input data.',
      },
      'xlsx.read': {
        keywords:
          '读取 Excel · Read Excel · Excel を読み込む · Lire Excel · Excel lesen · 读表 读取表格 读excel',
        description: 'Read data from an Excel sheet.',
      },
      'xlsx.write': {
        keywords:
          '写入 Excel · Write Excel · Excel に書き込む · Écrire un fichier Excel · Excel schreiben · 写表 写入表格 写excel',
        description: 'Write data to an Excel workbook.',
      },
      'xlsx.append': {
        keywords:
          '追加 Excel 行 · Append Excel rows · Excel に行を追加 · Ajouter des lignes Excel · Excel-Zeilen anhängen · 追加行 写入行',
        description: 'Append rows to an Excel sheet.',
      },
      'xlsx.update_rows': {
        keywords:
          '更新 Excel 行 · Update Excel rows · Excel の行を更新 · Modifier des lignes Excel · Excel-Zeilen ändern · 更新行 修改行',
        description: 'Update Excel rows by key.',
      },
      'xlsx.write_cells': {
        keywords:
          '写入 Excel 单元格 · Write Excel cells · Excel のセルを書き込む · Écrire des cellules Excel · Excel-Zellen schreiben · 写入单元格',
        description: 'Write values to specific Excel cells.',
      },
      'xlsx.list_sheets': {
        keywords:
          '列出 Excel 工作表 · List Excel sheets · Excel シート一覧 · Lister les feuilles Excel · Excel-Blätter auflisten · 工作表列表',
        description: 'List sheets in an Excel workbook.',
      },
      'xlsx.sheet': {
        keywords:
          '管理 Excel 工作表 · Manage Excel sheets · Excel シート管理 · Gérer les feuilles Excel · Excel-Blätter verwalten · 工作表管理',
        description: 'Manage sheets in an Excel file.',
      },
      'xlsx.info': {
        keywords:
          '查看 Excel 信息 · Inspect Excel workbook · Excel ブック情報 · Inspecter le classeur Excel · Excel-Informationen · 工作簿 元数据',
        description: 'Inspect an Excel workbook.',
      },
      'xlsx.convert': {
        keywords:
          '转换 Excel 格式 · Convert Excel · Excel を変換 · Convertir Excel · Excel konvertieren · 格式转换 转换表格',
        description: 'Convert an Excel workbook.',
      },
      'xlsx.validate': {
        keywords:
          '校验 Excel · Validate Excel · Excel を検証 · Valider Excel · Excel prüfen · 验证表格 验证excel',
        description: 'Check required Excel columns.',
      },
      'xlsx.extract': {
        keywords:
          '提取 Excel 数据 · Extract Excel data · Excel データ抽出 · Extraire des données Excel · Excel-Daten extrahieren · 数据提取 表格提取 智能提取',
        description: 'Extract structured data from Excel.',
      },
    },
  },
  {
    id: 'automation',
    title: 'AI & automation',
    actions: {
      'agent.run': {
        keywords:
          '运行智能体 · Run agent · エージェントを実行 · Exécuter un agent · Agent ausführen · agent ai 智能体 执行智能体 代理',
        description: 'Run a CLI agent from a provider.',
      },
      'mcp.call': {
        keywords:
          '调用 MCP 工具 · Call MCP tool · MCP ツールを呼び出す · Appeler un outil MCP · MCP-Tool aufrufen · mcp 调用工具 工具调用 tool',
        description: 'Call a tool on a remote MCP server.',
      },
      'chat.completion': {
        keywords:
          '生成对话回复 · Chat completion · チャット応答 · Réponse du modèle · Chat-Antwort · llm chat 大模型 对话 聊天',
        description: 'Generate a reply with a language model.',
      },
      'a2a.send': {
        keywords:
          '发送 A2A 消息 · Send A2A message · A2A メッセージ送信 · Envoyer un message A2A · A2A-Nachricht senden · 智能体 agent 消息',
        description: 'Send a message to a remote A2A agent.',
      },
      'a2a.get_task': {
        keywords:
          '查询 A2A 任务 · Get A2A task · A2A タスク取得 · Lire une tâche A2A · A2A-Aufgabe abrufen · 智能体 agent 任务状态',
        description: 'Read the state and artifacts of a remote A2A task.',
      },
      'browser.run': {
        keywords:
          '浏览器自动化 · Run browser actions · ブラウザ操作 · Automatiser le navigateur · Browser automatisieren · 网页 浏览器 操作',
        description: 'Perform actions in a browser.',
      },
      'browser.extract': {
        keywords:
          '提取网页数据 · Extract web data · ページデータ抽出 · Extraire des données web · Webdaten extrahieren · 网页 浏览器 抓取 爬虫 scrape',
        description: 'Extract structured data from a page.',
      },
      'computer.run': {
        keywords:
          '桌面自动化 · Run desktop actions · デスクトップ操作 · Automatiser le bureau · Desktop automatisieren · 电脑 计算机 操作',
        description: 'Automate desktop actions.',
      },
      'computer.extract': {
        keywords:
          '提取屏幕数据 · Extract screen data · 画面情報を抽出 · Extraire des données à l’écran · Bildschirmdaten extrahieren · 电脑 桌面 计算机',
        description: 'Extract data from the screen.',
      },
      'harness.run': {
        keywords:
          '运行 Harness · Run harness · Harness を実行 · Exécuter le harnais · Harness starten · harness agent 智能体',
        description: 'Run a prompt with a harness.',
      },
    },
  },
  {
    id: 'state',
    title: 'State & outputs',
    actions: {
      'log.write': {
        keywords:
          '写入日志 · Write log · ログ出力 · Écrire un journal · Protokoll schreiben · echo log 日志 打印 输出日志 日志输出 日志记录',
        description: 'Write a message to the run log.',
      },
      'outputs.write': {
        keywords:
          '写入工作流输出 · Write workflow outputs · 出力値を設定 · Publier les sorties · Ausgaben setzen · 发布输出 输出变量 工作流 输出',
        description: 'Publish values as outputs of the run.',
      },
      'state.get': {
        keywords:
          '读取状态 · Get state · 状態を取得 · Lire l’état · Status lesen · 读取工作流状态 状态变量',
        description: 'Read a key of the workflow state.',
      },
      'state.set': {
        keywords:
          '设置状态 · Set state · 状態を設定 · Définir l’état · Status setzen · 设置工作流状态 状态变量',
        description: 'Store a value in the workflow state.',
      },
      'state.list': {
        keywords:
          '列出状态键 · List state keys · 状態キーの一覧 · Lister les clés · Statusschlüssel auflisten · 工作流状态 状态列表',
        description: 'List the keys of the workflow state.',
      },
      'state.diff': {
        keywords:
          '检测状态变化 · Compare state · 状態変化を検出 · Comparer l’état · Status vergleichen · 工作流状态 比较 差异 变更',
        description:
          'Tell whether a value changed since the last run, and store it.',
      },
      'state.delete': {
        keywords:
          '删除状态键 · Delete state key · 状態キーを削除 · Supprimer une clé · Statusschlüssel löschen · 删除工作流状态 状态变量',
        description: 'Delete a key of the workflow state.',
      },
      noop: {
        keywords:
          '空操作 · No operation · 何もしない · Ne rien faire · Leere Aktion · 跳过 空步骤 占位符 placeholder',
        description: 'Leave a placeholder step.',
      },
    },
  },
];

const other: Category = { id: 'other', title: 'Other actions', actions: {} };
const custom: Category = { id: 'custom', title: 'Custom actions', actions: {} };
const byName = new Map(
  categories.flatMap((category) =>
    Object.keys(category.actions).map((name) => [name, category] as const)
  )
);

function categoryOf(entry: ActionCatalogEntry) {
  return entry.source === 'custom' || entry.namespace === 'custom'
    ? custom
    : (byName.get(entry.name) ?? other);
}

type Translate = (key: string) => string;

function describeAction(
  entry: ActionCatalogEntry,
  translate: Translate
): string {
  const category = categoryOf(entry);
  if (category === custom || category === other)
    return entry.description?.trim() || entry.name;
  const own = category.actions[entry.name]?.description;
  if (own) return translate(own);
  const text = entry.description?.trim();
  if (text && text !== entry.name) return text;
  const fallback = POPULAR_BLURBS.get(entry.name);
  return fallback ? translate(fallback) : entry.name;
}

interface Section {
  id: string;
  title: string;
  entries: ActionCatalogEntry[];
}

// Regroup only contiguous matches. Moving a weaker match up to join a
// category would make keyboard navigation disagree with the search order.
function searchSections(
  ranked: ActionCatalogEntry[],
  ts: Translate
): Section[] {
  const sections: Section[] = [];
  for (const entry of ranked) {
    const { id, title } = categoryOf(entry);
    const last = sections[sections.length - 1];
    if (last?.id === id) last.entries.push(entry);
    else if (sections.length === 3 || sections.some((s) => s.id === id)) {
      return [{ id: 'results', title: ts('Search results'), entries: ranked }];
    } else sections.push({ id, title: ts(title), entries: [entry] });
  }
  return sections;
}

// Build once per catalog and locale, not for every keystroke. Keep references
// to the original entries so previews and insertion always use schema data.
export function indexSteps(catalog: ActionCatalogEntry[], ts: Translate) {
  const entries = new Map(catalog.map((entry) => [entry.name, entry]));
  const descriptions = new Map<ActionCatalogEntry, string>();
  const searchText = new Map<ActionCatalogEntry, string>();
  const groups: Section[] = [];
  for (const category of [...categories, other, custom]) {
    const candidates =
      category === other || category === custom
        ? catalog
        : Object.keys(category.actions).map((name) => entries.get(name));
    const title = ts(category.title);
    const group: Section = { id: category.id, title, entries: [] };
    for (const entry of candidates) {
      if (!entry || categoryOf(entry) !== category) continue;
      const description = describeAction(entry, ts);
      const keywords =
        byName.has(entry.name) && category !== custom
          ? category.actions[entry.name]?.keywords
          : '';
      descriptions.set(entry, description);
      searchText.set(
        entry,
        [
          keywords,
          category.title,
          title,
          description,
          describeAction(entry, (key) => key),
        ].join(' ')
      );
      group.entries.push(entry);
    }
    if (group.entries.length) groups.push(group);
  }
  const ordered = groups.flatMap((group) => group.entries);
  return {
    groups,
    descriptions,
    search: (query: string, aliases?: AliasMap) =>
      searchSections(
        rankCatalog(
          ordered,
          query,
          aliases,
          (entry) => searchText.get(entry) ?? ''
        ),
        ts
      ),
  };
}

export function buildSections(
  catalog: ActionCatalogEntry[],
  query: string,
  recent: string[],
  titles: {
    recent: string;
    popular: string;
    favourites?: string;
  },
  options: {
    favourites?: string[];
    aliases?: AliasMap;
    index?: ReturnType<typeof indexSteps>;
    /** Translates a line that the panel shows, for the search. */
    translate?: (text: string) => string;
  } = {}
): Section[] {
  const ts = options.translate ?? ((text: string) => text);

  const index = options.index ?? indexSteps(catalog, ts);
  if (query.trim()) return index.search(query, options.aliases);
  const remaining = new Map(catalog.map((entry) => [entry.name, entry]));
  const sections: Section[] = [];
  const add = (id: string, title: string, names: Iterable<string>) => {
    const entries: ActionCatalogEntry[] = [];
    for (const name of names) {
      const entry = remaining.get(name);
      if (entry) {
        entries.push(entry);
        remaining.delete(name);
      }
    }
    if (entries.length) sections.push({ id, title, entries });
  };

  add(
    'favourites',
    titles.favourites ?? 'Favourites',
    options.favourites ?? []
  );
  add('recent', titles.recent, recent);
  add('popular', titles.popular, POPULAR_ACTIONS);
  for (const group of index.groups) {
    add(
      group.id,
      group.title,
      group.entries.map((entry) => entry.name)
    );
  }
  return sections;
}
