import { ApolloClient, InMemoryCache, createHttpLink, from } from '@apollo/client/core';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { setContext } from '@apollo/client/link/context';
import { ErrorLink } from '@apollo/client/link/error';
import { CLIENT_HEADERS, GRAPHQL_URL } from '../../../lib/constants';
import { storage } from '../../../lib/storage';
import { tokenManager } from '../../../lib/token-manager';

const authLink = setContext(async (_, { headers }) => {
  const token = await tokenManager.getValidToken();
  return {
    headers: {
      ...headers,
      // Lets the server tell the app's own changes apart (no push about them).
      ...CLIENT_HEADERS,
      ...(token ? { Authorization: `JWT ${token}` } : {}),
    },
  };
});

/** Called on a 401 after storage is cleared, with the session token it held (for the push DELETE). */
let onUnauthenticated: ((staleToken: string | null) => void) | null = null;

export function setUnauthenticatedHandler(fn: (staleToken: string | null) => void) {
  onUnauthenticated = fn;
}

function isAuthError(error: unknown): boolean {
  if (CombinedGraphQLErrors.is(error)) {
    return error.errors.some(
      (e) =>
        e.extensions?.code === 'UNAUTHENTICATED' ||
        (typeof e.message === 'string' &&
          e.message.toLowerCase().includes('not authorized')),
    );
  }
  if (error instanceof Error && 'statusCode' in error) {
    return (error as Error & { statusCode: number }).statusCode === 401;
  }
  return false;
}

const errorLink = new ErrorLink(({ error }) => {
  if (isAuthError(error)) {
    // Read the token before clearing it: sign-out still uses it to remove this phone's
    // push token on the server (best effort, it may already be rejected).
    void (async () => {
      const staleToken = await storage.getToken().catch(() => null);
      await storage.clear().catch(() => {});
      onUnauthenticated?.(staleToken);
    })();
  }
});

const httpLink = createHttpLink({ uri: GRAPHQL_URL });

export const apolloClient = new ApolloClient({
  link: from([errorLink, authLink, httpLink]),
  cache: new InMemoryCache(),
  defaultOptions: {
    watchQuery: { errorPolicy: 'all' },
    query: { errorPolicy: 'all' },
  },
});
