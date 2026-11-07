import { useCallback, useEffect, useRef, useState } from 'react';
import { getActivity } from '../api/backend';

/**
 * Loads the signed-in user's activity from the backend (the SQL transactions
 * table). Exposed through DashboardLayout so any page that completes a trade
 * can call refreshActivity() and the dashboard feed updates immediately.
 */
export default function useActivity(email) {
  const [activity, setActivity] = useState([]);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    if (!email) {
      setActivity([]);
      return;
    }
    try {
      const rows = await getActivity(25);
      if (mountedRef.current) setActivity(rows);
    } catch {
      /* keep the previous list; the feed is not critical to the page */
    }
  }, [email]);

  useEffect(() => {
    mountedRef.current = true;
    load();
    return () => {
      mountedRef.current = false;
    };
  }, [load]);

  return { activity, refreshActivity: load };
}
