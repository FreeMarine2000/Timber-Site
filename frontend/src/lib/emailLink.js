'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Read uid and token from an emailed link once, then take them out of the
 * address bar, so they stay out of browser history and of the Referer header
 * sent to any page this one links to.
 */
export function useEmailLink() {
  const params = useSearchParams();
  const [link] = useState(() => ({ uid: params.get('uid') || '', token: params.get('token') || '' }));
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  return link.uid && link.token ? link : null;
}
