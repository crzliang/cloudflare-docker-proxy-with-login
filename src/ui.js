/**
 * Cloudflare Worker Web UI 模块
 * 清爽浅色工具风：镜像命令转换器 + 一次登录使用指南 + 上游规则速查
 */

/**
 * 渲染公开 Web UI 的 HTTP 响应
 * @param {{ host: string, hostMode: { mode: "unified" } | { mode: "dedicated", target: { upstreamOrigin: string, isDockerHub: boolean } }, method: string }} options
 * @returns {Response}
 */
export function renderWebUIResponse({ host, hostMode, method }) {
  const html = method === "HEAD" ? null : buildWebUIHtml({ host, hostMode });
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/**
 * 转义 HTML 特殊字符，防止 XSS
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 构造安全内联 JSON（避免 </script> 注入）
 * @param {unknown} value
 * @returns {string}
 */
function serializeInlineJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

/**
 * 生成单文件 Web UI HTML
 * @param {{ host: string, hostMode: { mode: "unified" } | { mode: "dedicated", target: { upstreamOrigin: string, isDockerHub: boolean } } }} options
 * @returns {string}
 */
export function buildWebUIHtml({ host, hostMode }) {
  const safeHost = escapeHtml(host);
  const isDedicated = hostMode.mode === "dedicated";
  const dedicatedOrigin = isDedicated ? hostMode.target.upstreamOrigin : "";
  const modeLabel = isDedicated
    ? `专属子域名模式 · ${dedicatedOrigin.replace(/^https?:\/\//, "")}`
    : "单域名全平台代理";

  const clientConfig = serializeInlineJson({
    host,
    mode: hostMode.mode,
    dedicatedOrigin,
  });

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Docker 镜像代理 · ${safeHost}</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230284c7'/%3E%3Cpath d='M8 15h4v4H8v-4zm6 0h4v4h-4v-4zm6 0h4v4h-4v-4zm-6-6h4v4h-4V9zm6 0h4v4h-4V9zM6 21h20c0 2.8-2.2 5-5 5H11c-2.8 0-5-2.2-5-5z' fill='%23fff'/%3E%3C/svg%3E" />
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-subtle: #f1f5f9;
      --surface-code: #f8fafc;
      --border: #e2e8f0;
      --border-strong: #cbd5e1;
      --text: #0f172a;
      --text-secondary: #475569;
      --text-muted: #64748b;
      --primary: #0284c7;
      --primary-hover: #0369a1;
      --primary-soft: #f0f9ff;
      --primary-border: #bae6fd;
      --success: #059669;
      --success-soft: #ecfdf5;
      --success-border: #a7f3d0;
      --warn: #b45309;
      --warn-soft: #fffbeb;
      --warn-border: #fde68a;
      --radius-lg: 16px;
      --radius-md: 12px;
      --radius-sm: 8px;
      --shadow-card: 0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px -12px rgba(15, 23, 42, 0.08);
      --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    }

    * {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      background-color: var(--bg);
      background-image: radial-gradient(circle at 50% 0%, rgba(14, 165, 233, 0.08), transparent 48%);
      color: var(--text);
      font-family: var(--font-sans);
      -webkit-font-smoothing: antialiased;
      line-height: 1.55;
      min-height: 100vh;
    }

    .container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 28px 24px 60px;
    }

    /* Top Navbar */
    .navbar {
      position: sticky;
      top: 0;
      z-index: 40;
      background: rgba(255, 255, 255, 0.9);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
    }

    .navbar-inner {
      max-width: 1120px;
      margin: 0 auto;
      padding: 12px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: inherit;
    }

    .brand-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: linear-gradient(135deg, #0284c7, #0ea5e9);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #ffffff;
      box-shadow: 0 6px 16px -6px rgba(2, 132, 199, 0.55);
      flex-shrink: 0;
    }

    .brand-text h1 {
      font-size: 16px;
      font-weight: 700;
      margin: 0;
      letter-spacing: -0.01em;
      color: var(--text);
      line-height: 1.25;
    }

    .brand-text p {
      margin: 1px 0 0;
      font-size: 12px;
      color: var(--text-muted);
      line-height: 1.25;
    }

    .nav-links {
      display: flex;
      align-items: center;
      gap: 4px;
      background: var(--surface-subtle);
      padding: 4px;
      border-radius: 10px;
      border: 1px solid var(--border);
    }

    .nav-btn {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 7px 14px;
      border-radius: 7px;
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
      font-family: var(--font-sans);
      white-space: nowrap;
    }

    .nav-btn:hover {
      color: var(--text);
    }

    .nav-btn.active {
      background: var(--surface);
      color: var(--primary-hover);
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
    }

    .page-view {
      display: none;
    }

    .page-view.active {
      display: block;
    }

    .github-link {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 7px 14px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 999px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
      text-decoration: none;
      transition: all 0.15s ease;
    }

    .github-link:hover {
      border-color: var(--border-strong);
      background: var(--surface-subtle);
      color: var(--primary-hover);
    }

    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text-secondary);
      border-radius: var(--radius-sm);
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
      font-family: var(--font-sans);
    }

    .icon-btn:hover {
      border-color: var(--border-strong);
      color: var(--text);
      background: var(--surface-subtle);
    }

    .icon-btn.primary {
      background: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }

    .icon-btn.primary:hover {
      background: var(--primary-hover);
      border-color: var(--primary-hover);
      color: #ffffff;
    }

    .icon-btn.copied {
      background: var(--success-soft);
      border-color: var(--success-border);
      color: var(--success);
    }

    .host-copy-btn {
      border: none;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      padding: 2px 4px;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      transition: color 0.15s ease, background 0.15s ease;
    }

    .host-copy-btn:hover {
      color: var(--primary);
      background: var(--primary-soft);
    }

    /* Cards */
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-card);
      padding: 24px;
      margin-bottom: 20px;
    }

    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }

    .card-title {
      font-size: 16px;
      font-weight: 650;
      margin: 0;
      color: var(--text);
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .card-subtitle {
      font-size: 13px;
      color: var(--text-muted);
      margin: 4px 0 0;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 500;
      background: var(--primary-soft);
      color: var(--primary);
      border: 1px solid var(--primary-border);
    }

    .badge.neutral {
      background: var(--surface-subtle);
      color: var(--text-secondary);
      border-color: var(--border);
    }

    .badge.warn {
      background: var(--warn-soft);
      color: var(--warn);
      border-color: var(--warn-border);
    }

    /* Converter Input */
    .input-wrap {
      position: relative;
      display: flex;
      align-items: center;
      background: var(--surface);
      border: 1.5px solid var(--border-strong);
      border-radius: var(--radius-md);
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }

    .input-wrap:focus-within {
      border-color: var(--primary);
      box-shadow: 0 0 0 4px rgba(2, 132, 199, 0.12);
    }

    .input-icon {
      padding-left: 14px;
      color: var(--text-muted);
      display: flex;
      align-items: center;
      flex-shrink: 0;
    }

    .image-input {
      width: 100%;
      border: none;
      outline: none;
      background: transparent;
      padding: 14px 12px;
      font-family: var(--font-mono);
      font-size: 14px;
      color: var(--text);
    }

    .image-input::placeholder {
      font-family: var(--font-sans);
      color: #94a3b8;
    }

    .input-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      padding-right: 10px;
      flex-shrink: 0;
    }

    .clear-btn {
      display: none;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      border: none;
      border-radius: 6px;
      background: var(--surface-subtle);
      color: var(--text-muted);
      cursor: pointer;
      font-size: 15px;
      line-height: 1;
    }

    .clear-btn:hover {
      background: #e2e8f0;
      color: var(--text);
    }

    .clear-btn.visible {
      display: inline-flex;
    }

    /* Examples */
    .examples-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }

    .examples-label {
      font-size: 12px;
      color: var(--text-muted);
      margin-right: 2px;
    }

    .chip {
      border: 1px solid var(--border);
      background: var(--surface-subtle);
      color: var(--text-secondary);
      border-radius: 999px;
      padding: 4px 10px;
      font-family: var(--font-mono);
      font-size: 12px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .chip:hover {
      border-color: var(--primary-border);
      background: var(--primary-soft);
      color: var(--primary);
    }

    /* Controls Bar */
    .controls-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 18px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
    }

    .control-group {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .control-label {
      font-size: 12px;
      color: var(--text-muted);
      font-weight: 500;
    }

    .segmented {
      display: inline-flex;
      background: var(--surface-subtle);
      padding: 3px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
    }

    .seg-btn {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 500;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.15s ease;
      font-family: var(--font-sans);
    }

    .seg-btn.active {
      background: var(--surface);
      color: var(--text);
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
    }

    /* Notice */
    .notice {
      display: none;
      margin-top: 16px;
      padding: 12px 14px;
      border-radius: var(--radius-md);
      font-size: 13px;
      line-height: 1.5;
    }

    .notice.visible {
      display: block;
    }

    .notice.warn {
      background: var(--warn-soft);
      border: 1px solid var(--warn-border);
      color: var(--warn);
    }

    /* Results */
    .results-stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-top: 16px;
    }

    .result-box {
      background: var(--surface-code);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 14px 16px;
      transition: border-color 0.15s ease;
    }

    .result-box.primary-result {
      background: var(--primary-soft);
      border-color: var(--primary-border);
    }

    .result-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 8px;
    }

    .result-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-secondary);
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .primary-result .result-label {
      color: var(--primary-hover);
    }

    .code-line {
      margin: 0;
      font-family: var(--font-mono);
      font-size: 13.5px;
      color: var(--text);
      white-space: pre-wrap;
      word-break: break-all;
      line-height: 1.6;
    }

    .empty-state {
      margin-top: 16px;
      padding: 22px 16px;
      text-align: center;
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius-md);
      color: var(--text-muted);
      font-size: 13px;
      background: var(--surface-code);
    }

    /* Quick Start Grid */
    .steps-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }

    .step-card {
      background: var(--surface-code);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .step-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .step-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-weight: 600;
      color: var(--text);
    }

    .step-num {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: var(--primary);
      color: #ffffff;
      font-size: 12px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .step-desc {
      margin: 0;
      font-size: 12.5px;
      color: var(--text-muted);
    }

    .cmd-inline {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      font-family: var(--font-mono);
      font-size: 12.5px;
      color: var(--text);
      word-break: break-all;
    }

    /* Registry Reference Table */
    .table-wrap {
      overflow-x: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      text-align: left;
    }

    thead {
      background: var(--surface-subtle);
      border-bottom: 1px solid var(--border);
    }

    th {
      padding: 10px 14px;
      font-weight: 600;
      color: var(--text-secondary);
      font-size: 12px;
      white-space: nowrap;
    }

    td {
      padding: 11px 14px;
      border-bottom: 1px solid var(--border);
      vertical-align: middle;
    }

    tbody tr:last-child td {
      border-bottom: none;
    }

    tbody tr:hover {
      background: #f8fafc;
    }

    .reg-name {
      font-weight: 600;
      color: var(--text);
      white-space: nowrap;
    }

    .reg-origin {
      display: block;
      font-family: var(--font-mono);
      font-size: 11.5px;
      color: var(--text-muted);
      font-weight: 400;
    }

    .example-link {
      font-family: var(--font-mono);
      font-size: 12.5px;
      color: var(--primary-hover);
      background: var(--primary-soft);
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 3px 7px;
      cursor: pointer;
      display: inline-block;
      transition: all 0.15s ease;
      text-align: left;
      word-break: break-all;
    }

    .example-link:hover {
      border-color: var(--primary-border);
      background: #e0f2fe;
    }

    .muted-code {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-secondary);
      word-break: break-all;
    }

    /* Global Config Tabs & Blocks */
    .tabs-nav {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      border-bottom: 1px solid var(--border);
      padding-bottom: 12px;
      margin-bottom: 18px;
    }

    .tab-btn {
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      padding: 7px 14px;
      border-radius: var(--radius-sm);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
      font-family: var(--font-sans);
    }

    .tab-btn:hover {
      background: var(--surface-subtle);
      color: var(--text);
    }

    .tab-btn.active {
      background: var(--primary-soft);
      color: var(--primary-hover);
      border-color: var(--primary-border);
    }

    .tab-panel {
      display: none;
    }

    .tab-panel.active {
      display: block;
    }

    .config-section {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .config-block {
      background: var(--surface-code);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 14px 16px;
    }

    .config-block-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 8px;
    }

    .config-block-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
    }

    .config-block-path {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-muted);
      margin-left: 6px;
      font-weight: 400;
    }

    .config-note {
      margin: 0 0 10px;
      font-size: 12.5px;
      color: var(--text-secondary);
      line-height: 1.6;
    }

    .info-callout {
      padding: 12px 14px;
      border-radius: var(--radius-md);
      font-size: 13px;
      line-height: 1.6;
      background: var(--warn-soft);
      border: 1px solid var(--warn-border);
      color: var(--warn);
    }

    .info-callout.blue {
      background: var(--primary-soft);
      border-color: var(--primary-border);
      color: var(--primary-hover);
    }

    .auth-helper {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      padding: 12px 14px;
      background: var(--surface-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
    }

    .auth-helper-label {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--text-secondary);
    }

    .mini-input {
      border: 1px solid var(--border-strong);
      background: var(--surface);
      border-radius: var(--radius-sm);
      padding: 6px 10px;
      font-size: 12.5px;
      font-family: var(--font-mono);
      color: var(--text);
      outline: none;
      width: 170px;
    }

    .mini-input:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px rgba(2, 132, 199, 0.12);
    }

    .auth-helper-hint {
      font-size: 12px;
      color: var(--text-muted);
    }

    .sub-pills {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 10px;
    }

    .sub-pill {
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text-secondary);
      padding: 4px 10px;
      border-radius: 999px;
      font-family: var(--font-mono);
      font-size: 12px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .sub-pill:hover {
      border-color: var(--primary-border);
      color: var(--primary);
    }

    .sub-pill.active {
      background: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }

    /* Footer */
    .footer {
      text-align: center;
      margin-top: 28px;
      font-size: 12.5px;
      color: var(--text-muted);
    }

    /* Toast */
    .toast {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(16px);
      background: #0f172a;
      color: #ffffff;
      padding: 10px 16px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 500;
      box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.35);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.18s ease, transform 0.18s ease;
      z-index: 100;
    }

    .toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }

    @media (max-width: 820px) {
      .navbar-inner {
        padding: 12px 16px;
      }
      .nav-links {
        order: 3;
        width: 100%;
        overflow-x: auto;
      }
      .nav-btn {
        flex: 1;
        text-align: center;
        padding: 7px 10px;
        font-size: 13px;
      }
    }

    @media (max-width: 680px) {
      .container {
        padding: 18px 14px 40px;
      }
      .card {
        padding: 18px;
      }
      .steps-grid {
        grid-template-columns: 1fr;
      }
      .controls-bar {
        flex-direction: column;
        align-items: flex-start;
      }
    }
  </style>
