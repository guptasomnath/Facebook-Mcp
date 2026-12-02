/** Facebook Login (OAuth) calls. */
import { env } from '../config/env.js';
import { graphGet } from './graphClient.js';

export const OAUTH_REDIRECT_URI = `${env.PUBLIC_BASE_URL}/auth/facebook/callback`;

interface TokenResponse {
  access_token: string;
  token_type?: string;
  /** Seconds until expiry (missing for some never-expiring tokens). */
  expires_in?: number;
}

/** URL of the Facebook login dialog the admin is sent to. */
export function buildLoginUrl(state: string): string {
  const url = new URL(`https://www.facebook.com/${env.FB_GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set('client_id', env.FB_APP_ID);
  url.searchParams.set('redirect_uri', OAUTH_REDIRECT_URI);
  url.searchParams.set('state', state);
  url.searchParams.set('response_type', 'code');

  if (env.FB_LOGIN_CONFIG_ID) {
    // Facebook Login for Business: permissions come from the configuration.
    url.searchParams.set('config_id', env.FB_LOGIN_CONFIG_ID);
  } else {
    url.searchParams.set('scope', env.FB_SCOPES.join(','));
  }
  return url.toString();
}

/** Step 1: the `code` from the redirect → short-lived user token (~1-2 hours). */
export function exchangeCodeForUserToken(code: string): Promise<TokenResponse> {
  return graphGet<TokenResponse>('oauth/access_token', {
    params: {
      client_id: env.FB_APP_ID,
      client_secret: env.FB_APP_SECRET,
      redirect_uri: OAUTH_REDIRECT_URI,
      code,
    },
  });
}

/** Step 2: short-lived token → long-lived user token (~60 days). */
export function exchangeForLongLivedToken(shortLivedToken: string): Promise<TokenResponse> {
  return graphGet<TokenResponse>('oauth/access_token', {
    params: {
      grant_type: 'fb_exchange_token',
      client_id: env.FB_APP_ID,
      client_secret: env.FB_APP_SECRET,
      fb_exchange_token: shortLivedToken,
    },
  });
}

export function getMe(userToken: string): Promise<{ id: string; name: string }> {
  return graphGet('me', { accessToken: userToken, params: { fields: 'id,name' } });
}

/** Permissions the user actually granted (they can untick some in the dialog). */
export async function getGrantedScopes(userToken: string): Promise<string[]> {
  const response = await graphGet<{ data: { permission: string; status: string }[] }>(
    'me/permissions',
    { accessToken: userToken },
  );
  return response.data.filter((p) => p.status === 'granted').map((p) => p.permission);
}
