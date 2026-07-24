import React, { createContext, useContext, useState, ReactNode } from 'react';

interface BookingContextType {
  isOpen: boolean;
  businessId: string | null;
  serviceId: string | null;
  openBooking: (businessId: string, serviceId?: string) => void;
  closeBooking: () => void;
}

const BookingContext = createContext<BookingContextType | undefined>(undefined);

export function BookingProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);

  const openBooking = (bid: string, sid?: string) => {
    setBusinessId(bid);
    setServiceId(sid || null);
    setIsOpen(true);
  };

  const closeBooking = () => {
    setIsOpen(false);
    setBusinessId(null);
    setServiceId(null);
  };

  return (
    <BookingContext.Provider value={{ isOpen, businessId, serviceId, openBooking, closeBooking }}>
      {children}
    </BookingContext.Provider>
  );
}

export function useBooking() {
  const context = useContext(BookingContext);
  if (context === undefined) {
    throw new Error('useBooking must be used within a BookingProvider');
  }
  return context;
}
