import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

import { START_SESSION_QUERY } from "../src/lib/start-session-query";

it("opens the session the API names on this visit, never the one from the last visit", async () => {
  const client = new QueryClient();
  const sessions = ["finished", "new"];
  const visit = () =>
    new QueryObserver(client, {
      queryKey: ["training-session", "u1", "e1"],
      queryFn: async () => ({ id: sessions.shift() }),
      ...START_SESSION_QUERY,
    });

  const first = visit();
  const leave = first.subscribe(() => {});
  await vi.waitFor(() => expect(first.getCurrentResult().data).toEqual({ id: "finished" }));
  leave();
  // The page is gone; the cache lets go of it on the next tick.
  await vi.waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0));

  const second = visit();
  const leaveAgain = second.subscribe(() => {});
  expect(second.getCurrentResult().data).toBeUndefined();
  await vi.waitFor(() => expect(second.getCurrentResult().data).toEqual({ id: "new" }));
  leaveAgain();
});