</head>
<body>
  <header class="navbar">
    <div class="navbar-inner">
      <div class="brand">
        <div class="brand-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
            <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
            <line x1="12" y1="22.08" x2="12" y2="12"/>
          </svg>
        </div>
        <div class="brand-text">
          <h1>私有 Docker 镜像代理</h1>
          <p>${escapeHtml(modeLabel)}</p>
        </div>
      </div>

      <nav class="nav-links" aria-label="主导航">
        <button type="button" class="nav-btn active" data-nav="home" aria-current="page">首页</button>
        <button type="button" class="nav-btn" data-nav="config">Docker / K8s 全局配置</button>
        <button type="button" class="nav-btn" data-nav="registries">上游仓库支持情况</button>
      </nav>

      <a
        class="github-link"
        href="https://github.com/crzliang/cloudflare-docker-proxy-with-login"
        target="_blank"
        rel="noopener noreferrer"
        title="查看 GitHub 仓库"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/>
        </svg>
        <span>GitHub</span>
      </a>
    </div>
  </header>

  <main class="container">
    <!-- 页面 1：首页（快速开始 + 命令转换器） -->
    <div class="page-view active" data-page="home">
    <!-- 1. 快速开始 -->
    <section class="card" aria-labelledby="quickstart-title">
      <div class="card-header">
        <div>
          <h2 class="card-title" id="quickstart-title">快速开始</h2>
          <p class="card-subtitle">仅需执行一次登录，即可拉取 Docker Hub、GHCR、GCR、Quay、K8s 全部上游镜像</p>
        </div>
      </div>

      <div class="steps-grid">
        <div class="step-card">
          <div class="step-top">
            <span class="step-title"><span class="step-num">1</span> 登录私有代理</span>
            <button type="button" class="icon-btn" data-copy-target="cmd-login">复制</button>
          </div>
          <p class="step-desc">使用管理员分配的账号密码登录（仅 <code>/v2/</code> 拉取接口需要 Basic Auth 鉴权）</p>
          <div class="cmd-inline" id="cmd-login">docker login ${safeHost}</div>
        </div>

        <div class="step-card">
          <div class="step-top">
            <span class="step-title"><span class="step-num">2</span> 拉取任意上游镜像</span>
            <button type="button" class="icon-btn" data-copy-target="cmd-sample">复制</button>
          </div>
          <p class="step-desc">Docker Hub 默认免前缀，其余仓库通过路径前缀自动路由并后台换取 Token</p>
          <div class="cmd-inline" id="cmd-sample">docker pull ${safeHost}/nginx:alpine</div>
        </div>
      </div>
    </section>

    <!-- 2. 命令转换器 -->
    <section class="card" aria-labelledby="converter-title">
      <div class="card-header">
        <div>
          <h2 class="card-title" id="converter-title">镜像命令转换器</h2>
          <p class="card-subtitle">粘贴原始镜像名或完整 <code>docker pull</code> 命令，自动生成代理拉取命令</p>
        </div>
        <span class="badge neutral" id="detected-badge">等待输入镜像</span>
      </div>

      <div class="input-wrap">
        <span class="input-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="4 17 10 11 4 5"/>
            <line x1="12" y1="19" x2="20" y2="19"/>
          </svg>
        </span>
        <input
          id="image-input"
          class="image-input"
          type="text"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder="例如：nginx:alpine 或 docker pull ghcr.io/linuxserver/nginx:latest"
          value="nginx:alpine"
        />
        <div class="input-actions">
          <button type="button" id="clear-btn" class="clear-btn" aria-label="清空输入" title="清空">×</button>
          <button type="button" id="paste-btn" class="icon-btn" title="从剪贴板粘贴">粘贴</button>
        </div>
      </div>

      <div class="examples-row">
        <span class="examples-label">快速示例：</span>
        <button type="button" class="chip" data-example="nginx:alpine">nginx:alpine</button>
        <button type="button" class="chip" data-example="bitnami/redis:latest">bitnami/redis:latest</button>
        <button type="button" class="chip" data-example="ghcr.io/linuxserver/nginx:latest">ghcr.io/linuxserver/nginx</button>
        <button type="button" class="chip" data-example="gcr.io/google-containers/pause:3.2">gcr.io/.../pause:3.2</button>
        <button type="button" class="chip" data-example="quay.io/prometheus/node-exporter:latest">quay.io/.../node-exporter</button>
        <button type="button" class="chip" data-example="registry.k8s.io/pause:3.9">registry.k8s.io/pause:3.9</button>
      </div>

      <div class="controls-bar">
        <div class="control-group">
          <span class="control-label">路径风格</span>
          <div class="segmented" role="group" aria-label="路径风格">
            <button type="button" class="seg-btn active" data-style="short">简短前缀（推荐）</button>
            <button type="button" class="seg-btn" data-style="full">完整上游域名</button>
          </div>
        </div>

        <div class="control-group">
          <span class="control-label">客户端</span>
          <div class="segmented" role="group" aria-label="容器客户端">
            <button type="button" class="seg-btn active" data-cli="docker">docker</button>
            <button type="button" class="seg-btn" data-cli="podman">podman</button>
            <button type="button" class="seg-btn" data-cli="nerdctl">nerdctl</button>
          </div>
        </div>
      </div>

      <div id="converter-notice" class="notice warn" role="alert"></div>

      <div id="results-container" class="results-stack">
        <div class="result-box primary-result">
          <div class="result-head">
            <span class="result-label">直接拉取命令</span>
            <button type="button" class="icon-btn primary" data-copy-target="out-pull">复制命令</button>
          </div>
          <pre class="code-line" id="out-pull"></pre>
        </div>

        <div class="result-box">
          <div class="result-head">
            <span class="result-label">拉取并还原为原始镜像名（适合已有 Compose / K8s 配置）</span>
            <button type="button" class="icon-btn" data-copy-target="out-retag">复制命令</button>
          </div>
          <pre class="code-line" id="out-retag"></pre>
        </div>

        <div class="result-box">
          <div class="result-head">
            <span class="result-label">代理镜像地址（用于 Dockerfile / Compose / K8s）</span>
            <button type="button" class="icon-btn" data-copy-target="out-ref">复制地址</button>
          </div>
          <pre class="code-line" id="out-ref"></pre>
        </div>
      </div>

      <div id="empty-state" class="empty-state" style="display: none;">
        在上方输入任意镜像名或粘贴 <code>docker pull</code> 命令，即可实时生成对应的代理拉取命令。
      </div>
    </section>
    </div>

    <!-- 页面 3：上游仓库支持情况 -->
    <div class="page-view" data-page="registries">
    <!-- 3. 支持的上游仓库速查 -->
    <section class="card" aria-labelledby="registries-title">
      <div class="card-header">
        <div>
          <h2 class="card-title" id="registries-title">上游仓库支持情况</h2>
          <p class="card-subtitle">单域名一次登录即可拉取以下全部 5 大上游仓库，点击任意示例将自动跳转至首页转换器</p>
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>上游仓库</th>
              <th>推荐写法（简短前缀）</th>
              <th>完整上游域名写法</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><span class="reg-name">Docker Hub 官方<span class="reg-origin">registry-1.docker.io</span></span></td>
              <td><button type="button" class="example-link" data-example="nginx:alpine"><span data-host>${safeHost}</span>/nginx:alpine</button></td>
              <td><span class="muted-code"><span data-host>${safeHost}</span>/docker.io/nginx:alpine</span></td>
            </tr>
            <tr>
              <td><span class="reg-name">Docker Hub 常规<span class="reg-origin">registry-1.docker.io</span></span></td>
              <td><button type="button" class="example-link" data-example="bitnami/redis:latest"><span data-host>${safeHost}</span>/bitnami/redis:latest</button></td>
              <td><span class="muted-code"><span data-host>${safeHost}</span>/docker.io/bitnami/redis:latest</span></td>
            </tr>
            <tr>
              <td><span class="reg-name">GHCR<span class="reg-origin">ghcr.io</span></span></td>
              <td><button type="button" class="example-link" data-example="ghcr.io/linuxserver/nginx:latest"><span data-host>${safeHost}</span>/ghcr/linuxserver/nginx:latest</button></td>
              <td><span class="muted-code"><span data-host>${safeHost}</span>/ghcr.io/linuxserver/nginx:latest</span></td>
            </tr>
            <tr>
              <td><span class="reg-name">GCR<span class="reg-origin">gcr.io</span></span></td>
              <td><button type="button" class="example-link" data-example="gcr.io/google-containers/pause:3.2"><span data-host>${safeHost}</span>/gcr/google-containers/pause:3.2</button></td>
              <td><span class="muted-code"><span data-host>${safeHost}</span>/gcr.io/google-containers/pause:3.2</span></td>
            </tr>
            <tr>
              <td><span class="reg-name">Quay<span class="reg-origin">quay.io</span></span></td>
              <td><button type="button" class="example-link" data-example="quay.io/prometheus/node-exporter:latest"><span data-host>${safeHost}</span>/quay/prometheus/node-exporter:latest</button></td>
              <td><span class="muted-code"><span data-host>${safeHost}</span>/quay.io/prometheus/node-exporter:latest</span></td>
            </tr>
            <tr>
              <td><span class="reg-name">Kubernetes<span class="reg-origin">registry.k8s.io</span></span></td>
              <td><button type="button" class="example-link" data-example="registry.k8s.io/pause:3.9"><span data-host>${safeHost}</span>/k8s/pause:3.9</button></td>
              <td><span class="muted-code"><span data-host>${safeHost}</span>/registry.k8s.io/pause:3.9</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    </div>

    <!-- 页面 2：Docker / Kubernetes 全局配置 -->
    <div class="page-view" data-page="config">
    <!-- 4. Docker / Kubernetes 全局配置指南 -->
    <section class="card" aria-labelledby="global-config-title">
      <div class="card-header">
        <div>
          <h2 class="card-title" id="global-config-title">Docker / Kubernetes 全局配置</h2>
          <p class="card-subtitle">在服务器或集群中统一配置私有镜像代理（已考虑 Basic Auth 鉴权要求）</p>
        </div>
      </div>

      <div class="tabs-nav" role="tablist" aria-label="全局配置平台">
        <button type="button" class="tab-btn active" role="tab" aria-selected="true" data-tab="docker-global">Docker 全局配置</button>
        <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="k8s-containerd">Kubernetes (containerd 透明加速)</button>
        <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="k8s-secrets">Kubernetes (imagePullSecrets / k3s)</button>
      </div>

      <!-- Tab 1: Docker -->
      <div class="tab-panel active" data-panel="docker-global">
        <div class="config-section">
          <div class="info-callout">
            <strong>关于 <code>/etc/docker/daemon.json</code> 的 <code>registry-mirrors</code>：</strong>
            Docker Engine 原生 <code>registry-mirrors</code> 仅支持匿名镜像源，<strong>不会自动携带 <code>docker login</code> 的 Basic Auth 凭据</strong>，因此不能直接将本私有鉴权代理填入 <code>registry-mirrors</code>。Docker 环境推荐使用下方「一次登录 + 统一前缀」方案；如需全机透明无感拉取，请切换到 <strong>containerd</strong> 标签页配置。
          </div>

          <div class="config-block">
            <div class="config-block-head">
              <span class="config-block-title">1. 全局登录一次（保存至 <code>~/.docker/config.json</code>）</span>
              <button type="button" class="icon-btn" data-copy-target="cfg-docker-login">复制命令</button>
            </div>
            <p class="config-note">登录一次后，当前用户下所有 <code>docker pull</code>、<code>docker compose</code>、<code>docker build</code> 都会自动携带代理凭据。</p>
            <pre class="code-line" id="cfg-docker-login">docker login <span data-host>${safeHost}</span> -u &lt;AUTH_USER&gt;</pre>
          </div>

          <div class="config-block">
            <div class="config-block-head">
              <span class="config-block-title">2. Docker Compose 统一前缀示例<span class="config-block-path">.env + docker-compose.yml</span></span>
              <button type="button" class="icon-btn" data-copy-target="cfg-docker-compose">复制配置</button>
            </div>
            <p class="config-note">通过环境变量集中管理代理域名，后续迁移或切换仓库只需改一行 <code>.env</code>。</p>
            <pre class="code-line" id="cfg-docker-compose"># .env
