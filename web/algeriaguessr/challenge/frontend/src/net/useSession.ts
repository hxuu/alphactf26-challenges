import { useCallback, useEffect, useState } from "react";
import { getMe, type MeResponse } from "./auth";

export function useSession() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const next = await getMe();
      setMe(next);
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the server");
      setMe(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { me, loading, error, refresh, setMe };
}
