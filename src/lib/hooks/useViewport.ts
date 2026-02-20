'use client';

import { useState, useEffect, useCallback } from 'react';

interface ViewportInfo {
  width: number;
  height: number;
  isMobile: boolean;
  isLandscape: boolean;
  isMobileLandscape: boolean;
}

const SERVER_DEFAULT: ViewportInfo = {
  width: 1024,
  height: 768,
  isMobile: false,
  isLandscape: true,
  isMobileLandscape: false,
};

export function useViewport(): ViewportInfo {
  const [info, setInfo] = useState<ViewportInfo>(SERVER_DEFAULT);

  const update = useCallback(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isMobile = Math.min(w, h) < 768;
    const isLandscape = w > h;
    setInfo({
      width: w,
      height: h,
      isMobile,
      isLandscape,
      isMobileLandscape: isMobile && isLandscape,
    });
  }, []);

  useEffect(() => {
    update();
    window.addEventListener('resize', update);
    const orientHandler = () => setTimeout(update, 150);
    window.addEventListener('orientationchange', orientHandler);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', orientHandler);
    };
  }, [update]);

  return info;
}
