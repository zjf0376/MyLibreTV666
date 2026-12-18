import { sha256 } from './js/sha256.js';

/**
 * Vercel Routing Middleware
 * 只给 HTML 页面注入 PASSWORD 哈希，静态资源直接放行。
 *
 * 之前版本把原响应的全部 header（含 content-encoding / content-length / etag）
 * 原样透传给重新构造的 Response，而 body 已经被 fetch 解压/改写，
 * 浏览器会按旧的编码和长度解析，导致页面乱码、截断、样式错乱。
 */
export default async function middleware(request) {
  const url = new URL(request.url);
  const pathname = url.pathname;

  const isHtmlPage =
    pathname === '/' ||
    pathname.endsWith('.html') ||
    pathname.startsWith('/player.html/') ||
    /^\/s=/.test(pathname);

  // 静态资源 / API：不处理，交给 Vercel 正常路由
  if (!isHtmlPage) {
    return;
  }

  // 同源子请求，Vercel 平台会避免中间件递归。
  // 明确要求未压缩响应，避免 body 与 content-encoding 不一致。
  let response;
  try {
    response = await fetch(new URL(pathname + url.search, url.origin), {
      headers: { 'accept-encoding': 'identity' },
      redirect: 'manual',
    });
  } catch (e) {
    return;
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !contentType.includes('text/html')) {
    // 不返回 fetch 结果：它的 body 已解压但 header 仍可能带压缩标记
    return;
  }

  const originalHtml = await response.text();

  const password = process.env.PASSWORD || '';
  let passwordHash = '';
  if (password) {
    passwordHash = await sha256(password);
  }

  const modifiedHtml = originalHtml.replace(
    'window.__ENV__.PASSWORD = "{{PASSWORD}}";',
    `window.__ENV__.PASSWORD = "${passwordHash}"; // SHA-256 hash`
  );

  // 只保留安全、与新 body 一致的 header
  const headers = new Headers();
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-store');

  return new Response(modifiedHtml, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export const config = {
  matcher: [
    '/',
    '/((?!api|_next/static|_vercel|favicon\\.ico|image/|css/|js/|libs/|manifest\\.json|service-worker\\.js|robots\\.txt).*)',
  ],
};
