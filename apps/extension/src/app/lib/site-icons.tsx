import { createContext, useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import { iconsQ, settingsQ, statusQ } from './queries';

const NONE: Record<string, string> = {};
const Icons = createContext(NONE);

/** One lookup table for every tile on the screen, so rows do not each subscribe to a query. */
export function SiteIcons({ children }: { children: React.ReactNode }) {
  const open = useQuery(statusQ).data?.status === 'unlocked';
  const on = useQuery(settingsQ).data?.siteIcons === true;
  const { data } = useQuery({ ...iconsQ, enabled: open && on });
  return <Icons value={(open && on && data) || NONE}>{children}</Icons>;
}

export function useSiteIcon(hosts: string[] | undefined): string | undefined {
  const icons = useContext(Icons);
  const host = hosts?.find((h) => icons[h]);
  return host && icons[host];
}
