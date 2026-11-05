import React from 'react';
import { User } from 'lucide-react';
import { cn } from '../lib/utils';
import { mediaSrc } from '../lib/platform';

interface AvatarProps {
  src?: string | null;
  alt?: string;
  className?: string;
  iconClassName?: string;
  priority?: boolean;
}

export function Avatar({ src, alt = "Avatar", className, iconClassName, priority = false }: AvatarProps) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);

  // Associate a failure with the URL that failed. A newly saved avatar gets a fresh
  // load attempt instead of inheriting a transient error from the previous image.
  if (!src || failedSrc === src) {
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
      src={mediaSrc(src)}
      alt={alt}
      className={cn("object-cover shrink-0", className)}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : undefined}
      fetchPriority={priority ? 'high' : undefined}
      onError={() => setFailedSrc(src)}
    />
  );
}
