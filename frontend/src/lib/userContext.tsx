// React context that exposes the logged-in user's profile + school.
//
// Provide it once at the app shell level (after auth). Any screen or layout can
// then read the user's real name/grade/school instead of hard-coded placeholders
// (e.g. "Amina · Grade 9"). It calls `/me` on mount and exposes `refresh()` so a
// screen can re-fetch after an update if ever needed.

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { fetchMe, type MeResult } from "./auth";

type UserData = {
  user: MeResult["user"] | null;
  profile: MeResult["profile"] | null;
  school: MeResult["school"] | null;
};

interface UserContextValue extends UserData {
  loading: boolean;
  refresh: () => Promise<void>;
}

const UserContext = createContext<UserContextValue>({
  user: null,
  profile: null,
  school: null,
  loading: true,
  refresh: async () => {},
});

export function UserProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<UserData>({
    user: null,
    profile: null,
    school: null,
  });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const me = await fetchMe();
      setData({ user: me.user, profile: me.profile, school: me.school });
    } catch {
      // Leave existing data untouched. Auth-level failures (suspended/unauthed)
      // are handled by App's global flow and surface through other channels.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <UserContext.Provider value={{ ...data, loading, refresh }}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  return useContext(UserContext);
}