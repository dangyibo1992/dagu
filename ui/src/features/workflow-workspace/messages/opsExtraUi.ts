// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { defineMessages } from './define';

export default defineMessages({
  en: {
    'Detect automatically': 'Detect automatically',
    'The tenant is detected when you test or save.':
      'The tenant is detected when you test or save.',
    'Use only one active connection per app to avoid missed approvals.':
      'Use only one active connection per app to avoid missed approvals.',
    'Choose a group or recipient': 'Choose a group or recipient',
    '{count} linked accounts': '{count} linked accounts',
    'Workflow approvals': 'Workflow approvals',
    '{count} allowed steps': '{count} allowed steps',
    'Feishu approval permissions': 'Feishu approval permissions',
    'Only linked users with execute permission can approve selected steps.':
      'Only linked users with execute permission can approve selected steps.',
    'Clear the Open ID to unlink this account.':
      'Clear the Open ID to unlink this account.',
    'Could not load approval steps.': 'Could not load approval steps.',
    'Configure the Feishu app in Operations first.':
      'Configure the Feishu app in Operations first.',
    'Feishu is unavailable. Enter the tenant key in Advanced settings.':
      'Feishu is unavailable. Enter the tenant key in Advanced settings.',
    'Allow the app to read tenant information or enter the tenant key in Advanced settings.':
      'Allow the app to read tenant information or enter the tenant key in Advanced settings.',
    'Could not authenticate with Feishu. Check the platform, credentials and connection.':
      'Could not authenticate with Feishu. Check the platform, credentials and connection.',
    'Configure OpenID Connect sign-in and role assignments.':
      'Configure OpenID Connect sign-in and role assignments.',
    'Issuer URL': 'Issuer URL',
    'Redirect URI': 'Redirect URI',
    'Test discovery': 'Test discovery',
    'Discovery checks the issuer and HTTPS endpoints. Verify sign-in separately after saving.':
      'Discovery checks the issuer and HTTPS endpoints. Verify sign-in separately after saving.',
    'Access preview': 'Access preview',
    'Checks the draft against saved roles. No sign-in, account creation or changes. Project and server restrictions still apply.':
      'Checks the draft against saved roles. No sign-in, account creation or changes. Project and server restrictions still apply.',
    'No OIDC settings saved.': 'No OIDC settings saved.',
    'Saved OIDC sign-in is disabled.': 'Saved OIDC sign-in is disabled.',
    'Sample subject (sub)': 'Sample subject (sub)',
    'Groups (one per line)': 'Groups (one per line)',
    'Preview access': 'Preview access',
    'Checking access…': 'Checking access…',
    'Policy allows access': 'Policy allows access',
    'Policy denies access': 'Policy denies access',
    'Local account binding': 'Local account binding',
    'No local binding': 'No local binding',
    'No matching rule.': 'No matching rule.',
    'This binding requires an active local account.':
      'This binding requires an active local account.',
    'The assignment must match the local account’s built-in role.':
      'The assignment must match the local account’s built-in role.',
    'This SSO account is disabled.': 'This SSO account is disabled.',
    'The role conflicts with existing workspace or project access.':
      'The role conflicts with existing workspace or project access.',
    'Check the rules and local account mappings for missing or duplicate entries.':
      'Check the rules and local account mappings for missing or duplicate entries.',
    'Could not preview access. Check your session and try again.':
      'Could not preview access. Check your session and try again.',
    'Pin a local repository name to an exact commit.':
      'Pin a local repository name to an exact commit.',
    'The local repository name, not a remote URL.':
      'The local repository name, not a remote URL.',
    'Commit SHA': 'Commit SHA',
    '40 hexadecimal characters': '40 hexadecimal characters',
    'Validate local pin': 'Validate local pin',
    'A scheduled command publishes the pinned commit. Saving does not publish.':
      'A scheduled command publishes the pinned commit. Saving does not publish.',
    'Store an HTTPS endpoint for operational notifications.':
      'Store an HTTPS endpoint for operational notifications.',
    'Webhook URL': 'Webhook URL',
    'The notification endpoint must use HTTPS.':
      'The notification endpoint must use HTTPS.',
    'Send test notification': 'Send test notification',
    'Testing sends a real notification.': 'Testing sends a real notification.',
    'Feishu approvals': 'Feishu approvals',
    'Handle Dagu approval steps in Feishu or Lark with an enterprise self-built app, its bot, and a long connection. Cards only go to explicitly allowed workflow steps.':
      'Handle Dagu approval steps in Feishu or Lark with an enterprise self-built app, its bot, and a long connection. Cards only go to explicitly allowed workflow steps.',
    'The app ID of the enterprise self-built application that sends the cards.':
      'The app ID of the enterprise self-built application that sends the cards.',
    'The tenant the app belongs to. Every card is bound to this tenant.':
      'The tenant the app belongs to. Every card is bound to this tenant.',
    'Default approval chat ID (optional)':
      'Default approval chat ID (optional)',
    'Leave blank for channel routes only. This group receives allowlisted approvals without an explicit route.':
      'Leave blank for channel routes only. This group receives allowlisted approvals without an explicit route.',
    'App secret': 'App secret',
    'Write-only; it is never returned. Re-enter it when changing platform, tenant or App ID.':
      'Write-only; it is never returned. Re-enter it when changing platform, tenant or App ID.',
    'Validate settings': 'Validate settings',
    'Testing validates this draft on the server. It does not save this form, open the long connection, or send any message.':
      'Testing validates this draft on the server. It does not save this form, open the long connection, or send any message.',
    'Role management': 'Role management',
    'Create named roles for OIDC groups and users. Assign saved roles on the OIDC tab.':
      'Create named roles for OIDC groups and users. Assign saved roles on the OIDC tab.',
    'Validate roles': 'Validate roles',
    'Changes require SSO users to sign in again. Remove assignments before deleting a role.':
      'Changes require SSO users to sign in again. Remove assignments before deleting a role.',
    'Create a role first.': 'Create a role first.',
    'Enter a name and select permissions for each role.':
      'Enter a name and select permissions for each role.',
    'Accounts must be a JSON object mapping OIDC subjects to user IDs.':
      'Accounts must be a JSON object mapping OIDC subjects to user IDs.',
    'Enter an OIDC subject for every account mapping.':
      'Enter an OIDC subject for every account mapping.',
    'Select a Dagu user for every account mapping.':
      'Select a Dagu user for every account mapping.',
    'Each OIDC subject can appear only once.':
      'Each OIDC subject can appear only once.',
    'OIDC account mappings must reference existing Dagu users.':
      'OIDC account mappings must reference existing Dagu users.',
    'Commit SHA must contain exactly 40 hexadecimal characters.':
      'Commit SHA must contain exactly 40 hexadecimal characters.',
    'Webhook URL must use HTTPS.': 'Webhook URL must use HTTPS.',
    'Webhook URL must be a valid HTTPS URL.':
      'Webhook URL must be a valid HTTPS URL.',
    'Enter the Feishu app secret.': 'Enter the Feishu app secret.',
    'Allowed steps must be a JSON array of workflow and step pairs.':
      'Allowed steps must be a JSON array of workflow and step pairs.',
    'Enter a workflow and a step for every allowed pair.':
      'Enter a workflow and a step for every allowed pair.',
    'Workflow and step names must be 256 characters or fewer.':
      'Workflow and step names must be 256 characters or fewer.',
    'Each workflow and step pair can appear only once.':
      'Each workflow and step pair can appear only once.',
    'Bindings must be a JSON object mapping Feishu open IDs to Dagu user IDs.':
      'Bindings must be a JSON object mapping Feishu open IDs to Dagu user IDs.',
    'Bind each Feishu open ID using letters, digits, underscores, and hyphens.':
      'Bind each Feishu open ID using letters, digits, underscores, and hyphens.',
    'Select a Dagu user for every Feishu binding.':
      'Select a Dagu user for every Feishu binding.',
    'Each Feishu open ID can be bound only once.':
      'Each Feishu open ID can be bound only once.',
    'Bind each Dagu user to one Feishu identity only.':
      'Bind each Dagu user to one Feishu identity only.',
    'Feishu bindings must reference active Dagu users.':
      'Feishu bindings must reference active Dagu users.',
    'Accounts JSON': 'Accounts JSON',
    'Accounts must be a JSON object mapping subject strings to user ID strings.':
      'Accounts must be a JSON object mapping subject strings to user ID strings.',
    'Account mappings (optional)': 'Account mappings (optional)',
    'Only for linking an existing local account. When RBAC rules are set, the assigned role must match the local role.':
      'Only for linking an existing local account. When RBAC rules are set, the assigned role must match the local role.',
    'Select a user': 'Select a user',
    'No account mappings.': 'No account mappings.',
    'Add mapping': 'Add mapping',
    'Allowed steps JSON': 'Allowed steps JSON',
    'Allowed steps (optional)': 'Allowed steps (optional)',
    'Only exact workflow and step pairs may receive a card. An empty list allows nothing.':
      'Only exact workflow and step pairs may receive a card. An empty list allows nothing.',
    'No allowed steps.': 'No allowed steps.',
    'Add allowed step': 'Add allowed step',
    'Bindings JSON': 'Bindings JSON',
    'Approver bindings (optional)': 'Approver bindings (optional)',
    'Bind a Feishu open ID to an immutable Dagu user ID. Identity is never inferred from a name, an e-mail address, or chat membership.':
      'Bind a Feishu open ID to an immutable Dagu user ID. Identity is never inferred from a name, an e-mail address, or chat membership.',
    'No approver bindings.': 'No approver bindings.',
    'Add binding': 'Add binding',
    'Loading connection status…': 'Loading connection status…',
    'A Feishu app serves exactly one active long connection. This also applies to Lark. If another Dagu instance or client is already connected with the same App ID, card callbacks conflict: Feishu delivers each event to one connection only, so some approvals may never reach this server. Stop the other connection or use a dedicated app before enabling.':
      'A Feishu app serves exactly one active long connection. This also applies to Lark. If another Dagu instance or client is already connected with the same App ID, card callbacks conflict: Feishu delivers each event to one connection only, so some approvals may never reach this server. Stop the other connection or use a dedicated app before enabling.',
    'No audit entries.': 'No audit entries.',
    Time: 'Time',
    'OIDC subject {index}': 'OIDC subject {index}',
    'Dagu user {index}': 'Dagu user {index}',
    'Remove mapping {index}': 'Remove mapping {index}',
    'Allowed workflow {index}': 'Allowed workflow {index}',
    'Allowed step {index}': 'Allowed step {index}',
    'Remove allowed step {index}': 'Remove allowed step {index}',
    'Feishu open ID {index}': 'Feishu open ID {index}',
    'Bound Dagu user {index}': 'Bound Dagu user {index}',
    'Remove binding {index}': 'Remove binding {index}',
    'OIDC subject (sub)': 'OIDC subject (sub)',
    'Feishu open_id': 'Feishu open_id',
    '{bindings} bindings · {routes} allowed steps':
      '{bindings} bindings · {routes} allowed steps',
    'App {id}': 'App {id}',
    'tenant key': 'tenant key',
    'chat ID': 'chat ID',
    'Enter the Feishu {label}.': 'Enter the Feishu {label}.',
    'The Feishu {label} may only use letters, digits, underscores, and hyphens.':
      'The Feishu {label} may only use letters, digits, underscores, and hyphens.',
    'Enter an exact group or subject and choose a role for each rule.':
      'Enter an exact group or subject and choose a role for each rule.',
    'Use one role per group or user.': 'Use one role per group or user.',
    'Recent operations settings changes.':
      'Recent operations settings changes.',
    'Open OIDC login': 'Open OIDC login',
    'Role definitions valid.': 'Role definitions valid.',
    'Issuer discovery succeeded. Verify sign-in separately.':
      'Issuer discovery succeeded. Verify sign-in separately.',
    'Test message delivered.': 'Test message delivered.',
    'Local commit and dags directory found.':
      'Local commit and dags directory found.',
    'Feishu settings are valid. No message was sent.':
      'Feishu settings are valid. No message was sent.',
    'Reconnecting…': 'Reconnecting…',
    'The Feishu connection is not running on this server':
      'The Feishu connection is not running on this server',
    'The Feishu settings do not validate; fix them in Operations settings.':
      'The Feishu settings do not validate; fix them in Operations settings.',
    'This server records no run events, so it cannot send approval cards.':
      'This server records no run events, so it cannot send approval cards.',
    'The Feishu connection could not start; check the server log.':
      'The Feishu connection could not start; check the server log.',
    'Connecting to Feishu.': 'Connecting to Feishu.',
    'Long connection to Feishu is running.':
      'Long connection to Feishu is running.',
    'The long connection to Feishu dropped; reconnecting.':
      'The long connection to Feishu dropped; reconnecting.',
  },
  'zh-CN': {
    'Detect automatically': '自动识别',
    'The tenant is detected when you test or save.':
      '测试或保存时自动识别企业。',
    'Use only one active connection per app to avoid missed approvals.':
      '每个应用只保留一个长连接，避免漏收审批。',
    'Choose a group or recipient': '设置接收人或群聊',
    '{count} linked accounts': '{count} 个已绑定账号',
    'Workflow approvals': '工作流审批',
    '{count} allowed steps': '{count} 个已授权步骤',
    'Feishu approval permissions': '飞书审批授权',
    'Only linked users with execute permission can approve selected steps.':
      '只有已绑定且有执行权限的用户可以审批所选步骤。',
    'Clear the Open ID to unlink this account.':
      '留空解除绑定。审批需要工作流执行权限。',
    'Could not load approval steps.': '无法加载审批步骤。',
    'Configure the Feishu app in Operations first.':
      '请先在运维设置中配置飞书应用。',
    'Feishu is unavailable. Enter the tenant key in Advanced settings.':
      '飞书服务不可用，请在高级设置中填写租户标识。',
    'Allow the app to read tenant information or enter the tenant key in Advanced settings.':
      '请授予应用读取企业信息的权限，或在高级设置中填写租户标识。',
    'Could not authenticate with Feishu. Check the platform, credentials and connection.':
      '飞书认证失败，请检查平台、凭证和网络。',
    'Configure OpenID Connect sign-in and role assignments.':
      '配置 OpenID Connect 登录与角色分配。',
    'Issuer URL': '签发者 URL',
    'Redirect URI': '重定向 URI',
    'Test discovery': '测试服务发现',
    'Discovery checks the issuer and HTTPS endpoints. Verify sign-in separately after saving.':
      '服务发现只检查签发方及 HTTPS 端点。保存后请单独验证登录。',
    'Access preview': '授权预览',
    'Checks the draft against saved roles. No sign-in, account creation or changes. Project and server restrictions still apply.':
      '用已保存的角色检查当前草稿。不会登录、创建账号或保存修改。实际访问仍受项目和服务器限制。',
    'No OIDC settings saved.': '尚未保存 OIDC 配置。',
    'Saved OIDC sign-in is disabled.': '已保存的 OIDC 登录配置处于停用状态。',
    'Sample subject (sub)': '示例主体 (sub)',
    'Groups (one per line)': '群组（每行一个）',
    'Preview access': '预览授权',
    'Checking access…': '正在检查…',
    'Policy allows access': '策略允许访问',
    'Policy denies access': '策略拒绝访问',
    'Local account binding': '已绑定本地账号',
    'No local binding': '未绑定本地账号',
    'No matching rule.': '没有匹配的规则。',
    'This binding requires an active local account.':
      '请绑定有效且已启用的本地账号。',
    'The assignment must match the local account’s built-in role.':
      '匹配的角色必须与本地账号的内置角色一致。',
    'This SSO account is disabled.': '此 SSO 账号已停用。',
    'The role conflicts with existing workspace or project access.':
      '角色与现有工作区或项目权限冲突。',
    'Check the rules and local account mappings for missing or duplicate entries.':
      '请检查授权规则和本地账号映射是否有遗漏或重复。',
    'Could not preview access. Check your session and try again.':
      '无法预览授权，请检查登录状态后重试。',
    'Pin a local repository name to an exact commit.':
      '将指定的本地仓库固定到特定提交。',
    'The local repository name, not a remote URL.':
      '请输入本地仓库名称，不要填写远程 URL。',
    'Commit SHA': '提交 SHA',
    '40 hexadecimal characters': '40 个十六进制字符',
    'Validate local pin': '验证本地提交',
    'A scheduled command publishes the pinned commit. Saving does not publish.':
      '保存后由定时命令发布，不会立即发布。',
    'Store an HTTPS endpoint for operational notifications.':
      '保存接收运维通知的 HTTPS 地址。',
    'Webhook URL': 'Webhook 地址',
    'The notification endpoint must use HTTPS.': '通知地址必须使用 HTTPS。',
    'Send test notification': '发送测试通知',
    'Testing sends a real notification.': '测试将实际发送一条通知。',
    'Feishu approvals': '飞书审批',
    'Handle Dagu approval steps in Feishu or Lark with an enterprise self-built app, its bot, and a long connection. Cards only go to explicitly allowed workflow steps.':
      '通过企业自建应用、机器人和长连接，在飞书或 Lark 中处理 Dagu 审批。仅明确允许的工作流步骤会发送卡片。',
    'The app ID of the enterprise self-built application that sends the cards.':
      '发送卡片的企业自建应用 ID。',
    'The tenant the app belongs to. Every card is bound to this tenant.':
      '应用所属租户。每张卡片均绑定到该租户。',
    'Default approval chat ID (optional)': '默认审批群 ID（可选）',
    'Leave blank for channel routes only. This group receives allowlisted approvals without an explicit route.':
      '仅使用渠道路由时留空。未指定路由的允许项会发送到此群。',
    'App secret': '应用密钥',
    'Write-only; it is never returned. Re-enter it when changing platform, tenant or App ID.':
      '该值只写不回显。更改平台、租户或应用 ID 时请重新输入。',
    'Validate settings': '验证设置',
    'Testing validates this draft on the server. It does not save this form, open the long connection, or send any message.':
      '仅在服务器上验证草稿，不保存表单、不建立长连接，也不发送消息。',
    'Role management': '角色管理',
    'Create named roles for OIDC groups and users. Assign saved roles on the OIDC tab.':
      '为 OIDC 用户组和用户创建具名角色。在 OIDC 选项卡分配已保存的角色。',
    'Validate roles': '验证角色',
    'Changes require SSO users to sign in again. Remove assignments before deleting a role.':
      '更改后，SSO 用户需要重新登录。删除角色前请先取消分配。',
    'Create a role first.': '请先创建角色。',
    'Enter a name and select permissions for each role.':
      '请为每个角色填写名称并选择权限。',
    'Accounts must be a JSON object mapping OIDC subjects to user IDs.':
      '账号必须是将 OIDC 主体映射到用户 ID 的 JSON 对象。',
    'Enter an OIDC subject for every account mapping.':
      '请为每条账号映射填写 OIDC 主体。',
    'Select a Dagu user for every account mapping.':
      '请为每条账号映射选择 Dagu 用户。',
    'Each OIDC subject can appear only once.': 'OIDC 主体不能重复。',
    'OIDC account mappings must reference existing Dagu users.':
      'OIDC 账号只能映射到已有的 Dagu 用户。',
    'Commit SHA must contain exactly 40 hexadecimal characters.':
      '提交 SHA 必须为 40 个十六进制字符。',
    'Webhook URL must use HTTPS.': 'Webhook 地址必须使用 HTTPS。',
    'Webhook URL must be a valid HTTPS URL.':
      '请输入有效的 HTTPS Webhook 地址。',
    'Enter the Feishu app secret.': '请输入飞书应用密钥。',
    'Allowed steps must be a JSON array of workflow and step pairs.':
      '允许的步骤必须是由工作流与步骤组合构成的 JSON 数组。',
    'Enter a workflow and a step for every allowed pair.':
      '请为每个允许项填写工作流和步骤。',
    'Workflow and step names must be 256 characters or fewer.':
      '工作流名称和步骤名称均不能超过 256 个字符。',
    'Each workflow and step pair can appear only once.':
      '工作流与步骤的组合不能重复。',
    'Bindings must be a JSON object mapping Feishu open IDs to Dagu user IDs.':
      '绑定关系必须是将飞书 Open ID 映射到 Dagu 用户 ID 的 JSON 对象。',
    'Bind each Feishu open ID using letters, digits, underscores, and hyphens.':
      '飞书 Open ID 只能包含字母、数字、下划线和连字符。',
    'Select a Dagu user for every Feishu binding.':
      '请为每条飞书绑定选择 Dagu 用户。',
    'Each Feishu open ID can be bound only once.':
      '每个飞书 Open ID 只能绑定一次。',
    'Bind each Dagu user to one Feishu identity only.':
      '每个 Dagu 用户只能绑定一个飞书身份。',
    'Feishu bindings must reference active Dagu users.':
      '飞书只能绑定已启用的 Dagu 用户。',
    'Accounts JSON': '账号 JSON',
    'Accounts must be a JSON object mapping subject strings to user ID strings.':
      '账号必须是将主体字符串映射到用户 ID 字符串的 JSON 对象。',
    'Account mappings (optional)': '账号映射（可选）',
    'Only for linking an existing local account. When RBAC rules are set, the assigned role must match the local role.':
      '仅用于关联已有本地账号。配置 RBAC 规则后，分配的角色必须与本地角色一致。',
    'Select a user': '选择用户',
    'No account mappings.': '暂无账号映射。',
    'Add mapping': '添加映射',
    'Allowed steps JSON': '允许的步骤 JSON',
    'Allowed steps (optional)': '允许的步骤（可选）',
    'Only exact workflow and step pairs may receive a card. An empty list allows nothing.':
      '工作流和步骤均完全匹配时才发送卡片。列表为空时不发送卡片。',
    'No allowed steps.': '暂无允许的步骤。',
    'Add allowed step': '添加允许的步骤',
    'Bindings JSON': '绑定关系 JSON',
    'Approver bindings (optional)': '审批人绑定（可选）',
    'Bind a Feishu open ID to an immutable Dagu user ID. Identity is never inferred from a name, an e-mail address, or chat membership.':
      '将飞书 Open ID 绑定到不可变的 Dagu 用户 ID。系统不会根据姓名、邮箱或群成员身份推断用户。',
    'No approver bindings.': '暂无审批人绑定。',
    'Add binding': '添加绑定',
    'Loading connection status…': '正在加载连接状态…',
    'A Feishu app serves exactly one active long connection. This also applies to Lark. If another Dagu instance or client is already connected with the same App ID, card callbacks conflict: Feishu delivers each event to one connection only, so some approvals may never reach this server. Stop the other connection or use a dedicated app before enabling.':
      '每个飞书或 Lark 应用只能有一个活动长连接。相同应用 ID 若已被其他 Dagu 实例或客户端使用，卡片回调会冲突。每个事件只投递到一个连接，部分审批可能无法送达本服务器。启用前请停止其他连接或使用独立应用。',
    'No audit entries.': '暂无审计记录。',
    Time: '时间',
    'OIDC subject {index}': 'OIDC 主体 {index}',
    'Dagu user {index}': 'Dagu 用户 {index}',
    'Remove mapping {index}': '移除映射 {index}',
    'Allowed workflow {index}': '允许的工作流 {index}',
    'Allowed step {index}': '允许的步骤 {index}',
    'Remove allowed step {index}': '移除允许的步骤 {index}',
    'Feishu open ID {index}': '飞书 Open ID {index}',
    'Bound Dagu user {index}': '绑定的 Dagu 用户 {index}',
    'Remove binding {index}': '移除绑定 {index}',
    'OIDC subject (sub)': 'OIDC 主体 (sub)',
    'Feishu open_id': '飞书 open_id',
    '{bindings} bindings · {routes} allowed steps':
      '{bindings} 条绑定 · {routes} 个允许的步骤',
    'App {id}': '应用 {id}',
    'tenant key': '租户密钥',
    'chat ID': '群聊 ID',
    'Enter the Feishu {label}.': '请输入飞书{label}。',
    'The Feishu {label} may only use letters, digits, underscores, and hyphens.':
      '飞书{label}只能包含字母、数字、下划线和连字符。',
    'Enter an exact group or subject and choose a role for each rule.':
      '请为每条规则填写准确的组名或主体并选择角色。',
    'Use one role per group or user.': '每个组或用户只能分配一个角色。',
    'Recent operations settings changes.': '最近的运维设置变更。',
    'Open OIDC login': '打开 OIDC 登录页',
    'Role definitions valid.': '角色定义有效。',
    'Issuer discovery succeeded. Verify sign-in separately.':
      '成功发现签发者，请另行验证登录。',
    'Test message delivered.': '测试消息已送达。',
    'Local commit and dags directory found.': '已找到本地提交和 dags 目录。',
    'Feishu settings are valid. No message was sent.':
      '飞书设置有效，未发送消息。',
    'Reconnecting…': '正在重新连接…',
    'The Feishu connection is not running on this server':
      '此服务器未运行飞书连接',
    'The Feishu settings do not validate; fix them in Operations settings.':
      '飞书配置验证失败，请在运维设置中修正。',
    'This server records no run events, so it cannot send approval cards.':
      '此服务器未记录运行事件，无法发送审批卡片。',
    'The Feishu connection could not start; check the server log.':
      '无法启动飞书连接，请检查服务器日志。',
    'Connecting to Feishu.': '正在连接飞书。',
    'Long connection to Feishu is running.': '飞书长连接运行正常。',
    'The long connection to Feishu dropped; reconnecting.':
      '飞书长连接中断，正在重连。',
  },
  ja: {
    'Detect automatically': '自動検出',
    'The tenant is detected when you test or save.':
      'テストまたは保存時にテナントを自動検出します。',
    'Use only one active connection per app to avoid missed approvals.':
      '承認の取りこぼしを防ぐため、アプリごとに接続は 1 つにしてください。',
    'Choose a group or recipient': 'グループまたは受信者を選択',
    '{count} linked accounts': '連携済みアカウント {count} 件',
    'Workflow approvals': 'ワークフローの承認',
    '{count} allowed steps': '許可されたステップ {count} 件',
    'Feishu approval permissions': 'Feishu 承認権限',
    'Only linked users with execute permission can approve selected steps.':
      '実行権限がある連携済みユーザーのみ選択したステップを承認できます。',
    'Clear the Open ID to unlink this account.':
      '連携を解除するには Open ID を消去してください。',
    'Could not load approval steps.': '承認ステップを読み込めません。',
    'Configure the Feishu app in Operations first.':
      '先に運用設定で Feishu を設定してください。',
    'Feishu is unavailable. Enter the tenant key in Advanced settings.':
      'Feishu に接続できません。詳細設定にテナントキーを入力してください。',
    'Allow the app to read tenant information or enter the tenant key in Advanced settings.':
      '企業情報の読み取りを許可するか、詳細設定にテナントキーを入力してください。',
    'Could not authenticate with Feishu. Check the platform, credentials and connection.':
      'Feishu の認証に失敗しました。プラットフォーム、認証情報、接続を確認してください。',
    'Configure OpenID Connect sign-in and role assignments.':
      'OpenID Connect のログインとロール割り当てを設定します。',
    'Issuer URL': '発行者 URL',
    'Redirect URI': 'リダイレクト URI',
    'Test discovery': 'サービス検出をテスト',
    'Discovery checks the issuer and HTTPS endpoints. Verify sign-in separately after saving.':
      '発行者と HTTPS エンドポイントのみを確認します。保存後にログインを別途確認してください。',
    'Access preview': '権限のプレビュー',
    'Checks the draft against saved roles. No sign-in, account creation or changes. Project and server restrictions still apply.':
      '保存済みのロールで下書きを確認します。ログインやアカウント作成、変更の保存は行いません。プロジェクトとサーバーの制限も適用されます。',
    'No OIDC settings saved.': 'OIDC 設定は未保存です。',
    'Saved OIDC sign-in is disabled.':
      '保存済みの設定では OIDC ログインは無効です。',
    'Sample subject (sub)': 'サブジェクトの例 (sub)',
    'Groups (one per line)': 'グループ（1 行に 1 件）',
    'Preview access': '権限を確認',
    'Checking access…': '確認中…',
    'Policy allows access': 'ポリシーにより許可',
    'Policy denies access': 'ポリシーにより拒否',
    'Local account binding': 'ローカルアカウントに紐付け済み',
    'No local binding': 'ローカルアカウントの紐付けなし',
    'No matching rule.': '一致するルールがありません。',
    'This binding requires an active local account.':
      '有効なローカルアカウントに紐付けてください。',
    'The assignment must match the local account’s built-in role.':
      'ローカルアカウントの組み込みロールと一致する必要があります。',
    'This SSO account is disabled.': 'この SSO アカウントは無効です。',
    'The role conflicts with existing workspace or project access.':
      '既存のワークスペースまたはプロジェクトの権限とロールが競合します。',
    'Check the rules and local account mappings for missing or duplicate entries.':
      'ルールとローカルアカウントの紐付けに不足や重複がないか確認してください。',
    'Could not preview access. Check your session and try again.':
      'プレビューできません。ログイン状態を確認し、再試行してください。',
    'Pin a local repository name to an exact commit.':
      '指定したローカルリポジトリを特定のコミットに固定します。',
    'The local repository name, not a remote URL.':
      'ローカルリポジトリの名前を入力してください。リモート URL は使えません。',
    'Commit SHA': 'コミット SHA',
    '40 hexadecimal characters': '16 進数 40 桁',
    'Validate local pin': 'ローカルの固定先を検証',
    'A scheduled command publishes the pinned commit. Saving does not publish.':
      '保存後、定期コマンドが指定のコミットを公開します。',
    'Store an HTTPS endpoint for operational notifications.':
      '運用通知用の HTTPS エンドポイントを保存します。',
    'Webhook URL': 'Webhook の URL',
    'The notification endpoint must use HTTPS.':
      '通知先には HTTPS が必要です。',
    'Send test notification': 'テスト通知を送信',
    'Testing sends a real notification.': 'テスト通知が実際に送信されます。',
    'Feishu approvals': 'Feishu 承認',
    'Handle Dagu approval steps in Feishu or Lark with an enterprise self-built app, its bot, and a long connection. Cards only go to explicitly allowed workflow steps.':
      '企業のカスタムアプリとそのボット、常時接続を使い、Feishu または Lark で Dagu の承認を処理します。明示的に許可したワークフローのステップのみがカードを送信します。',
    'The app ID of the enterprise self-built application that sends the cards.':
      'カードを送信する企業のカスタムアプリの ID です。',
    'The tenant the app belongs to. Every card is bound to this tenant.':
      'アプリの所属テナントです。すべてのカードはこのテナントに紐付きます。',
    'Default approval chat ID (optional)': '既定の承認チャット ID（任意）',
    'Leave blank for channel routes only. This group receives allowlisted approvals without an explicit route.':
      'チャネルルートのみを使用する場合は空欄にします。ルート未指定の許可済み承認はこのグループに届きます。',
    'App secret': 'アプリシークレット',
    'Write-only; it is never returned. Re-enter it when changing platform, tenant or App ID.':
      '書き込み専用で、値は返されません。プラットフォーム、テナント、アプリ ID を変更する際は再入力してください。',
    'Validate settings': '設定を検証',
    'Testing validates this draft on the server. It does not save this form, open the long connection, or send any message.':
      'サーバーで下書きを検証します。保存、常時接続の開始、メッセージ送信は行いません。',
    'Role management': 'ロール管理',
    'Create named roles for OIDC groups and users. Assign saved roles on the OIDC tab.':
      'OIDC グループとユーザー用に名前付きロールを作成します。保存済みロールは OIDC タブで割り当てます。',
    'Validate roles': 'ロールを検証',
    'Changes require SSO users to sign in again. Remove assignments before deleting a role.':
      '変更後は SSO ユーザーの再ログインが必要です。ロールを削除する前に割り当てを解除してください。',
    'Create a role first.': '最初にロールを作成してください。',
    'Enter a name and select permissions for each role.':
      '各ロールに名前と権限を設定してください。',
    'Accounts must be a JSON object mapping OIDC subjects to user IDs.':
      'アカウントは OIDC サブジェクトとユーザー ID を対応付ける JSON オブジェクトにしてください。',
    'Enter an OIDC subject for every account mapping.':
      '各アカウントに OIDC サブジェクトを入力してください。',
    'Select a Dagu user for every account mapping.':
      '各アカウントに Dagu ユーザーを選択してください。',
    'Each OIDC subject can appear only once.':
      'OIDC サブジェクトは重複できません。',
    'OIDC account mappings must reference existing Dagu users.':
      'OIDC アカウントには既存の Dagu ユーザーを指定してください。',
    'Commit SHA must contain exactly 40 hexadecimal characters.':
      'コミット SHA は 16 進数 40 桁で入力してください。',
    'Webhook URL must use HTTPS.': 'Webhook URL には HTTPS が必要です。',
    'Webhook URL must be a valid HTTPS URL.':
      '有効な HTTPS の Webhook URL を入力してください。',
    'Enter the Feishu app secret.':
      'Feishu アプリのシークレットを入力してください。',
    'Allowed steps must be a JSON array of workflow and step pairs.':
      '許可するステップはワークフローとステップのペアを含む JSON 配列にしてください。',
    'Enter a workflow and a step for every allowed pair.':
      '許可する各ペアにワークフローとステップを入力してください。',
    'Workflow and step names must be 256 characters or fewer.':
      'ワークフロー名とステップ名は各 256 文字以内にしてください。',
    'Each workflow and step pair can appear only once.':
      'ワークフローとステップの組み合わせは重複できません。',
    'Bindings must be a JSON object mapping Feishu open IDs to Dagu user IDs.':
      '紐付けは Feishu の Open ID と Dagu ユーザー ID を対応付ける JSON オブジェクトにしてください。',
    'Bind each Feishu open ID using letters, digits, underscores, and hyphens.':
      'Feishu の Open ID には英数字、アンダースコア、ハイフンのみを使用できます。',
    'Select a Dagu user for every Feishu binding.':
      '各 Feishu の紐付けに Dagu ユーザーを選択してください。',
    'Each Feishu open ID can be bound only once.':
      '各 Feishu Open ID は 1 回のみ紐付けできます。',
    'Bind each Dagu user to one Feishu identity only.':
      '各 Dagu ユーザーに紐付けられる Feishu ID は 1 つだけです。',
    'Feishu bindings must reference active Dagu users.':
      'Feishu には有効な Dagu ユーザーを指定してください。',
    'Accounts JSON': 'アカウント JSON',
    'Accounts must be a JSON object mapping subject strings to user ID strings.':
      'アカウントはサブジェクト文字列をユーザー ID 文字列に対応付ける JSON オブジェクトにしてください。',
    'Account mappings (optional)': 'アカウントの対応付け（任意）',
    'Only for linking an existing local account. When RBAC rules are set, the assigned role must match the local role.':
      '既存のローカルアカウントを連携する場合のみ使用します。RBAC ルールがある場合はローカルと同じロールを割り当ててください。',
    'Select a user': 'ユーザーを選択',
    'No account mappings.': 'アカウントの対応付けはありません。',
    'Add mapping': '対応付けを追加',
    'Allowed steps JSON': '許可するステップの JSON',
    'Allowed steps (optional)': '許可するステップ（任意）',
    'Only exact workflow and step pairs may receive a card. An empty list allows nothing.':
      'ワークフローとステップが完全一致する場合のみカードを送信します。リストが空の場合は送信しません。',
    'No allowed steps.': '許可されたステップはありません。',
    'Add allowed step': '許可するステップを追加',
    'Bindings JSON': '紐付け JSON',
    'Approver bindings (optional)': '承認者の紐付け（任意）',
    'Bind a Feishu open ID to an immutable Dagu user ID. Identity is never inferred from a name, an e-mail address, or chat membership.':
      'Feishu の Open ID を変更できない Dagu ユーザー ID に紐付けます。名前、メールアドレス、チャットへの参加状況でユーザーを推測することはありません。',
    'No approver bindings.': '承認者の紐付けはありません。',
    'Add binding': '紐付けを追加',
    'Loading connection status…': '接続状態を読み込み中…',
    'A Feishu app serves exactly one active long connection. This also applies to Lark. If another Dagu instance or client is already connected with the same App ID, card callbacks conflict: Feishu delivers each event to one connection only, so some approvals may never reach this server. Stop the other connection or use a dedicated app before enabling.':
      'Feishu と Lark の各アプリで有効にできる常時接続は 1 つです。同じアプリ ID で別の Dagu インスタンスやクライアントが接続すると、カードのコールバックが競合します。各イベントの送信先は 1 つの接続だけなので、一部の承認がこのサーバーに届かないことがあります。有効にする前に他の接続を停止するか、専用アプリを使用してください。',
    'No audit entries.': '監査記録はありません。',
    Time: '時刻',
    'OIDC subject {index}': 'OIDC サブジェクト {index}',
    'Dagu user {index}': 'Dagu ユーザー {index}',
    'Remove mapping {index}': '対応付け {index} を削除',
    'Allowed workflow {index}': '許可するワークフロー {index}',
    'Allowed step {index}': '許可するステップ {index}',
    'Remove allowed step {index}': '許可するステップ {index} を削除',
    'Feishu open ID {index}': 'Feishu Open ID {index}',
    'Bound Dagu user {index}': '紐付けた Dagu ユーザー {index}',
    'Remove binding {index}': '紐付け {index} を削除',
    'OIDC subject (sub)': 'OIDC サブジェクト (sub)',
    'Feishu open_id': 'Feishu の open_id',
    '{bindings} bindings · {routes} allowed steps':
      '紐付け {bindings} 件 · 許可するステップ {routes} 件',
    'App {id}': 'アプリ {id}',
    'tenant key': 'テナントキー',
    'chat ID': 'チャット ID',
    'Enter the Feishu {label}.': 'Feishu の{label}を入力してください。',
    'The Feishu {label} may only use letters, digits, underscores, and hyphens.':
      'Feishu の{label}には英数字、アンダースコア、ハイフンのみを使用できます。',
    'Enter an exact group or subject and choose a role for each rule.':
      '各ルールに正確なグループ名またはサブジェクトを入力し、ロールを選択してください。',
    'Use one role per group or user.':
      'グループまたはユーザーごとに 1 つのロールを指定してください。',
    'Recent operations settings changes.': '運用設定の最近の変更です。',
    'Open OIDC login': 'OIDC ログインを開く',
    'Role definitions valid.': 'ロール定義は有効です。',
    'Issuer discovery succeeded. Verify sign-in separately.':
      '発行者を検出しました。ログインは別途確認してください。',
    'Test message delivered.': 'テストメッセージを配信しました。',
    'Local commit and dags directory found.':
      'ローカルコミットと dags ディレクトリが見つかりました。',
    'Feishu settings are valid. No message was sent.':
      'Feishu の設定は有効です。メッセージは送信していません。',
    'Reconnecting…': '再接続中…',
    'The Feishu connection is not running on this server':
      'このサーバーでは Feishu 接続が動作していません',
    'The Feishu settings do not validate; fix them in Operations settings.':
      'Feishu の設定が無効です。運用設定で修正してください。',
    'This server records no run events, so it cannot send approval cards.':
      'このサーバーは実行イベントを記録しないため、承認カードを送信できません。',
    'The Feishu connection could not start; check the server log.':
      'Feishu に接続できませんでした。サーバーログを確認してください。',
    'Connecting to Feishu.': 'Feishu に接続中です。',
    'Long connection to Feishu is running.':
      'Feishu への常時接続は稼働中です。',
    'The long connection to Feishu dropped; reconnecting.':
      'Feishu への常時接続が切れました。再接続中です。',
  },
  de: {
    'Detect automatically': 'Automatisch erkennen',
    'The tenant is detected when you test or save.':
      'Der Mandant wird beim Testen oder Speichern erkannt.',
    'Use only one active connection per app to avoid missed approvals.':
      'Pro App nur eine Verbindung verwenden, damit keine Genehmigung verloren geht.',
    'Choose a group or recipient': 'Gruppe oder Empfänger wählen',
    '{count} linked accounts': '{count} verknüpfte Konten',
    'Workflow approvals': 'Workflow-Genehmigungen',
    '{count} allowed steps': '{count} erlaubte Schritte',
    'Feishu approval permissions': 'Feishu-Genehmigungsrechte',
    'Only linked users with execute permission can approve selected steps.':
      'Nur verknüpfte Benutzer mit Ausführungsrecht können die ausgewählten Schritte genehmigen.',
    'Clear the Open ID to unlink this account.':
      'Zum Trennen die Open ID löschen.',
    'Could not load approval steps.':
      'Genehmigungsschritte konnten nicht geladen werden.',
    'Configure the Feishu app in Operations first.':
      'Zuerst die Feishu-App im Betrieb einrichten.',
    'Feishu is unavailable. Enter the tenant key in Advanced settings.':
      'Feishu ist nicht verfügbar. Mandantenschlüssel in den erweiterten Einstellungen eingeben.',
    'Allow the app to read tenant information or enter the tenant key in Advanced settings.':
      'Zugriff auf Unternehmensinformationen erlauben oder den Mandantenschlüssel in den erweiterten Einstellungen eingeben.',
    'Could not authenticate with Feishu. Check the platform, credentials and connection.':
      'Feishu-Anmeldung fehlgeschlagen. Plattform, Zugangsdaten und Verbindung prüfen.',
    'Configure OpenID Connect sign-in and role assignments.':
      'Anmeldung und Rollenzuweisungen für OpenID Connect konfigurieren.',
    'Issuer URL': 'Aussteller-URL',
    'Redirect URI': 'Weiterleitungs-URI',
    'Test discovery': 'Diensterkennung testen',
    'Discovery checks the issuer and HTTPS endpoints. Verify sign-in separately after saving.':
      'Die Diensterkennung prüft den Aussteller und die HTTPS-Endpunkte. Prüfen Sie die Anmeldung nach dem Speichern separat.',
    'Access preview': 'Zugriffsvorschau',
    'Checks the draft against saved roles. No sign-in, account creation or changes. Project and server restrictions still apply.':
      'Prüft den Entwurf anhand gespeicherter Rollen, ohne Anmeldung, Kontoerstellung oder Speicherung. Projekt- und Serverbeschränkungen gelten weiterhin.',
    'No OIDC settings saved.': 'Keine OIDC-Einstellungen gespeichert.',
    'Saved OIDC sign-in is disabled.':
      'Die OIDC-Anmeldung ist in den gespeicherten Einstellungen deaktiviert.',
    'Sample subject (sub)': 'Beispielkennung (sub)',
    'Groups (one per line)': 'Gruppen (eine pro Zeile)',
    'Preview access': 'Zugriff prüfen',
    'Checking access…': 'Prüfung läuft…',
    'Policy allows access': 'Richtlinie erlaubt Zugriff',
    'Policy denies access': 'Richtlinie verweigert Zugriff',
    'Local account binding': 'Lokales Konto verknüpft',
    'No local binding': 'Kein lokales Konto verknüpft',
    'No matching rule.': 'Keine passende Regel.',
    'This binding requires an active local account.':
      'Die Verknüpfung erfordert ein aktives lokales Konto.',
    'The assignment must match the local account’s built-in role.':
      'Die zugewiesene Rolle muss der integrierten Rolle des lokalen Kontos entsprechen.',
    'This SSO account is disabled.': 'Dieses SSO-Konto ist deaktiviert.',
    'The role conflicts with existing workspace or project access.':
      'Die Rolle steht im Konflikt mit bestehenden Arbeitsbereichs- oder Projektberechtigungen.',
    'Check the rules and local account mappings for missing or duplicate entries.':
      'Prüfen Sie Regeln und Kontozuordnungen auf fehlende oder doppelte Einträge.',
    'Could not preview access. Check your session and try again.':
      'Vorschau fehlgeschlagen. Prüfen Sie Ihre Sitzung und versuchen Sie es erneut.',
    'Pin a local repository name to an exact commit.':
      'Ein lokales Repository auf einen bestimmten Commit festlegen.',
    'The local repository name, not a remote URL.':
      'Name des lokalen Repositorys, keine Remote-URL.',
    'Commit SHA': 'Commit-SHA',
    '40 hexadecimal characters': '40 Hexadezimalzeichen',
    'Validate local pin': 'Lokalen Commit prüfen',
    'A scheduled command publishes the pinned commit. Saving does not publish.':
      'Der geplante Befehl veröffentlicht den Commit erst nach dem Speichern.',
    'Store an HTTPS endpoint for operational notifications.':
      'HTTPS-Endpunkt für Betriebsbenachrichtigungen speichern.',
    'Webhook URL': 'Webhook-URL',
    'The notification endpoint must use HTTPS.':
      'Der Benachrichtigungsendpunkt muss HTTPS verwenden.',
    'Send test notification': 'Testbenachrichtigung senden',
    'Testing sends a real notification.':
      'Der Test sendet eine echte Benachrichtigung.',
    'Feishu approvals': 'Feishu-Freigaben',
    'Handle Dagu approval steps in Feishu or Lark with an enterprise self-built app, its bot, and a long connection. Cards only go to explicitly allowed workflow steps.':
      'Dagu-Freigaben in Feishu oder Lark über eine eigene Unternehmens-App, ihren Bot und eine dauerhafte Verbindung bearbeiten. Nur ausdrücklich zugelassene Workflow-Schritte lösen Karten aus.',
    'The app ID of the enterprise self-built application that sends the cards.':
      'ID der unternehmenseigenen App, die die Karten sendet.',
    'The tenant the app belongs to. Every card is bound to this tenant.':
      'Mandant der App. Jede Karte ist an diesen Mandanten gebunden.',
    'Default approval chat ID (optional)':
      'Standard-Chat-ID für Freigaben (optional)',
    'Leave blank for channel routes only. This group receives allowlisted approvals without an explicit route.':
      'Für reine Kanalrouten leer lassen. Diese Gruppe erhält zugelassene Freigaben ohne eigene Route.',
    'App secret': 'App-Geheimnis',
    'Write-only; it is never returned. Re-enter it when changing platform, tenant or App ID.':
      'Der Wert kann nur geschrieben werden. Bei Änderungen an Plattform, Mandant oder App-ID erneut eingeben.',
    'Validate settings': 'Einstellungen prüfen',
    'Testing validates this draft on the server. It does not save this form, open the long connection, or send any message.':
      'Prüft den Entwurf auf dem Server. Das Formular wird weder gespeichert noch wird eine dauerhafte Verbindung geöffnet oder eine Nachricht gesendet.',
    'Role management': 'Rollenverwaltung',
    'Create named roles for OIDC groups and users. Assign saved roles on the OIDC tab.':
      'Benannte Rollen für OIDC-Gruppen und Benutzer erstellen. Gespeicherte Rollen im Tab OIDC zuweisen.',
    'Validate roles': 'Rollen prüfen',
    'Changes require SSO users to sign in again. Remove assignments before deleting a role.':
      'Nach Änderungen müssen sich SSO-Benutzer erneut anmelden. Vor dem Löschen einer Rolle die Zuweisungen entfernen.',
    'Create a role first.': 'Zuerst eine Rolle erstellen.',
    'Enter a name and select permissions for each role.':
      'Für jede Rolle einen Namen und Berechtigungen angeben.',
    'Accounts must be a JSON object mapping OIDC subjects to user IDs.':
      'Konten müssen als JSON-Objekt OIDC-Subjekte auf Benutzer-IDs abbilden.',
    'Enter an OIDC subject for every account mapping.':
      'Für jede Kontozuordnung ein OIDC-Subjekt angeben.',
    'Select a Dagu user for every account mapping.':
      'Für jede Kontozuordnung einen Dagu-Benutzer wählen.',
    'Each OIDC subject can appear only once.':
      'Jedes OIDC-Subjekt darf nur einmal vorkommen.',
    'OIDC account mappings must reference existing Dagu users.':
      'OIDC-Konten nur vorhandenen Dagu-Benutzern zuordnen.',
    'Commit SHA must contain exactly 40 hexadecimal characters.':
      'Die Commit-SHA muss genau 40 Hexadezimalzeichen enthalten.',
    'Webhook URL must use HTTPS.': 'Die Webhook-URL muss HTTPS verwenden.',
    'Webhook URL must be a valid HTTPS URL.':
      'Eine gültige HTTPS-URL für den Webhook eingeben.',
    'Enter the Feishu app secret.': 'Feishu-App-Geheimnis eingeben.',
    'Allowed steps must be a JSON array of workflow and step pairs.':
      'Zugelassene Schritte als JSON-Array aus Workflow-Schritt-Paaren angeben.',
    'Enter a workflow and a step for every allowed pair.':
      'Für jedes erlaubte Paar Workflow und Schritt eingeben.',
    'Workflow and step names must be 256 characters or fewer.':
      'Workflow- und Schrittnamen dürfen jeweils höchstens 256 Zeichen enthalten.',
    'Each workflow and step pair can appear only once.':
      'Jedes Paar aus Workflow und Schritt darf nur einmal vorkommen.',
    'Bindings must be a JSON object mapping Feishu open IDs to Dagu user IDs.':
      'Bindungen müssen als JSON-Objekt Feishu-Open-IDs auf Dagu-Benutzer-IDs abbilden.',
    'Bind each Feishu open ID using letters, digits, underscores, and hyphens.':
      'Feishu-Open-IDs dürfen nur Buchstaben, Ziffern, Unterstriche und Bindestriche enthalten.',
    'Select a Dagu user for every Feishu binding.':
      'Für jede Feishu-Bindung einen Dagu-Benutzer auswählen.',
    'Each Feishu open ID can be bound only once.':
      'Jede Feishu-Open-ID kann nur einmal gebunden werden.',
    'Bind each Dagu user to one Feishu identity only.':
      'Jedem Dagu-Benutzer nur eine Feishu-Identität zuordnen.',
    'Feishu bindings must reference active Dagu users.':
      'Feishu-Bindungen erfordern aktive Dagu-Benutzer.',
    'Accounts JSON': 'Konten-JSON',
    'Accounts must be a JSON object mapping subject strings to user ID strings.':
      'Konten als JSON-Objekt angeben, das Subjekte auf Benutzer-IDs abbildet. Beide müssen Zeichenketten sein.',
    'Account mappings (optional)': 'Kontozuordnungen (optional)',
    'Only for linking an existing local account. When RBAC rules are set, the assigned role must match the local role.':
      'Nur für vorhandene lokale Konten. Bei RBAC-Regeln muss die zugewiesene Rolle mit der lokalen Rolle übereinstimmen.',
    'Select a user': 'Benutzer wählen',
    'No account mappings.': 'Keine Kontozuordnungen.',
    'Add mapping': 'Zuordnung hinzufügen',
    'Allowed steps JSON': 'Zugelassene Schritte (JSON)',
    'Allowed steps (optional)': 'Zugelassene Schritte (optional)',
    'Only exact workflow and step pairs may receive a card. An empty list allows nothing.':
      'Karten werden nur bei genau übereinstimmendem Workflow und Schritt versendet. Bei leerer Liste wird nichts gesendet.',
    'No allowed steps.': 'Keine zugelassenen Schritte.',
    'Add allowed step': 'Schritt zulassen',
    'Bindings JSON': 'Bindungen (JSON)',
    'Approver bindings (optional)': 'Genehmigerbindungen (optional)',
    'Bind a Feishu open ID to an immutable Dagu user ID. Identity is never inferred from a name, an e-mail address, or chat membership.':
      'Feishu-Open-ID an eine unveränderliche Dagu-Benutzer-ID binden. Namen, E-Mail-Adressen und Chat-Mitgliedschaften dienen nie zur Identifizierung.',
    'No approver bindings.': 'Keine Genehmigerbindungen.',
    'Add binding': 'Bindung hinzufügen',
    'Loading connection status…': 'Verbindungsstatus wird geladen …',
    'A Feishu app serves exactly one active long connection. This also applies to Lark. If another Dagu instance or client is already connected with the same App ID, card callbacks conflict: Feishu delivers each event to one connection only, so some approvals may never reach this server. Stop the other connection or use a dedicated app before enabling.':
      'Jede Feishu- oder Lark-App unterstützt nur eine aktive Dauerverbindung. Verwendet eine andere Dagu-Instanz oder ein anderer Client dieselbe App-ID, können Kartenrückmeldungen verloren gehen. Pro Ereignis wird nur eine Verbindung bedient. Vor dem Aktivieren die andere Verbindung beenden oder eine eigene App verwenden.',
    'No audit entries.': 'Keine Audit-Einträge.',
    Time: 'Zeit',
    'OIDC subject {index}': 'OIDC-Subjekt {index}',
    'Dagu user {index}': 'Dagu-Benutzer {index}',
    'Remove mapping {index}': 'Zuordnung {index} entfernen',
    'Allowed workflow {index}': 'Zugelassener Workflow {index}',
    'Allowed step {index}': 'Zugelassener Schritt {index}',
    'Remove allowed step {index}': 'Zugelassenen Schritt {index} entfernen',
    'Feishu open ID {index}': 'Feishu-Open-ID {index}',
    'Bound Dagu user {index}': 'Gebundener Dagu-Benutzer {index}',
    'Remove binding {index}': 'Bindung {index} entfernen',
    'OIDC subject (sub)': 'OIDC-Subjekt (sub)',
    'Feishu open_id': 'open_id bei Feishu',
    '{bindings} bindings · {routes} allowed steps':
      'Bindungen {bindings} · Zugelassene Schritte {routes}',
    'App {id}': 'Anwendung {id}',
    'tenant key': 'Mandantenschlüssel',
    'chat ID': 'Chat-ID',
    'Enter the Feishu {label}.': 'Feishu-Feld „{label}“ ausfüllen.',
    'The Feishu {label} may only use letters, digits, underscores, and hyphens.':
      'Das Feishu-Feld „{label}“ darf nur Buchstaben, Ziffern, Unterstriche und Bindestriche enthalten.',
    'Enter an exact group or subject and choose a role for each rule.':
      'Je Regel die genaue Gruppe oder das Subjekt angeben und eine Rolle wählen.',
    'Use one role per group or user.':
      'Pro Gruppe oder Benutzer nur eine Rolle verwenden.',
    'Recent operations settings changes.':
      'Letzte Änderungen an den Betriebseinstellungen.',
    'Open OIDC login': 'OIDC-Anmeldung öffnen',
    'Role definitions valid.': 'Rollendefinitionen gültig.',
    'Issuer discovery succeeded. Verify sign-in separately.':
      'Aussteller gefunden. Anmeldung separat prüfen.',
    'Test message delivered.': 'Testnachricht zugestellt.',
    'Local commit and dags directory found.':
      'Lokalen Commit und Verzeichnis dags gefunden.',
    'Feishu settings are valid. No message was sent.':
      'Feishu-Einstellungen gültig. Keine Nachricht gesendet.',
    'Reconnecting…': 'Verbindung wird wiederhergestellt …',
    'The Feishu connection is not running on this server':
      'Auf diesem Server läuft keine Feishu-Verbindung',
    'The Feishu settings do not validate; fix them in Operations settings.':
      'Feishu-Einstellungen ungültig. In den Betriebseinstellungen korrigieren.',
    'This server records no run events, so it cannot send approval cards.':
      'Dieser Server zeichnet keine Ausführungsereignisse auf und kann daher keine Freigabekarten senden.',
    'The Feishu connection could not start; check the server log.':
      'Feishu-Verbindung konnte nicht gestartet werden. Serverprotokoll prüfen.',
    'Connecting to Feishu.': 'Verbindung zu Feishu wird hergestellt.',
    'Long connection to Feishu is running.':
      'Die dauerhafte Verbindung zu Feishu ist aktiv.',
    'The long connection to Feishu dropped; reconnecting.':
      'Die dauerhafte Verbindung zu Feishu wurde getrennt. Verbindung wird wiederhergestellt.',
  },
  fr: {
    'Detect automatically': 'Détecter automatiquement',
    'The tenant is detected when you test or save.':
      'Le locataire est détecté lors du test ou de l’enregistrement.',
    'Use only one active connection per app to avoid missed approvals.':
      'Gardez une seule connexion par application pour recevoir toutes les approbations.',
    'Choose a group or recipient': 'Choisir un groupe ou un destinataire',
    '{count} linked accounts': '{count} comptes liés',
    'Workflow approvals': 'Approbations des workflows',
    '{count} allowed steps': '{count} étapes autorisées',
    'Feishu approval permissions': 'Droits d’approbation Feishu',
    'Only linked users with execute permission can approve selected steps.':
      'Seuls les utilisateurs liés ayant le droit d’exécution peuvent approuver les étapes sélectionnées.',
    'Clear the Open ID to unlink this account.':
      'Effacez l’Open ID pour dissocier ce compte.',
    'Could not load approval steps.':
      'Impossible de charger les étapes d’approbation.',
    'Configure the Feishu app in Operations first.':
      'Configurez d’abord Feishu dans les opérations.',
    'Feishu is unavailable. Enter the tenant key in Advanced settings.':
      'Feishu est indisponible. Saisissez la clé du locataire dans les paramètres avancés.',
    'Allow the app to read tenant information or enter the tenant key in Advanced settings.':
      'Autorisez la lecture des informations de l’entreprise ou saisissez la clé du locataire dans les paramètres avancés.',
    'Could not authenticate with Feishu. Check the platform, credentials and connection.':
      'Échec de l’authentification Feishu. Vérifiez la plateforme, les identifiants et la connexion.',
    'Configure OpenID Connect sign-in and role assignments.':
      'Configurer la connexion OpenID Connect et l’attribution des rôles.',
    'Issuer URL': 'URL de l’émetteur',
    'Redirect URI': 'URI de redirection',
    'Test discovery': 'Tester la découverte',
    'Discovery checks the issuer and HTTPS endpoints. Verify sign-in separately after saving.':
      'La découverte vérifie l’émetteur et les points de terminaison HTTPS. Vérifiez la connexion séparément après enregistrement.',
    'Access preview': 'Aperçu des accès',
    'Checks the draft against saved roles. No sign-in, account creation or changes. Project and server restrictions still apply.':
      'Vérifie le brouillon avec les rôles enregistrés, sans connexion, création de compte ni enregistrement. Les restrictions du projet et du serveur restent applicables.',
    'No OIDC settings saved.': 'Aucun paramètre OIDC enregistré.',
    'Saved OIDC sign-in is disabled.':
      'La connexion OIDC est désactivée dans les paramètres enregistrés.',
    'Sample subject (sub)': 'Exemple de sujet (sub)',
    'Groups (one per line)': 'Groupes (un par ligne)',
    'Preview access': 'Vérifier les accès',
    'Checking access…': 'Vérification…',
    'Policy allows access': 'Accès autorisé par la politique',
    'Policy denies access': 'Accès refusé par la politique',
    'Local account binding': 'Compte local lié',
    'No local binding': 'Aucun compte local lié',
    'No matching rule.': 'Aucune règle correspondante.',
    'This binding requires an active local account.':
      'La liaison requiert un compte local actif.',
    'The assignment must match the local account’s built-in role.':
      'Le rôle attribué doit correspondre au rôle intégré du compte local.',
    'This SSO account is disabled.': 'Ce compte SSO est désactivé.',
    'The role conflicts with existing workspace or project access.':
      'Le rôle est incompatible avec les accès actuels à l’espace de travail ou au projet.',
    'Check the rules and local account mappings for missing or duplicate entries.':
      'Vérifiez que les règles et les liaisons de comptes sont complètes et sans doublons.',
    'Could not preview access. Check your session and try again.':
      'Aperçu indisponible. Vérifiez votre session et réessayez.',
    'Pin a local repository name to an exact commit.':
      'Associer un dépôt local à un commit précis.',
    'The local repository name, not a remote URL.':
      'Nom du dépôt local, sans URL distante.',
    'Commit SHA': 'SHA du commit',
    '40 hexadecimal characters': '40 caractères hexadécimaux',
    'Validate local pin': 'Vérifier le commit local',
    'A scheduled command publishes the pinned commit. Saving does not publish.':
      'La publication est effectuée par une commande planifiée après l’enregistrement.',
    'Store an HTTPS endpoint for operational notifications.':
      'Enregistrer un point de terminaison HTTPS pour les notifications d’exploitation.',
    'Webhook URL': 'URL du webhook',
    'The notification endpoint must use HTTPS.':
      'Le point de terminaison de notification doit utiliser HTTPS.',
    'Send test notification': 'Envoyer une notification de test',
    'Testing sends a real notification.':
      'Le test envoie une notification réelle.',
    'Feishu approvals': 'Approbations Feishu',
    'Handle Dagu approval steps in Feishu or Lark with an enterprise self-built app, its bot, and a long connection. Cards only go to explicitly allowed workflow steps.':
      'Gérer les approbations Dagu dans Feishu ou Lark à l’aide d’une application interne, de son bot et d’une connexion persistante. Seules les étapes de workflow explicitement autorisées déclenchent l’envoi de cartes.',
    'The app ID of the enterprise self-built application that sends the cards.':
      'Identifiant de l’application interne qui envoie les cartes.',
    'The tenant the app belongs to. Every card is bound to this tenant.':
      'Locataire de l’application. Chaque carte est liée à ce locataire.',
    'Default approval chat ID (optional)':
      'ID du groupe d’approbation par défaut (facultatif)',
    'Leave blank for channel routes only. This group receives allowlisted approvals without an explicit route.':
      'Laisser vide pour utiliser uniquement les routes de canal. Ce groupe reçoit les approbations autorisées sans route explicite.',
    'App secret': 'Secret de l’application',
    'Write-only; it is never returned. Re-enter it when changing platform, tenant or App ID.':
      'Cette valeur est accessible en écriture seule. La saisir à nouveau après tout changement de plateforme, de locataire ou d’ID d’application.',
    'Validate settings': 'Vérifier les paramètres',
    'Testing validates this draft on the server. It does not save this form, open the long connection, or send any message.':
      'Le serveur valide le brouillon sans enregistrer le formulaire, ouvrir de connexion persistante ni envoyer de message.',
    'Role management': 'Gestion des rôles',
    'Create named roles for OIDC groups and users. Assign saved roles on the OIDC tab.':
      'Créer des rôles nommés pour les groupes et utilisateurs OIDC. Attribuer les rôles enregistrés dans l’onglet OIDC.',
    'Validate roles': 'Vérifier les rôles',
    'Changes require SSO users to sign in again. Remove assignments before deleting a role.':
      'Après modification, les utilisateurs SSO doivent se reconnecter. Retirer les attributions avant de supprimer un rôle.',
    'Create a role first.': 'Créer d’abord un rôle.',
    'Enter a name and select permissions for each role.':
      'Nommer chaque rôle et choisir ses autorisations.',
    'Accounts must be a JSON object mapping OIDC subjects to user IDs.':
      'Les comptes doivent former un objet JSON associant les sujets OIDC aux ID utilisateur.',
    'Enter an OIDC subject for every account mapping.':
      'Indiquer un sujet OIDC pour chaque association de compte.',
    'Select a Dagu user for every account mapping.':
      'Choisir un utilisateur Dagu pour chaque association de compte.',
    'Each OIDC subject can appear only once.':
      'Chaque sujet OIDC doit être unique.',
    'OIDC account mappings must reference existing Dagu users.':
      'Associer les comptes OIDC à des utilisateurs Dagu existants.',
    'Commit SHA must contain exactly 40 hexadecimal characters.':
      'Le SHA du commit doit contenir exactement 40 caractères hexadécimaux.',
    'Webhook URL must use HTTPS.': 'L’URL du webhook doit utiliser HTTPS.',
    'Webhook URL must be a valid HTTPS URL.':
      'Saisir une URL HTTPS valide pour le webhook.',
    'Enter the Feishu app secret.': 'Saisir le secret de l’application Feishu.',
    'Allowed steps must be a JSON array of workflow and step pairs.':
      'Les étapes autorisées doivent former un tableau JSON de paires workflow et étape.',
    'Enter a workflow and a step for every allowed pair.':
      'Indiquer un workflow et une étape pour chaque paire autorisée.',
    'Workflow and step names must be 256 characters or fewer.':
      'Les noms de workflow et d’étape sont limités à 256 caractères chacun.',
    'Each workflow and step pair can appear only once.':
      'Chaque paire de workflow et d’étape doit être unique.',
    'Bindings must be a JSON object mapping Feishu open IDs to Dagu user IDs.':
      'Les associations doivent former un objet JSON reliant les Open ID Feishu aux ID utilisateur Dagu.',
    'Bind each Feishu open ID using letters, digits, underscores, and hyphens.':
      'Chaque Open ID Feishu ne peut contenir que des lettres, des chiffres, des tirets bas et des traits d’union.',
    'Select a Dagu user for every Feishu binding.':
      'Choisir un utilisateur Dagu pour chaque association Feishu.',
    'Each Feishu open ID can be bound only once.':
      'Chaque Open ID Feishu ne peut être associé qu’une fois.',
    'Bind each Dagu user to one Feishu identity only.':
      'Associer chaque utilisateur Dagu à une seule identité Feishu.',
    'Feishu bindings must reference active Dagu users.':
      'Les associations Feishu nécessitent des utilisateurs Dagu actifs.',
    'Accounts JSON': 'Comptes JSON',
    'Accounts must be a JSON object mapping subject strings to user ID strings.':
      'Utiliser un objet JSON associant chaque sujet à un ID utilisateur, tous deux sous forme de chaînes.',
    'Account mappings (optional)': 'Associations de comptes (facultatif)',
    'Only for linking an existing local account. When RBAC rules are set, the assigned role must match the local role.':
      'Uniquement pour lier un compte local existant. Avec des règles RBAC, le rôle attribué doit correspondre au rôle local.',
    'Select a user': 'Choisir un utilisateur',
    'No account mappings.': 'Aucun compte associé.',
    'Add mapping': 'Ajouter une association',
    'Allowed steps JSON': 'Étapes autorisées (JSON)',
    'Allowed steps (optional)': 'Étapes autorisées (facultatif)',
    'Only exact workflow and step pairs may receive a card. An empty list allows nothing.':
      'Les cartes sont envoyées uniquement si le workflow et l’étape correspondent exactement. Une liste vide bloque tout envoi.',
    'No allowed steps.': 'Aucune étape autorisée.',
    'Add allowed step': 'Autoriser une étape',
    'Bindings JSON': 'Liaisons (JSON)',
    'Approver bindings (optional)': 'Liaisons des approbateurs (facultatif)',
    'Bind a Feishu open ID to an immutable Dagu user ID. Identity is never inferred from a name, an e-mail address, or chat membership.':
      'Lier un Open ID Feishu à un ID utilisateur Dagu immuable. L’identité n’est jamais déduite du nom, de l’adresse e-mail ou de l’appartenance à un groupe.',
    'No approver bindings.': 'Aucun approbateur lié.',
    'Add binding': 'Ajouter une liaison',
    'Loading connection status…': 'Chargement de l’état de la connexion…',
    'A Feishu app serves exactly one active long connection. This also applies to Lark. If another Dagu instance or client is already connected with the same App ID, card callbacks conflict: Feishu delivers each event to one connection only, so some approvals may never reach this server. Stop the other connection or use a dedicated app before enabling.':
      'Chaque application Feishu ou Lark accepte une seule connexion persistante active. Si une autre instance Dagu ou un autre client utilise le même ID d’application, les rappels des cartes entrent en conflit. Chaque événement ne passe que par une connexion et certaines approbations peuvent ne jamais arriver ici. Fermer l’autre connexion ou utiliser une application dédiée avant l’activation.',
    'No audit entries.': 'Aucune entrée d’audit.',
    Time: 'Heure',
    'OIDC subject {index}': 'Sujet OIDC {index}',
    'Dagu user {index}': 'Utilisateur Dagu {index}',
    'Remove mapping {index}': 'Retirer l’association {index}',
    'Allowed workflow {index}': 'Workflow autorisé {index}',
    'Allowed step {index}': 'Étape autorisée {index}',
    'Remove allowed step {index}': 'Retirer l’étape autorisée {index}',
    'Feishu open ID {index}': 'Open ID Feishu {index}',
    'Bound Dagu user {index}': 'Utilisateur Dagu lié {index}',
    'Remove binding {index}': 'Retirer la liaison {index}',
    'OIDC subject (sub)': 'Sujet OIDC (sub)',
    'Feishu open_id': 'open_id Feishu',
    '{bindings} bindings · {routes} allowed steps':
      'Liaisons {bindings} · Étapes autorisées {routes}',
    'App {id}': 'Application {id}',
    'tenant key': 'clé de locataire',
    'chat ID': 'ID de groupe',
    'Enter the Feishu {label}.': 'Renseigner le champ Feishu « {label} ».',
    'The Feishu {label} may only use letters, digits, underscores, and hyphens.':
      'Le champ Feishu « {label} » accepte uniquement les lettres, les chiffres, les tirets bas et les traits d’union.',
    'Enter an exact group or subject and choose a role for each rule.':
      'Pour chaque règle, indiquer le groupe ou le sujet exact et choisir un rôle.',
    'Use one role per group or user.':
      'Utiliser un seul rôle par groupe ou utilisateur.',
    'Recent operations settings changes.':
      'Modifications récentes des paramètres d’exploitation.',
    'Open OIDC login': 'Ouvrir la connexion OIDC',
    'Role definitions valid.': 'Définitions des rôles valides.',
    'Issuer discovery succeeded. Verify sign-in separately.':
      'Émetteur détecté. Vérifier séparément la connexion.',
    'Test message delivered.': 'Message de test remis.',
    'Local commit and dags directory found.':
      'Commit local et répertoire dags trouvés.',
    'Feishu settings are valid. No message was sent.':
      'Paramètres Feishu valides. Aucun message envoyé.',
    'Reconnecting…': 'Reconnexion…',
    'The Feishu connection is not running on this server':
      'La connexion Feishu est inactive sur ce serveur',
    'The Feishu settings do not validate; fix them in Operations settings.':
      'Paramètres Feishu non valides. Les corriger dans les paramètres d’exploitation.',
    'This server records no run events, so it cannot send approval cards.':
      'Ce serveur n’enregistre aucun événement d’exécution et ne peut donc pas envoyer de cartes d’approbation.',
    'The Feishu connection could not start; check the server log.':
      'Impossible d’établir la connexion Feishu. Consulter le journal du serveur.',
    'Connecting to Feishu.': 'Connexion à Feishu en cours.',
    'Long connection to Feishu is running.':
      'La connexion persistante à Feishu est active.',
    'The long connection to Feishu dropped; reconnecting.':
      'La connexion persistante à Feishu a été interrompue. Reconnexion en cours.',
  },
});
