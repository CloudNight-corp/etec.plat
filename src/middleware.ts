import { jwtVerify } from 'jose';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const SESSION_COOKIE_NAME = 'etec_session';

function getJwtSecret(): Uint8Array {
  const secret =
    process.env.JWT_SECRET || 'etecspace-dev-secret-key-2026-almaty';
  return new TextEncoder().encode(secret);
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-etec-pathname', pathname);

  // Stage 3.2 #2: Server-side enforcement of mandatory temporary password change across ALL pages & APIs
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, getJwtSecret());
      if (payload.mcp === true) {
        const isAllowedApi =
          pathname === '/api/auth/change-password' ||
          pathname === '/api/auth/logout' ||
          pathname === '/api/auth/me';
        const isAllowedPage =
          pathname === '/change-password' ||
          pathname === '/login' ||
          pathname.startsWith('/verify/');

        if (pathname.startsWith('/api/')) {
          if (!isAllowedApi) {
            return NextResponse.json(
              {
                error: 'Сначала необходимо сменить временный пароль.',
                code: 'MUST_CHANGE_PASSWORD',
              },
              { status: 403 }
            );
          }
        } else if (!isAllowedPage) {
          const url = request.nextUrl.clone();
          url.pathname = '/change-password';
          url.search = '';
          return NextResponse.redirect(url);
        }
      }
    } catch {
      // Invalid/expired JWT handled by page/API auth layer
    }
  }

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
