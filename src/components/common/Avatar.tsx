import React, { useEffect, useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  initials: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  dotColor?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-8 h-8 text-[12px]',
  md: 'w-9 h-9 text-[13px]',
  lg: 'w-11 h-11 text-[14px]',
  xl: 'w-14 h-14 text-[16px]',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  initials,
  size = 'md',
  className = '',
  dotColor,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  return (
    <div className={`relative shrink-0 inline-flex ${SIZE_CLASSES[size]} ${className}`}>
      {src && !imgFailed ? (
        <img
          src={src}
          alt={name}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full rounded-full object-cover object-top ring-1 ring-outline-variant/25"
        />
      ) : (
        <div className="w-full h-full rounded-full bg-secondary/15 text-secondary font-semibold flex items-center justify-center border border-secondary/20 select-none">
          {initials}
        </div>
      )}
      {dotColor && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-surface-container-lowest ${dotColor}`}
        />
      )}
    </div>
  );
};