REGISTRY=<span data-host>${safeHost}</span>

# docker-compose.yml
services:
  web:
    image: \${REGISTRY}/nginx:alpine
  app:
    image: \${REGISTRY}/ghcr/linuxserver/nginx:latest</pre>
          </div>
        </div>
      </div>

      <!-- Tab 2: K8s containerd -->
      <div class="tab-panel" data-panel="k8s-containerd">
        <div class="config-section">
          <div class="info-callout blue">
            <strong>推荐方案（K8s 1.24+ / kubeadm 标准运行时）：</strong>
            containerd 原生支持通过 <code>hosts.toml</code> 为每个上游镜像源注入 <code>Authorization: Basic</code> 请求头，配置后集群内所有 Pod <strong>无需修改原有镜像名</strong>即可自动走代理拉取。
          </div>

          <div class="auth-helper">
            <span class="auth-helper-label">本地生成 Basic Token（可选）：</span>
            <input id="cfg-auth-user" class="mini-input" type="text" autocomplete="off" placeholder="AUTH_USER" />
            <input id="cfg-auth-pass" class="mini-input" type="password" autocomplete="off" placeholder="AUTH_PASS" />
            <span class="auth-helper-hint">仅在浏览器本地 Base64 编码填充下方配置，不发送任何网络请求</span>
          </div>

          <div class="config-block">
            <div class="config-block-head">
              <span class="config-block-title">1. 确保 containerd 启用 <code>certs.d</code> 目录<span class="config-block-path">/etc/containerd/config.toml</span></span>
              <button type="button" class="icon-btn" data-copy-target="cfg-containerd-main">复制配置</button>
            </div>
            <pre class="code-line" id="cfg-containerd-main">[plugins."io.containerd.grpc.v1.cri".registry]
  config_path = "/etc/containerd/certs.d"</pre>
          </div>

          <div class="config-block">
            <div class="config-block-head">
              <span class="config-block-title">2. 查看单个上游的 <code>hosts.toml</code><span class="config-block-path" id="cfg-hosts-path">/etc/containerd/certs.d/docker.io/hosts.toml</span></span>
              <button type="button" class="icon-btn" data-copy-target="cfg-hosts-toml">复制配置</button>
            </div>
            <div class="sub-pills" role="group" aria-label="选择上游仓库">
              <button type="button" class="sub-pill active" data-mirror="docker.io">docker.io</button>
              <button type="button" class="sub-pill" data-mirror="ghcr.io">ghcr.io</button>
              <button type="button" class="sub-pill" data-mirror="gcr.io">gcr.io</button>
              <button type="button" class="sub-pill" data-mirror="quay.io">quay.io</button>
              <button type="button" class="sub-pill" data-mirror="registry.k8s.io">registry.k8s.io</button>
            </div>
            <pre class="code-line" id="cfg-hosts-toml"></pre>
          </div>

          <div class="config-block">
            <div class="config-block-head">
              <span class="config-block-title">3. 一键写入全部 5 大上游并重载 containerd（节点执行）</span>
              <button type="button" class="icon-btn primary" data-copy-target="cfg-containerd-script">复制脚本</button>
            </div>
            <pre class="code-line" id="cfg-containerd-script"></pre>
          </div>
        </div>
      </div>

      <!-- Tab 3: K8s imagePullSecrets & k3s -->
      <div class="tab-panel" data-panel="k8s-secrets">
        <div class="config-section">
          <div class="config-block">
            <div class="config-block-head">
              <span class="config-block-title">1. Namespace 全局默认 <code>imagePullSecrets</code>（YAML 直接写代理域名时）</span>
              <button type="button" class="icon-btn" data-copy-target="cfg-k8s-secret">复制命令</button>
            </div>
            <p class="config-note">将凭据绑定到 Namespace 的 <code>default</code> ServiceAccount 后，该命名空间内所有 Pod 拉取 <code><span data-host>${safeHost}</span>/...</code> 镜像时无需逐个声明 <code>imagePullSecrets</code>。</p>
            <pre class="code-line" id="cfg-k8s-secret">kubectl create secret docker-registry proxy-regcred \\
  --docker-server=<span data-host>${safeHost}</span> \\
  --docker-username=&lt;AUTH_USER&gt; \\
  --docker-password=&lt;AUTH_PASS&gt; \\
  -n default

