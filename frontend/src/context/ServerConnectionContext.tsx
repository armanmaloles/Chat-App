import { useState, useEffect, useCallback } from "react";
import type { ReactNode } from "react";
import { getHealth } from "../lib/api";
import { ServerConnectionContext } from "./ServerConnectionContextValue";

const SERVER_PING_INTERVAL_MS = Number(
  import.meta.env.VITE_SERVER_PING_INTERVAL_MS ?? 5 * 60 * 1000,
);

export function ServerConnectionProvider({ children }: { children: ReactNode }) {
  const [isServerReachable, setIsServerReachable] = useState<boolean | null>(null);

  const checkConnection = useCallback(async () => {
    try {
      await getHealth();
      setIsServerReachable(true);
    } catch {
      setIsServerReachable(false);
    }
  }, []);

  useEffect(() => {
    // Schedule the initial check in a microtask so any state updates
    // don't run synchronously inside the effect (avoids cascading renders)
    Promise.resolve().then(() => {
      void checkConnection();
    });

    const intervalId = window.setInterval(() => {
      void checkConnection();
    }, SERVER_PING_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [checkConnection]);

  return (
    <ServerConnectionContext.Provider value={{ isServerReachable, checkConnection }}>
      {children}
    </ServerConnectionContext.Provider>
  );
}

