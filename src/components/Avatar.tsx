import React from 'react';
import { User } from 'lucide-react';
import { cn } from '../lib/utils';

interface AvatarProps {
  src?: string | null;
  alt?: string;
  className?: string;
  iconClassName?: string;
}

export function Avatar({ src, alt = "Avatar", className, iconClassName }: AvatarProps) {
  const [error, setError] = React.useState(false);

  // If there's no src or an error occurred while loading, show the fallback
  if (!src || error) {
    return (
      <div 
        className={cn(
          "flex items-center justify-center bg-border overflow-hidden shrink-0", 
          className
        )}
      >
        <User 
          className={cn("text-muted-foreground", iconClassName || "w-1/2 h-1/2")} 
          strokeWidth={1.5}
        />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={cn("object-cover shrink-0", className)}
      referrerPolicy="no-referrer"
      onError={() => setError(true)}
    />
  );
}
