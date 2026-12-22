import { useQuery } from '@tanstack/react-query';
import { settingsQ } from './queries';
import { isPopup } from './surface';

/** List and item side by side in the popup, if the user chose that. */
export const useTwoPane = () => !!useQuery(settingsQ).data?.twoPane && isPopup;
