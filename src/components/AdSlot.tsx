import { useEffect, useRef } from 'react';
import { ADS_CONFIG } from '../config/ads';
import type { Language } from '../types/mail';

export type AdPlacement = 'topLeaderboard' | 'sidebarRectangle' | 'bottomLeaderboard';

interface AdSlotProps {
  placement: AdPlacement;
  lang: Language;
}

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

export function AdSlot({ placement, lang }: AdSlotProps) {
  const unit = ADS_CONFIG.units[placement];
  const hasLiveAdSense = Boolean(ADS_CONFIG.adsenseClientId && unit.slotId);
  const pushedRef = useRef(false);

  useEffect(() => {
    if (!hasLiveAdSense || pushedRef.current) return;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
      pushedRef.current = true;
    } catch {
      // Ad blocker or script not loaded yet
    }
  }, [hasLiveAdSense]);

  if (!hasLiveAdSense) {
    return null;
  }

  const isRectangle = placement === 'sidebarRectangle';

  return (
    <aside
      aria-label={unit.label}
      className={`bg-white border border-slate-200 rounded-xl flex flex-col items-center justify-center overflow-hidden ${
        isRectangle ? 'p-3 min-h-[282px]' : 'px-4 py-3 min-h-[114px]'
      }`}
    >
      <span className="text-[11px] text-slate-400 tracking-wide mb-1.5 select-none">
        {lang === 'bn' ? 'বিজ্ঞাপন' : unit.label}
      </span>

      <ins
        className="adsbygoogle block w-full"
        style={{ display: 'block', minHeight: isRectangle ? '250px' : '90px' }}
        data-ad-client={ADS_CONFIG.adsenseClientId}
        data-ad-slot={unit.slotId}
        data-ad-format={isRectangle ? 'rectangle' : 'horizontal'}
        data-full-width-responsive="true"
      />
    </aside>
  );
}
