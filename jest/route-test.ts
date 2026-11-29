import type { QueryClient } from "@tanstack/react-query";

import { preloadRoutes, resetRouteMocks, setRouteQueryClient } from "@test/route-mocks";

export const APP_DIR = "./src/app";

interface RouteTestOptions {
  /** Builds each test's route query client; without it, DataProvider falls back to a plain QueryClient. */
  client?: () => QueryClient;
}

/** Registers the hooks every renderRouter(APP_DIR) suite needs: preload the routes, then reset the route mocks. */
export function setupRouteTest({ client }: RouteTestOptions = {}) {
  beforeAll(() => preloadRoutes(APP_DIR));

  if (client) beforeEach(() => setRouteQueryClient(client()));

  afterEach(resetRouteMocks);
}