kubectl patch serviceaccount default -n default \\
  -p '{"imagePullSecrets": [{"name": "proxy-regcred"}]}'</pre>
          </div>

          <div class="config-block">
            <div class="config-block-head">
              <span class="config-block-title">2. k3s 节点全局配置（Docker Hub 透明加速 + 代理鉴权）<span class="config-block-path">/etc/rancher/k3s/registries.yaml</span></span>
              <button type="button" class="icon-btn" data-copy-target="cfg-k3s-yaml">复制配置</button>
            </div>
            <p class="config-note">保存后执行 <code>sudo systemctl restart k3s</code>（Agent 节点重启 <code>k3s-agent</code>）。如需同时透明加速 GHCR / GCR / Quay / K8s，建议直接使用上一标签页的 containerd <code>hosts.toml</code>。</p>
            <pre class="code-line" id="cfg-k3s-yaml">mirrors:
  docker.io:
    endpoint:
      - "https://<span data-host>${safeHost}</span>"

configs:
  "<span data-host>${safeHost}</span>":
    auth:
      username: "&lt;AUTH_USER&gt;"
      password: "&lt;AUTH_PASS&gt;"</pre>
          </div>
        </div>
      </div>
    </section>
    </div>

    <footer class="footer">
      Powered by Cloudflare Workers
    </footer>
  </main>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <script>
    (function () {
      const CONFIG = ${clientConfig};
      // 优先使用浏览器实际访问的域名（兼容国内 CDN 回源改写 Host 头的场景）
      if (typeof window !== "undefined" && window.location && window.location.host) {
        CONFIG.host = window.location.host;
      }
      document.title = "Docker 镜像代理 · " + CONFIG.host;
      document.querySelectorAll("[data-host]").forEach((el) => {
        el.textContent = CONFIG.host;
      });

      const UPSTREAM_REGISTRIES = {
        "docker.io": { name: "Docker Hub", origin: "docker.io", shortPrefix: "", fullPrefix: "docker.io", isDockerHub: true },
        "index.docker.io": { name: "Docker Hub", origin: "docker.io", shortPrefix: "", fullPrefix: "docker.io", isDockerHub: true },
        "registry-1.docker.io": { name: "Docker Hub", origin: "docker.io", shortPrefix: "", fullPrefix: "docker.io", isDockerHub: true },
        "ghcr.io": { name: "GHCR", origin: "ghcr.io", shortPrefix: "ghcr", fullPrefix: "ghcr.io", isDockerHub: false },
        "gcr.io": { name: "GCR", origin: "gcr.io", shortPrefix: "gcr", fullPrefix: "gcr.io", isDockerHub: false },
        "quay.io": { name: "Quay", origin: "quay.io", shortPrefix: "quay", fullPrefix: "quay.io", isDockerHub: false },
        "registry.k8s.io": { name: "Kubernetes", origin: "registry.k8s.io", shortPrefix: "k8s", fullPrefix: "registry.k8s.io", isDockerHub: false },
      };

      const SHORT_PREFIX_ALIASES = {
        ghcr: UPSTREAM_REGISTRIES["ghcr.io"],
        gcr: UPSTREAM_REGISTRIES["gcr.io"],
        quay: UPSTREAM_REGISTRIES["quay.io"],
        k8s: UPSTREAM_REGISTRIES["registry.k8s.io"],
      };

      const state = {
        style: "short",
        cli: "docker",
      };

      const inputEl = document.getElementById("image-input");
      const clearBtn = document.getElementById("clear-btn");
      const pasteBtn = document.getElementById("paste-btn");
      const detectedBadge = document.getElementById("detected-badge");
      const noticeEl = document.getElementById("converter-notice");
      const resultsContainer = document.getElementById("results-container");
      const emptyState = document.getElementById("empty-state");
      const outPull = document.getElementById("out-pull");
      const outRetag = document.getElementById("out-retag");
      const outRef = document.getElementById("out-ref");
      const cmdLogin = document.getElementById("cmd-login");
      const cmdSample = document.getElementById("cmd-sample");
      const toastEl = document.getElementById("toast");
      const cfgAuthUser = document.getElementById("cfg-auth-user");
      const cfgAuthPass = document.getElementById("cfg-auth-pass");
      const cfgHostsPath = document.getElementById("cfg-hosts-path");
      const cfgHostsToml = document.getElementById("cfg-hosts-toml");
      const cfgContainerdScript = document.getElementById("cfg-containerd-script");

      let selectedMirror = "docker.io";

      const CONTAINERD_MIRRORS = {
        "docker.io": {
          server: "https://registry-1.docker.io",
          endpoint: "https://" + CONFIG.host,
          overridePath: false,
        },
        "ghcr.io": {
          server: "https://ghcr.io",
          endpoint: "https://" + CONFIG.host + "/v2/ghcr",
          overridePath: true,
        },
        "gcr.io": {
          server: "https://gcr.io",
          endpoint: "https://" + CONFIG.host + "/v2/gcr",
          overridePath: true,
        },
        "quay.io": {
          server: "https://quay.io",
          endpoint: "https://" + CONFIG.host + "/v2/quay",
          overridePath: true,
        },
        "registry.k8s.io": {
          server: "https://registry.k8s.io",
          endpoint: "https://" + CONFIG.host + "/v2/k8s",
          overridePath: true,
        },
      };

      function encodeBase64Utf8(str) {
        const bytes = new TextEncoder().encode(str);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
      }

      function getBasicTokenPlaceholder() {
        const u = cfgAuthUser ? cfgAuthUser.value : "";
        const p = cfgAuthPass ? cfgAuthPass.value : "";
        if (u && p) {
          return encodeBase64Utf8(u + ":" + p);
        }
        return "<BASE64(AUTH_USER:AUTH_PASS)>";
      }

      function buildHostsToml(mirrorKey, basicToken) {
        const m = CONTAINERD_MIRRORS[mirrorKey];
        const lines = [
          'server = "' + m.server + '"',
          "",
          '[host."' + m.endpoint + '"]',
          '  capabilities = ["pull", "resolve"]',
        ];
        if (m.overridePath) {
          lines.push("  override_path = true");
        }
        lines.push('  [host."' + m.endpoint + '".header]');
        lines.push('    authorization = ["Basic ' + basicToken + '"]');
        return lines.join("\\n");
      }

      function renderGlobalConfigs() {
        const token = getBasicTokenPlaceholder();
        if (cfgHostsPath) {
          cfgHostsPath.textContent = "/etc/containerd/certs.d/" + selectedMirror + "/hosts.toml";
        }
        if (cfgHostsToml) {
          cfgHostsToml.textContent = buildHostsToml(selectedMirror, token);
        }
        if (cfgContainerdScript) {
          const hasCreds = Boolean(cfgAuthUser && cfgAuthUser.value && cfgAuthPass && cfgAuthPass.value);
          const scriptLines = [
            "#!/usr/bin/env bash",
            "set -euo pipefail",
            hasCreds
              ? 'BASIC_TOKEN="' + token + '"'
              : 'BASIC_TOKEN=$(printf "%s:%s" "<AUTH_USER>" "<AUTH_PASS>" | base64 | tr -d "\\\\n")',
            "",
          ];
          Object.keys(CONTAINERD_MIRRORS).forEach((key) => {
            const m = CONTAINERD_MIRRORS[key];
            scriptLines.push("sudo mkdir -p /etc/containerd/certs.d/" + key);
            scriptLines.push("cat <<EOF | sudo tee /etc/containerd/certs.d/" + key + "/hosts.toml >/dev/null");
            scriptLines.push('server = "' + m.server + '"');
            scriptLines.push("");
            scriptLines.push('[host."' + m.endpoint + '"]');
            scriptLines.push('  capabilities = ["pull", "resolve"]');
            if (m.overridePath) {
              scriptLines.push("  override_path = true");
            }
            scriptLines.push('  [host."' + m.endpoint + '".header]');
            scriptLines.push('    authorization = ["Basic \${BASIC_TOKEN}"]');
            scriptLines.push("EOF");
            scriptLines.push("");
          });
          scriptLines.push("sudo systemctl restart containerd");
          cfgContainerdScript.textContent = scriptLines.join("\\n");
        }
      }

      let toastTimer = null;

      function showToast(message) {
        toastEl.textContent = message;
        toastEl.classList.add("show");
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          toastEl.classList.remove("show");
        }, 1800);
      }

      async function copyText(text, triggerBtn) {
        if (!text) return;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
          }
          showToast("已复制到剪贴板");
          if (triggerBtn && triggerBtn.classList.contains("icon-btn")) {
            const original = triggerBtn.textContent;
            triggerBtn.classList.add("copied");
            triggerBtn.textContent = "已复制";
            setTimeout(() => {
              triggerBtn.classList.remove("copied");
              triggerBtn.textContent = original;
            }, 1400);
          }
        } catch {
          showToast("复制失败，请手动选中复制");
        }
      }

      function stripQuotes(token) {
        if (
          (token.startsWith('"') && token.endsWith('"')) ||
          (token.startsWith("'") && token.endsWith("'"))
        ) {
          return token.slice(1, -1);
        }
        return token;
      }

      function parseInput(raw) {
        const trimmed = raw.trim();
        if (!trimmed) return { empty: true };

        // 支持粘贴多行或带前缀的 pull 命令，如 docker pull --platform linux/amd64 ghcr.io/foo/bar:1
        const normalized = trimmed.replace(/^\\$\\s+/, "").replace(/\\\\\\r?\\n/g, " ");
        const tokens = normalized.split(/\\s+/).filter(Boolean).map(stripQuotes);

        let idx = 0;
        const first = tokens[0] ? tokens[0].toLowerCase() : "";
        if (first === "sudo" && tokens.length > 1) {
          idx += 1;
        }

        const cliToken = tokens[idx] ? tokens[idx].toLowerCase() : "";
        if (["docker", "podman", "nerdctl", "crictl"].includes(cliToken)) {
          idx += 1;
          if (tokens[idx] && tokens[idx].toLowerCase() === "image") {
            idx += 1;
          }
          if (tokens[idx] && tokens[idx].toLowerCase() === "pull") {
            idx += 1;
          }
        } else if (cliToken === "pull") {
          idx += 1;
        }

        const flags = [];
        let imageToken = "";
        const flagsWithValue = new Set(["--platform", "-a"]);

        while (idx < tokens.length) {
          const tok = tokens[idx];
          if (tok.startsWith("-")) {
            flags.push(tok);
            if (flagsWithValue.has(tok) && idx + 1 < tokens.length && !tokens[idx + 1].startsWith("-")) {
              flags.push(tokens[idx + 1]);
              idx += 2;
              continue;
            }
            idx += 1;
          } else {
            imageToken = tok;
            break;
          }
        }

        if (!imageToken) {
          return { error: "未识别到镜像名称，请输入如 nginx:alpine 或 ghcr.io/owner/repo:tag。" };
        }

        // 去除可能误粘贴的协议头
        let cleanRef = imageToken.replace(/^https?:\\/\\//i, "").replace(/^\\/+/, "");
        if (!cleanRef || /\\s/.test(cleanRef)) {
          return { error: "镜像格式无效，请检查输入。" };
        }

        // 拆分第一段以识别是否包含域名或已带当前代理域名
        const slashIdx = cleanRef.indexOf("/");
        let firstSeg = slashIdx === -1 ? "" : cleanRef.slice(0, slashIdx);
        let restPath = slashIdx === -1 ? cleanRef : cleanRef.slice(slashIdx + 1);

        // 如果用户粘贴的已经是当前代理域名的镜像，先剥离代理域名再重新标准化
        if (firstSeg && firstSeg.toLowerCase() === CONFIG.host.toLowerCase()) {
          cleanRef = restPath;
          const nextSlash = cleanRef.indexOf("/");
          firstSeg = nextSlash === -1 ? "" : cleanRef.slice(0, nextSlash);
          restPath = nextSlash === -1 ? cleanRef : cleanRef.slice(nextSlash + 1);
        }

        let registry = UPSTREAM_REGISTRIES["docker.io"];
        let repoAndTag = cleanRef;

        if (firstSeg) {
          const lowerFirst = firstSeg.toLowerCase();
          if (UPSTREAM_REGISTRIES[lowerFirst]) {
            registry = UPSTREAM_REGISTRIES[lowerFirst];
            repoAndTag = restPath;
          } else if (SHORT_PREFIX_ALIASES[lowerFirst] && restPath.includes("/")) {
            // 仅当后续还有路径段（或 k8s 镜像）时视为简短前缀
            registry = SHORT_PREFIX_ALIASES[lowerFirst];
            repoAndTag = restPath;
          } else if (lowerFirst === "k8s" && restPath) {
            registry = SHORT_PREFIX_ALIASES.k8s;
            repoAndTag = restPath;
          } else if (
            firstSeg.includes(".") ||
            firstSeg.includes(":") ||
            lowerFirst === "localhost"
          ) {
            return {
              unsupported: true,
              host: firstSeg,
              error:
                "当前代理暂不支持上游仓库「" +
                firstSeg +
                "」。目前支持：Docker Hub (docker.io)、GHCR (ghcr.io)、GCR (gcr.io)、Quay (quay.io)、K8s (registry.k8s.io)。",
            };
          }
        }

        if (!repoAndTag) {
          return { error: "镜像路径不完整，请输入完整的仓库与镜像名。" };
        }

        // 针对 Docker Hub 去除冗余的 library/ 以保持输出更简洁（Worker 会自动补全）
        let normalizedRepoAndTag = repoAndTag;
        if (registry.isDockerHub && normalizedRepoAndTag.startsWith("library/")) {
          const stripped = normalizedRepoAndTag.slice("library/".length);
          if (!stripped.includes("/")) {
            normalizedRepoAndTag = stripped;
          }
        }

        // 构造原始规范引用（用于 docker tag 还原）
        const originalRef = registry.isDockerHub
          ? normalizedRepoAndTag
          : registry.origin + "/" + normalizedRepoAndTag;

        // 构造代理镜像引用
        let proxyRef;
        if (CONFIG.mode === "dedicated") {
          proxyRef = CONFIG.host + "/" + normalizedRepoAndTag;
        } else if (state.style === "full") {
          proxyRef = CONFIG.host + "/" + registry.fullPrefix + "/" + normalizedRepoAndTag;
        } else {
          proxyRef = registry.shortPrefix
            ? CONFIG.host + "/" + registry.shortPrefix + "/" + normalizedRepoAndTag
            : CONFIG.host + "/" + normalizedRepoAndTag;
        }

        return {
          registry,
          flags,
          originalRef,
          proxyRef,
        };
      }

      function render() {
        const raw = inputEl.value;
        clearBtn.classList.toggle("visible", raw.length > 0);

        // 同步更新快速开始中的 CLI 命令
        cmdLogin.textContent = state.cli + " login " + CONFIG.host;
        cmdSample.textContent = state.cli + " pull " + CONFIG.host + "/nginx:alpine";

        const parsed = parseInput(raw);

        if (parsed.empty) {
          detectedBadge.textContent = "等待输入镜像";
          detectedBadge.className = "badge neutral";
          noticeEl.className = "notice warn";
          noticeEl.textContent = "";
          resultsContainer.style.display = "none";
          emptyState.style.display = "block";
          return;
        }

        if (parsed.error) {
          detectedBadge.textContent = parsed.unsupported ? "不支持的上游" : "格式提示";
          detectedBadge.className = "badge warn";
          noticeEl.className = "notice warn visible";
          noticeEl.textContent = parsed.error;
          resultsContainer.style.display = "none";
          emptyState.style.display = "none";
          return;
        }

        noticeEl.className = "notice warn";
        noticeEl.textContent = "";
        emptyState.style.display = "none";
        resultsContainer.style.display = "flex";

        detectedBadge.textContent =
          "已识别：" + parsed.registry.name + " (" + parsed.registry.origin + ")";
        detectedBadge.className = "badge";

        const flagStr = parsed.flags.length ? " " + parsed.flags.join(" ") : "";
        const pullCmd = state.cli + " pull" + flagStr + " " + parsed.proxyRef;
        const retagCmd =
          pullCmd +
          " && \\\\\\n" +
          state.cli +
          " tag " +
          parsed.proxyRef +
          " " +
          parsed.originalRef +
          " && \\\\\\n" +
          state.cli +
          " rmi " +
          parsed.proxyRef;

        outPull.textContent = pullCmd;
        outRetag.textContent = retagCmd;
        outRef.textContent = parsed.proxyRef;
      }

      inputEl.addEventListener("input", render);

      clearBtn.addEventListener("click", () => {
        inputEl.value = "";
        inputEl.focus();
        render();
      });

      pasteBtn.addEventListener("click", async () => {
        try {
          if (navigator.clipboard && navigator.clipboard.readText) {
            const text = await navigator.clipboard.readText();
            if (text) {
              inputEl.value = text.trim();
              render();
              showToast("已粘贴剪贴板内容");
              return;
            }
          }
          inputEl.focus();
          showToast("请使用快捷键粘贴");
        } catch {
          inputEl.focus();
          showToast("请使用快捷键粘贴");
        }
      });

      const VALID_PAGES = new Set(["home", "config", "registries"]);

      function switchPage(pageId, updateHash) {
        const target = VALID_PAGES.has(pageId) ? pageId : "home";
        document.querySelectorAll("[data-nav]").forEach((btn) => {
          const active = btn.getAttribute("data-nav") === target;
          btn.classList.toggle("active", active);
          if (active) {
            btn.setAttribute("aria-current", "page");
          } else {
            btn.removeAttribute("aria-current");
          }
        });
        document.querySelectorAll("[data-page]").forEach((view) => {
          view.classList.toggle("active", view.getAttribute("data-page") === target);
        });
        if (updateHash) {
          const nextHash = "#" + target;
          if (window.location.hash !== nextHash) {
            history.replaceState(null, "", nextHash);
          }
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
      }

      document.querySelectorAll("[data-nav]").forEach((btn) => {
        btn.addEventListener("click", () => {
          switchPage(btn.getAttribute("data-nav") || "home", true);
        });
      });

      window.addEventListener("hashchange", () => {
        const hashPage = window.location.hash.replace(/^#/, "");
        if (VALID_PAGES.has(hashPage)) {
          switchPage(hashPage, false);
        }
      });

      document.querySelectorAll("[data-example]").forEach((btn) => {
        btn.addEventListener("click", () => {
          inputEl.value = btn.getAttribute("data-example") || "";
          render();
          switchPage("home", true);
          inputEl.focus();
        });
      });

      document.querySelectorAll("[data-style]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.style = btn.getAttribute("data-style") || "short";
          document.querySelectorAll("[data-style]").forEach((b) => {
            b.classList.toggle("active", b === btn);
          });
          render();
        });
      });

      document.querySelectorAll("[data-cli]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.cli = btn.getAttribute("data-cli") || "docker";
          document.querySelectorAll("[data-cli]").forEach((b) => {
            b.classList.toggle("active", b === btn);
          });
          render();
        });
      });

      document.querySelectorAll("[data-copy-target]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetId = btn.getAttribute("data-copy-target");
          const targetEl = targetId ? document.getElementById(targetId) : null;
          if (targetEl) {
            copyText(targetEl.textContent || "", btn);
          }
        });
      });

      document.querySelectorAll("[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const tabId = btn.getAttribute("data-tab");
          document.querySelectorAll("[data-tab]").forEach((b) => {
            const active = b === btn;
            b.classList.toggle("active", active);
            b.setAttribute("aria-selected", active ? "true" : "false");
          });
          document.querySelectorAll("[data-panel]").forEach((panel) => {
            panel.classList.toggle("active", panel.getAttribute("data-panel") === tabId);
          });
        });
      });

      document.querySelectorAll("[data-mirror]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedMirror = btn.getAttribute("data-mirror") || "docker.io";
          document.querySelectorAll("[data-mirror]").forEach((b) => {
            b.classList.toggle("active", b === btn);
          });
          renderGlobalConfigs();
        });
      });

      if (cfgAuthUser) cfgAuthUser.addEventListener("input", renderGlobalConfigs);
      if (cfgAuthPass) cfgAuthPass.addEventListener("input", renderGlobalConfigs);

      render();
      renderGlobalConfigs();
      const initialHash = window.location.hash.replace(/^#/, "");
      if (VALID_PAGES.has(initialHash)) {
        switchPage(initialHash, false);
      }
    })();
  </script>
</body>
</html>`;
}
