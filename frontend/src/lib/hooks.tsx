import { createContext, useCallback, useContext, useEffect, useRef, useState, type DependencyList, type ReactNode } from "react";
import { api } from "./api";
import { useAuth } from "./auth";

export function useAsync<T>(fn: () => Promise<T>, deps: DependencyList) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    fnRef
      .current()
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  return { data, error, loading, reload: useCallback(() => setTick((t) => t + 1), []), setData };
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

// Saved ids for the signed-in user, so every card can show Save / Saved without extra calls.
type SavedState = { ids: Set<string>; toggle: (id: string) => Promise<void>; error: string | null };
const SavedCtx = createContext<SavedState>({ ids: new Set(), toggle: async () => {}, error: null });

export function SavedProvider({ children }: { children: ReactNode }) {
  const { me, refresh } = useAuth();
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) {
      setIds(new Set());
      return;
    }
    api
      .saved()
      .then((r) => setIds(new Set(r.results.map((s) => s.article.arxiv_id))))
      .catch(() => setIds(new Set()));
  }, [me?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = useCallback(
    async (id: string) => {
      setError(null);
      const was = ids.has(id);
      setIds((s) => {
        const n = new Set(s);
        if (was) n.delete(id);
        else n.add(id);
        return n;
      });
      try {
        await (was ? api.unsave(id) : api.save(id));
        void refresh();
      } catch (e) {
        setError((e as Error).message);
        setIds((s) => {
          const n = new Set(s);
          if (was) n.add(id);
          else n.delete(id);
          return n;
        });
      }
    },
    [ids, refresh],
  );

  return <SavedCtx.Provider value={{ ids, toggle, error }}>{children}</SavedCtx.Provider>;
}

export const useSaved = () => useContext(SavedCtx);

export function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: feature degrades to "no last visit" */
  }
}
