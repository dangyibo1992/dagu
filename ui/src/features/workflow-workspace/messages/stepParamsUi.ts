// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export const httpHelp = {
  method: 'HTTP method for action: http.request.',
  connection:
    "Name of the connection whose token the request carries, only over HTTPS to the connection's bound hosts. A literal name. Cannot be combined with debug: true, skip_tls_verify: true, an Authorization or Host header, or a command URL.",
  url: 'Request URL for action: http.request.',
  timeout: 'Request timeout in seconds. If exceeded, the request is cancelled.',
  headers:
    'HTTP headers to include in the request. Key-value pairs where values are strings.',
  query:
    'Query parameters to append to the URL. Key-value pairs where values are strings.',
  body: 'Request body content. Can be JSON, XML, or plain text depending on Content-Type header.',
  form: 'Multipart form fields mapping server field names to values. Cannot be combined with body.',
  files:
    'Files to upload as multipart form data, mapping server field names to local paths. Relative paths resolve from the step working directory. Cannot be combined with body.',
  silent:
    'When true, suppresses response headers and status in output on success.',
  debug: 'Enable debug mode to log detailed request/response information.',
  json: 'When true, formats output as JSON including status_code, headers, and parsed body.',
  format: 'Response output format. Use "json" for structured output.',
  skip_tls_verify:
    'Skip TLS certificate verification. WARNING: Only use for testing with self-signed certificates.',
  status_exit_codes:
    'Map a non-2xx HTTP status code (e.g. "404") or class (e.g. "5xx") to the step exit code (0-255). An exact code wins over a class. A status mapped to 0 is a success; an unmapped one exits 1.',
  output: 'Path to write the response body to (file output mode).',
} as const;

