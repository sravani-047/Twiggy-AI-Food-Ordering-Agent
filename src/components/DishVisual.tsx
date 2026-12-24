import { useState } from 'react';
import { Utensils } from 'lucide-react';

interface DishVisualProps {
  src: string;
  alt: string;
  className?: string;
}

export function DishVisual({ src, alt, className = 'w-full h-full object-cover' }: DishVisualProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F5F5F4] to-[#E7E5E4] text-[#78716C] ${className}`}
        role="img"
        aria-label={alt}
      >
        <Utensils className="w-6 h-6 mb-1 opacity-70" />
        <span className="text-[11px] font-medium px-2 text-center line-clamp-1">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
