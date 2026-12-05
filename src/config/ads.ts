export interface AdUnitConfig {
  id: string;
  slotId: string;
  label: string;
  dimensionsLabel: string;
}

/**
 * Configure your Ad Network (Google AdSense, Adsterra, Monetag, or custom sponsor) here.
 * Set `adsenseClientId` (e.g. "ca-pub-1234567890123456") and slot IDs when your domain is approved,
 * and include the AdSense script tag in index.html.
 */
export const ADS_CONFIG = {
  adsenseClientId: '',
  units: {
    topLeaderboard: {
      id: 'top-leaderboard',
      slotId: '',
      label: 'Advertisement',
      dimensionsLabel: '728 × 90',
    },
    sidebarRectangle: {
      id: 'sidebar-rectangle',
      slotId: '',
      label: 'Advertisement',
      dimensionsLabel: '300 × 250',
    },
    bottomLeaderboard: {
      id: 'bottom-leaderboard',
      slotId: '',
      label: 'Advertisement',
      dimensionsLabel: '728 × 90',
    },
  },
} as const;
