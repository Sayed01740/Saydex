import React, { useState } from 'react';
import { Chain } from '../../types';

interface ChainIconProps {
  chain?: Partial<Chain> | null;
  icon?: string;
  name?: string;
  shortName?: string;
  chainId?: number;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export const ChainIcon: React.FC<ChainIconProps> = ({
  chain,
  icon,
  name,
  shortName,
  chainId,
  size = 'sm',
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);

  const finalIcon = icon || chain?.icon;
  const finalName = name || chain?.name || 'Chain';
  const finalShort = shortName || chain?.shortName || finalName.slice(0, 2);
  const finalId = chainId || chain?.id || 1;

  const sizeClasses = {
    xs: 'w-4 h-4 text-[11px]',
    sm: 'w-5 h-5 text-[11px]',
    md: 'w-6 h-6 text-xs',
    lg: 'w-8 h-8 text-sm',
    xl: 'w-10 h-10 text-base',
  };

  // Color generator for fallback initials
  const getChainBg = (id: number) => {
    const palette = [
      'bg-[#3B82F6]/20 text-[#3B82F6] border-[#3B82F6]/30',
      'bg-[#A855F7]/20 text-[#A855F7] border-[#A855F7]/30',
      'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
      'bg-amber-500/20 text-amber-400 border-amber-500/30',
      'bg-[#06B6D4]/20 text-[#06B6D4] border-[#06B6D4]/30',
      'bg-rose-500/20 text-rose-400 border-rose-500/30',
      'bg-[#6366F1]/20 text-[#6366F1] border-[#6366F1]/30',
    ];
    return palette[Math.abs(id) % palette.length];
  };

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 border border-[var(--border-app)] ${sizeClasses[size]} ${className}`}
      title={finalName}
    >
      {finalIcon && !imgError ? (
        <img
          src={finalIcon}
          alt={finalName}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover rounded-full"
          referrerPolicy="no-referrer"
          loading="lazy"
        />
      ) : (
        <div
          className={`w-full h-full flex items-center justify-center font-bold font-mono tracking-tighter ${getChainBg(
            finalId
          )}`}
        >
          {finalShort.charAt(0).toUpperCase()}
        </div>
      )}
    </div>
  );
};
