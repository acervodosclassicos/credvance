import React from 'react';

interface BrandLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ variant = 'dark', size = 'md' }) => {
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-lg';
  const markSize =
    size === 'lg' ? 'h-8 w-8 text-sm' : size === 'sm' ? 'h-6 w-6 text-xs' : 'h-7 w-7 text-xs';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <span
        className={`inline-flex items-center justify-center rounded-md bg-[#FFD400] text-[#080808] font-display font-extrabold tracking-tighter ${markSize}`}
        aria-hidden="true"
      >
        CV
      </span>
      <span className={`font-display font-extrabold tracking-tight whitespace-nowrap ${textSize}`}>
        <span className={variant === 'dark' ? 'text-white' : 'text-[#080808]'}>CRED</span>
        <span className="text-[#FFD400]">VANCE</span>
      </span>
    </span>
  );
};
