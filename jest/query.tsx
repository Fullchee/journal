// Query providers for tests that render a component or hook outside the router.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";
import type { ReactElement, ReactNode } from "react";

import { CelebrationProvider } from "@/components/celebration";
import { createQueryClient } from "@/lib/data/query-client";

/** A plain client whose queries fail at once, for tests of a screen's error state. */
export const noRetryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

interface QueryOptions {
  /** Defaults to the app's client, so captures replay as they do on a device. */
  client?: QueryClient;
  /** Adds a CelebrationProvider, which a check needs to celebrate a Streak. */
  celebrate?: boolean;
}

/** A renderHook wrapper that provides the query client. */
export function queryWrapper({
  client = createQueryClient(),
  celebrate = false,
}: QueryOptions = {}) {
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        {celebrate ? <CelebrationProvider>{children}</CelebrationProvider> : children}
      </QueryClientProvider>
    );
  };
}

/** Renders `ui` under a query client and returns that client, for tests that seed or read its cache. */
export async function renderWithQuery(
  ui: ReactElement,
  { client = createQueryClient() }: Pick<QueryOptions, "client"> = {},
) {
  const rendered = await render(ui, { wrapper: queryWrapper({ client }) });

  return { ...rendered, client };
}
