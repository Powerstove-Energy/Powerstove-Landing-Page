import { NextResponse, type NextRequest } from 'next/server';
import { exchangeRefreshToken } from '@/lib/api/server-api-client';
import { ACCESS_COOKIE_OPTIONS, AUTH_COOKIE } from '@/lib/auth/auth-cookies';

const PROTECTED_PREFIXES = ['/agent/dashboard', '/agent/customers', '/agent/stock', '/auditor'];

/**
 * Fast cookie-presence redirect only — NOT the security boundary. The authoritative
 * check is requireAgent() in app/agent/(dashboard)/layout.tsx, which re-validates the
 * token against the backend on every request.
 *
 * When the access cookie has expired but the refresh cookie is still present, a new
 * access token is minted here and set on both the forwarded request and the response,
 * so pages and Server Functions (POSTs to these same routes) keep working past the
 * 15-minute access lifetime.
 *
 * Named `proxy` (not `middleware`) — this Next.js version renamed the convention;
 * confirmed against the reference admin-dashboard app on the same Next major.
 */
export async function proxy(request: NextRequest) {
  // The move to the ERP (Powerstove-ERP PLAN.md P6.6). Once these are set, every
  // agent-portal link - bookmarks, the verification and reset emails already sent -
  // lands where agents and auditors now work. Read per request: Proxy runs on
  // the Node.js runtime, so changing the setting and restarting is enough.
  const moved = movedTo(request.nextUrl.pathname);
  if (moved) {
    return NextResponse.redirect(moved);
  }

  const isProtected = PROTECTED_PREFIXES.some((prefix) => request.nextUrl.pathname.startsWith(prefix));

  if (!isProtected || request.cookies.has(AUTH_COOKIE.access)) {
    return NextResponse.next();
  }

  const refreshToken = request.cookies.get(AUTH_COOKIE.refresh)?.value;
  const accessToken = refreshToken ? await exchangeRefreshToken(refreshToken) : null;

  if (!accessToken) {
    const loginUrl = new URL('/agent/login', request.url);
    loginUrl.searchParams.set('returnTo', request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  request.cookies.set(AUTH_COOKIE.access, accessToken);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.cookies.set(AUTH_COOKIE.access, accessToken, ACCESS_COOKIE_OPTIONS);
  return response;
}

function movedTo(pathname: string): string | null {
  const agents = process.env.AGENT_PORTAL_MOVED_TO; // e.g. https://field.powerstove.africa/login
  const auditors = process.env.AUDITOR_PORTAL_MOVED_TO; // e.g. https://erp.powerstove.africa/login
  if (agents && (pathname === '/agent' || pathname.startsWith('/agent/'))) return agents;
  if (auditors && (pathname === '/auditor' || pathname.startsWith('/auditor/'))) return auditors;
  return null;
}

export const config = {
  // Every agent-portal path, so the move above can catch the login, verification
  // and reset pages too. Only PROTECTED_PREFIXES get the session handling.
  matcher: ['/agent', '/agent/:path*', '/auditor', '/auditor/:path*'],
};
