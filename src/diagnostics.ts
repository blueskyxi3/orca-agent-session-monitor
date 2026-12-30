/** Only known error codes cross the panel boundary. The raw message may contain paths or credentials. */
export function diagnosticReason(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null
  switch (code) {
    case 'selector_not_found': case 'repo_not_found': return 'Orca 未找到目标工作区，请检查工作区是否仍存在'
    case 'folder_open_failed': return '当前 Orca 无法打开文件夹工作区，请检查桌面版本及工作区权限'
    case 'activation_unconfirmed': return 'Orca 未确认目标会话已在前台打开，请检查当前页签'
    case 'timeout': case 'runtime_timeout': return 'Orca 响应超时，等待后台重试'
    case 'runtime_unavailable': case 'cli_not_found': case 'spawn_failed': case 'ENOENT':
      return '无法连接 Orca，检查本机 Orca 是否运行且 CLI 可用'
    case 'not_permitted': case 'forbidden': case 'runtime_access_denied': case 'EACCES': case 'EPERM':
      return 'Orca 拒绝访问，检查该来源权限'
    case 'not_found': case 'bot_not_found': case 'invalid_argument': case 'invalid_params':
      return '来源或记录已变化，等待下一次读取'
    case 'bad_output': case 'empty_output': case 'too_large':
      return 'Orca 返回的数据无法读取，检查 Orca 版本或重启应用'
    default: return 'Orca 未返回可用记录，等待后台重试'
  }
}

/** Only use on entity display labels. Never pass an exception message as a label. */
export function diagnosticLabel(label: string): string {
  return label
    .replace(/(?:https?|file):\/\/\S+|(?:^|\s)(?:~?\/|[A-Z]:[\\/])\S[^\r\n]*|[A-Z]:\\[^\r\n]*/gi, ' [已隐藏路径]')
    .replace(/\b(?:bearer\s+\S+|(?:token|password|secret|api[-_]?key)\s*[=:]\s*\S+|(?:sk-|gh[pousr]_|glpat-)[\w-]+)\b/gi, '[已隐藏凭据]')
    .replace(/[\r\n\u0000-\u001f]/g, ' ').slice(0, 120)
}
