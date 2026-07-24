import React, { useRef, useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';

interface PostCarouselProps {
  children: React.ReactNode;
  className?: string;
}

export const PostCarousel: React.FC<PostCarouselProps> = ({ children, className }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [heights, setHeights] = useState<number[]>([]);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const { scrollLeft, clientWidth } = scrollRef.current;
      const scrollTo = direction === 'left' ? scrollLeft - clientWidth : scrollLeft + clientWidth;
      scrollRef.current.scrollTo({ left: scrollTo, behavior: 'smooth' });
    }
  };

  const handleScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, clientWidth } = scrollRef.current;
      const index = Math.round(scrollLeft / clientWidth);
      if (index !== activeIndex) {
        setActiveIndex(index);
      }
    }
  };

  useEffect(() => {
    const updateHeights = () => {
      const newHeights = itemRefs.current.map(ref => ref?.offsetHeight || 0);
      setHeights(newHeights);
    };

    // Use ResizeObserver to track height changes in children (like text expansion)
    const observers = itemRefs.current.map((ref, index) => {
      if (!ref) return null;
      const observer = new ResizeObserver(() => {
        updateHeights();
      });
      observer.observe(ref);
      return observer;
    });

    updateHeights();

    window.addEventListener('resize', updateHeights);
    return () => {
      window.removeEventListener('resize', updateHeights);
      observers.forEach(observer => observer?.disconnect());
    };
  }, [children]);

  return (
    <motion.div 
      ref={containerRef}
      animate={{ height: heights[activeIndex] || 'auto' }}
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
      className={cn("relative group/carousel w-full overflow-hidden", className)}
    >
      {/* Desktop Navigation Buttons */}
      <button 
        onClick={() => scroll('left')}
        className="absolute left-4 top-1/2 -translate-y-1/2 z-20 p-2.5 bg-[#3a3b3c] border border-[#3e4042] rounded-full text-[#e4e6eb] opacity-0 group-hover/carousel:opacity-100 transition-all hidden md:flex items-center justify-center hover:bg-[#4e4f50] shadow-lg"
      >
        <ChevronLeft size={20} />
      </button>
      <button 
        onClick={() => scroll('right')}
        className="absolute right-4 top-1/2 -translate-y-1/2 z-20 p-2.5 bg-[#3a3b3c] border border-[#3e4042] rounded-full text-[#e4e6eb] opacity-0 group-hover/carousel:opacity-100 transition-all hidden md:flex items-center justify-center hover:bg-[#4e4f50] shadow-lg"
      >
        <ChevronRight size={20} />
      </button>

      {/* Carousel Container */}
      <div 
        ref={scrollRef}
        onScroll={handleScroll}
        className={cn(
          "flex gap-0 overflow-x-auto overflow-y-hidden scrollbar-hide snap-x snap-mandatory items-start overscroll-x-contain",
          "px-0"
        )}
        style={{ 
          scrollbarWidth: 'none', 
          msOverflowStyle: 'none',
          WebkitOverflowScrolling: 'touch',
          touchAction: 'auto'
        }}
      >
        {React.Children.map(children, (child, index) => (
          <div 
            ref={el => { itemRefs.current[index] = el; }}
            className="flex-none snap-start w-full h-auto"
          >
            {child}
          </div>
        ))}
      </div>
    </motion.div>
  );
};