export default defineMessages({
  en: {
    [httpHelp.method]: httpHelp.method,
    [httpHelp.connection]: httpHelp.connection,
    [httpHelp.url]: httpHelp.url,
    [httpHelp.timeout]: httpHelp.timeout,
    [httpHelp.headers]: httpHelp.headers,
    [httpHelp.query]: httpHelp.query,
    [httpHelp.body]: httpHelp.body,
    [httpHelp.form]: httpHelp.form,
    [httpHelp.files]: httpHelp.files,
    [httpHelp.silent]: httpHelp.silent,
    [httpHelp.debug]: httpHelp.debug,
    [httpHelp.json]: httpHelp.json,
    [httpHelp.format]: httpHelp.format,
    [httpHelp.skip_tls_verify]: httpHelp.skip_tls_verify,
    [httpHelp.status_exit_codes]: httpHelp.status_exit_codes,
    [httpHelp.output]: httpHelp.output,
    'Jump to parameter': 'Jump to parameter',
    'Required fields {filled}/{total}': 'Required fields {filled}/{total}',
    'Fields set {filled}/{total}': 'Fields set {filled}/{total}',
    'Use unique keys to apply these changes.':
      'Use unique keys to apply these changes.',
    'Values without a key are not saved.':
      'Values without a key are not saved.',
    'These fields are preserved. Edit them in YAML.':
      'These fields are preserved. Edit them in YAML.',
    'Entry {index}': 'Entry {index}',
  },
  'zh-CN': {
    [httpHelp.method]: 'HTTP 请求方法。',
    [httpHelp.connection]:
      '使用连接的字面名称。令牌仅通过 HTTPS 发送给绑定的主机。不能与 debug: true、skip_tls_verify: true、Authorization 或 Host 请求头、命令中的 URL 同时使用。',
    [httpHelp.url]: '请求的目标 URL。',
    [httpHelp.timeout]: '请求超时秒数。超时后取消请求。',
    [httpHelp.headers]: '随请求发送的 HTTP 请求头。每个键对应一个字符串值。',
    [httpHelp.query]: '追加到 URL 的查询参数。每个键对应一个字符串值。',
    [httpHelp.body]:
      '请求正文。根据 Content-Type 请求头填写 JSON、XML 或纯文本。',
    [httpHelp.form]: '多部分表单的服务端字段名及对应值。不能与 body 同时使用。',
    [httpHelp.files]:
      '多部分上传的服务端字段名和本地文件路径。相对路径以步骤工作目录为基准。不能与 body 同时使用。',
    [httpHelp.silent]: '请求成功时不输出响应头和状态。',
    [httpHelp.debug]: '记录请求和响应的详细调试信息。',
    [httpHelp.json]: '输出 JSON，包含 status_code、响应头和解析后的正文。',
    [httpHelp.format]: '响应输出格式。选择 json 可输出结构化数据。',
    [httpHelp.skip_tls_verify]:
      '跳过 TLS 证书验证。仅限使用自签名证书的测试环境。',
    [httpHelp.status_exit_codes]:
      '将非 2xx 状态码（如 404）或类别（如 5xx）映射到步骤退出码（0–255）。精确匹配优先。0 表示成功，未匹配时退出码为 1。',
    [httpHelp.output]: '文件输出模式下写入响应正文的路径。',
    'Jump to parameter': '跳转到参数',
    'Required fields {filled}/{total}': '必填项 {filled}/{total}',
    'Fields set {filled}/{total}': '已填写 {filled}/{total}',
    'Use unique keys to apply these changes.': '键名重复。请修改后再应用更改。',
    'Values without a key are not saved.': '未填写键名的值不会保存。',
    'These fields are preserved. Edit them in YAML.':
      '已保留这些字段，请在 YAML 中编辑。',
    'Entry {index}': '第 {index} 项',
  },
  ja: {
    [httpHelp.method]: 'HTTP リクエストのメソッド。',
    [httpHelp.connection]:
      '接続名を直接指定します。トークンは HTTPS で接続先に登録されたホストにのみ送信されます。debug: true、skip_tls_verify: true、Authorization または Host ヘッダー、コマンドの URL と併用できません。',
    [httpHelp.url]: 'リクエストの送信先 URL。',
    [httpHelp.timeout]:
      'タイムアウトまでの秒数。超過するとリクエストを中止します。',
    [httpHelp.headers]:
      '送信する HTTP ヘッダー。各キーに文字列の値を指定します。',
    [httpHelp.query]:
      'URL に追加するクエリパラメーター。各キーに文字列の値を指定します。',
    [httpHelp.body]:
      'リクエスト本文。Content-Type ヘッダーに合わせて JSON、XML またはプレーンテキストを指定します。',
    [httpHelp.form]:
      'マルチパートフォームのサーバー側のフィールド名と値。body と併用できません。',
    [httpHelp.files]:
      'マルチパートで送信するファイルのサーバー側のフィールド名とローカルパス。相対パスの基準はステップの作業ディレクトリです。body と併用できません。',
    [httpHelp.silent]: '成功時にレスポンスヘッダーとステータスを出力しません。',
    [httpHelp.debug]:
      'リクエストとレスポンスの詳細をデバッグログに記録します。',
    [httpHelp.json]:
      'status_code、ヘッダー、解析した本文を JSON 形式で出力します。',
    [httpHelp.format]:
      'レスポンスの出力形式。構造化データには json を選択します。',
    [httpHelp.skip_tls_verify]:
      'TLS 証明書の検証を省略します。自己署名証明書によるテストにのみ使用してください。',
    [httpHelp.status_exit_codes]:
      '2xx 以外の HTTP ステータスコード（404 など）またはクラス（5xx など）を終了コード（0～255）に割り当てます。完全一致が優先されます。0 は成功、未指定時は 1 です。',
    [httpHelp.output]: 'ファイル出力時にレスポンス本文を書き込むパス。',
    'Jump to parameter': 'パラメーターへ移動',
    'Required fields {filled}/{total}': '必須項目 {filled}/{total}',
    'Fields set {filled}/{total}': '入力済み {filled}/{total}',
    'Use unique keys to apply these changes.':
      '変更を適用するには、重複するキーを変更してください。',
    'Values without a key are not saved.': 'キーのない値は保存されません。',
    'These fields are preserved. Edit them in YAML.':
      'これらの項目は保持されます。YAML で編集してください。',
    'Entry {index}': '{index} 番目の項目',
  },
  de: {
    [httpHelp.method]: 'HTTP-Methode für die Anfrage.',
    [httpHelp.connection]:
      'Verbindungsnamen direkt angeben. Das Token wird nur per HTTPS an gebundene Hosts gesendet. Nicht mit debug: true, skip_tls_verify: true, den Headern Authorization oder Host oder einer URL im Befehl kombinieren.',
    [httpHelp.url]: 'Ziel-URL der Anfrage.',
    [httpHelp.timeout]:
      'Zeitlimit in Sekunden. Danach wird die Anfrage abgebrochen.',
    [httpHelp.headers]:
      'HTTP-Header der Anfrage. Jedem Schlüssel eine Zeichenfolge zuweisen.',
    [httpHelp.query]:
      'Abfrageparameter für die URL. Jedem Schlüssel eine Zeichenfolge zuweisen.',
    [httpHelp.body]:
      'Anfrageinhalt als JSON, XML oder Klartext, passend zum Header Content-Type.',
    [httpHelp.form]:
      'Serverseitige Feldnamen und Werte des Multipart-Formulars. Nicht mit body kombinieren.',
    [httpHelp.files]:
      'Feldnamen auf dem Server und lokale Dateipfade für den Multipart-Upload. Relative Pfade beziehen sich auf das Arbeitsverzeichnis des Schritts. Nicht mit body kombinieren.',
    [httpHelp.silent]: 'Bei Erfolg Antwort-Header und Status ausblenden.',
    [httpHelp.debug]:
      'Details der Anfrage und Antwort im Debug-Protokoll erfassen.',
    [httpHelp.json]:
      'JSON mit status_code, Headern und ausgewertetem Antwortinhalt ausgeben.',
    [httpHelp.format]:
      'Ausgabeformat der Antwort. Für strukturierte Daten json wählen.',
    [httpHelp.skip_tls_verify]:
      'TLS-Zertifikatsprüfung überspringen. Nur für Tests mit selbstsignierten Zertifikaten verwenden.',
    [httpHelp.status_exit_codes]:
      'HTTP-Codes außerhalb von 2xx (z. B. 404) oder Klassen (z. B. 5xx) einem Exitcode von 0 bis 255 zuordnen. Exakte Treffer haben Vorrang. 0 gilt als Erfolg, ohne Treffer gilt 1.',
    [httpHelp.output]: 'Dateipfad für den Antwortinhalt bei Dateiausgabe.',
    'Jump to parameter': 'Zum Parameter',
    'Required fields {filled}/{total}': 'Pflichtfelder {filled}/{total}',
    'Fields set {filled}/{total}': 'Ausgefüllt {filled}/{total}',
    'Use unique keys to apply these changes.':
      'Verwenden Sie eindeutige Schlüssel, um die Änderungen zu übernehmen.',
    'Values without a key are not saved.':
      'Werte ohne Schlüssel werden nicht gespeichert.',
    'These fields are preserved. Edit them in YAML.':
      'Diese Felder bleiben erhalten. Bearbeiten Sie sie in YAML.',
    'Entry {index}': 'Eintrag {index}',
  },
  fr: {
    [httpHelp.method]: 'Méthode de la requête HTTP.',
    [httpHelp.connection]:
      'Indiquez le nom littéral de la connexion. Le jeton est transmis uniquement par HTTPS aux hôtes associés. Ne combinez pas cette option avec debug ou skip_tls_verify activé, un en-tête Authorization ou Host, ou une URL dans la commande.',
    [httpHelp.url]: 'URL de destination de la requête.',
    [httpHelp.timeout]: 'Délai en secondes avant l’annulation de la requête.',
    [httpHelp.headers]:
      'En-têtes HTTP à envoyer. Chaque clé a une valeur de type chaîne.',
    [httpHelp.query]:
      'Paramètres de requête à ajouter à l’URL. Chaque clé a une valeur de type chaîne.',
    [httpHelp.body]:
      'Corps de la requête en JSON, XML ou texte brut selon l’en-tête Content-Type.',
    [httpHelp.form]:
      'Noms des champs côté serveur et valeurs du formulaire multipart. Incompatible avec body.',
    [httpHelp.files]:
      'Associez chaque champ du serveur à un chemin local pour l’envoi multipart. Les chemins relatifs partent du répertoire de travail de l’étape. Incompatible avec body.',
    [httpHelp.silent]:
      'Masquer les en-têtes et le statut de la réponse en cas de succès.',
    [httpHelp.debug]:
      'Consigner les détails de la requête et de la réponse dans le journal de débogage.',
    [httpHelp.json]:
      'Produire du JSON avec status_code, les en-têtes et le corps analysé.',
    [httpHelp.format]:
      'Format de sortie de la réponse. Choisissez json pour des données structurées.',
    [httpHelp.skip_tls_verify]:
      'Ignorer la vérification du certificat TLS. À réserver aux tests avec des certificats autosignés.',
    [httpHelp.status_exit_codes]:
      'Associez un code HTTP hors 2xx (404) ou une classe (5xx) à un code de sortie de 0 à 255. Le code exact est prioritaire. 0 indique un succès. Sans correspondance, le code est 1.',
    [httpHelp.output]:
      'Chemin du fichier où écrire le corps de la réponse en mode fichier.',
    'Jump to parameter': 'Aller au paramètre',
    'Required fields {filled}/{total}': 'Obligatoires {filled}/{total}',
    'Fields set {filled}/{total}': 'Champs remplis {filled}/{total}',
    'Use unique keys to apply these changes.':
      'Utilisez des clés uniques pour appliquer ces modifications.',
    'Values without a key are not saved.':
      'Les valeurs sans clé ne sont pas enregistrées.',
    'These fields are preserved. Edit them in YAML.':
      'Ces champs sont conservés. Modifiez-les en YAML.',
    'Entry {index}': 'Entrée {index}',
  },
});
