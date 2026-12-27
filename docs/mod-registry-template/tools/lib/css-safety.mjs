/* tools/lib/css-safety.mjs — 与 Aria 后端 mods_manager.py 对齐的 L2 CSS 静态安全校验 */
export const MAX_CSS_BYTES = 512 * 1024;

const FORBIDDEN_PATTERNS = [
  [/@import\b/i, '禁止使用 @import 引入外部样式表'],
  [/expression\s*\(/i, '禁止使用 expression() 动态求值'],
  [/behavior\s*:/i, '禁止使用 behavior 属性'],
  [/-moz-binding\s*:/i, '禁止使用 -moz-binding 属性'],
  [/javascript\s*:/i, '禁止出现 javascript: 协议'],
  [/vbscript\s*:/i, '禁止出现 vbscript: 协议'],
  [/data\s*:\s*text\/html/i, '禁止 data:text/html 载荷'],
];

const URL_RE = /url\(\s*(['"]?)(.*?)\1\s*\)/gis;

export function validateCssSafety(cssText) {
  if (typeof cssText !== 'string') {
    return { ok: false, errors: ['CSS 内容必须是文本'] };
  }
  if (Buffer.byteLength(cssText, 'utf8') > MAX_CSS_BYTES) {
    return { ok: false, errors: [`CSS 体积超过上限 (${MAX_CSS_BYTES / 1024}KB)`] };
  }
  const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const errors = [];
  for (const [pat, msg] of FORBIDDEN_PATTERNS) {
    if (pat.test(stripped)) errors.push(msg);
  }
  for (const match of stripped.matchAll(URL_RE)) {
    const rawRef = String(match[2] || '').trim();
    const low = rawRef.toLowerCase();
    if (!rawRef || rawRef.startsWith('#')) continue;
    if (/^(https?:|\/\/|ftp:|file:|javascript:|vbscript:)/.test(low)) {
      errors.push(`禁止外链 url(${rawRef.slice(0, 60)})，请将静态资源打包在模组内部`);
    } else if (low.startsWith('data:')) {
      if (!/^data:image\/(png|jpeg|jpg|webp|svg\+xml);/.test(low)) {
        errors.push('仅允许图片类型的 data: URL (png/jpeg/webp/svg)');
      }
    } else if (rawRef.includes('..')) {
      errors.push('CSS 资源路径禁止包含 ..');
    }
  }
  return { ok: errors.length === 0, errors };
}
