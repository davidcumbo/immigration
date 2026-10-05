import React, { useState, useEffect, useRef } from 'react';
import { X, Check, Calendar, Clock, CheckCircle2, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useBooking } from '../lib/BookingContext';
import { useToast } from '../lib/ToastContext';
import {
  bookingDateString,
  bookingErrorMessageKey,
  bookingRefusal,
  fetchTakenSlots,
  serviceHours,
  serviceOffersDate,
} from '../lib/bookings';
import { LoginRequiredModal } from './LoginRequiredModal';

export const BookingModal: React.FC = () => {
  const { isOpen, businessId, serviceId, closeBooking } = useBooking();
  const { t } = useLanguage();
  const { addToast } = useToast();
  
  const [profile, setProfile] = useState<any>(null);
  const [selectedService, setSelectedService] = useState<any>(null);
  const [bookingMonth, setBookingMonth] = useState<string>('');
  const [bookingDay, setBookingDay] = useState<string>('');
  const [bookingTime, setBookingTime] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState(false);
  const [unavailableSlots, setUnavailableSlots] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const slotsRequest = useRef(0);

  const months = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];

  useEffect(() => {
    if (isOpen && businessId) {
      fetchBusinessDetails();
    } else {
      // Reset state when closed
      setProfile(null);
      setSelectedService(null);
      setBookingMonth('');
      setBookingDay('');
      setBookingTime('');
      setBookingSuccess(false);
    }
  }, [isOpen, businessId]);

  const fetchBusinessDetails = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('business_profiles')
        .select(`
          *,
          services(*)
        `)
        .eq('id', businessId)
        .single();

      if (error) throw error;
      setProfile(data);
      
      if (serviceId && data.services) {
        const service = data.services.find((s: any) => s.id === serviceId);
        if (service) setSelectedService(service);
      } else if (data.services && data.services.length > 0) {
        setSelectedService(data.services[0]);
      }
    } catch (err) {
      console.error('Error fetching business details:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedService && (bookingMonth && bookingDay)) {
      fetchUnavailableSlots();
    }
  }, [selectedService, bookingMonth, bookingDay]);

  const fetchUnavailableSlots = async () => {
    if (!selectedService || !bookingMonth || !bookingDay) return;

    const request = ++slotsRequest.current;
    const dateStr = bookingDateString(new Date().getFullYear(), months.indexOf(bookingMonth), Number(bookingDay));

    try {
      // Other people's bookings are hidden by RLS, so the taken hours come from the database
      // function that answers for everyone (hours only, never who booked).
      const taken = await fetchTakenSlots(selectedService.id, dateStr);
      // A slower answer for a day the person has already left must not replace this one.
      if (request !== slotsRequest.current) return;
      setUnavailableSlots(taken);
      setBookingTime((current) => (taken.includes(current) ? '' : current));
    } catch (err) {
      console.error('Error fetching slots:', err);
    }
  };

  const getAvailableDatesInMonth = () => {
    if (!bookingMonth || !selectedService?.available_days) return [];
    
    const year = new Date().getFullYear();
    const monthIndex = months.indexOf(bookingMonth);
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const availableDates: number[] = [];

    for (let i = 1; i <= daysInMonth; i++) {
      const date = new Date(year, monthIndex, i);

      // Understands both ways a service's days are stored ('Monday' and 'mon').
      if (serviceOffersDate(selectedService.available_days, date)) {
        // Also check if it's not in the past
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (date >= today) {
          availableDates.push(i);
        }
      }
    }

    return availableDates;
  };

  const handleConfirmBooking = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      setShowLoginModal(true);
      return;
    }

    if (!selectedService || !bookingMonth || !bookingDay || !bookingTime) return;

    try {
      setIsSubmitting(true);
      const dateStr = bookingDateString(new Date().getFullYear(), months.indexOf(bookingMonth), Number(bookingDay));

      // A request, never a confirmation: the database refuses any other status, an hour that
      // is already taken, and a day or hour the service does not offer.
      const { error } = await supabase
        .from('bookings')
        .insert({
          service_id: selectedService.id,
          user_id: session.user.id,
          business_id: businessId,
          booking_date: dateStr,
          booking_time: bookingTime,
          status: 'pending'
        });

      if (error) throw error;
      
      addToast(t('bookingSuccess'), 'success');
      setBookingSuccess(true);
      setTimeout(() => {
        closeBooking();
      }, 3000);
    } catch (err) {
      console.error('Error creating booking:', err);
      addToast(t(bookingErrorMessageKey(err, 'errorBooking')), 'error');
      if (bookingRefusal(err) === 'slot_taken') {
        // Someone was confirmed for this hour in the meantime: show it as taken.
        setBookingTime('');
        void fetchUnavailableSlots();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={closeBooking}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
      />
      <motion.div 
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="ui-liquid-dialog relative w-full max-w-lg overflow-hidden"
      >
        {loading ? (
          <div className="p-20 flex flex-col items-center justify-center gap-4">
            <Loader2 size={40} className="text-accent animate-spin" />
            <p className="text-sm font-semibold text-muted-foreground">{t('loading') || 'Carregando...'}</p>
          </div>
        ) : bookingSuccess ? (
          <div className="p-12 text-center">
            <div className="w-20 h-20 bg-accent/10 rounded-sm flex items-center justify-center mx-auto mb-6 border border-accent/20">
              <Check size={40} className="text-accent" />
            </div>
            <h2 className="text-xl font-semibold mb-4 text-foreground">{t('confirmBooking')}!</h2>
            <p className="text-muted-foreground text-sm font-semibold leading-relaxed">
              {t('bookingSuccess')}
            </p>
          </div>
        ) : (
          <>
            <div className="p-6 border-b border-border flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">{t('bookConsultation')}</h2>
              <button onClick={closeBooking} className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground">
                <X size={20} />
              </button>
            </div>
            
            <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">
              {/* Service Selection */}
              <div>
                <label className="block text-sm font-semibold text-muted-foreground mb-3">{t('selectService')}</label>
                <div className="space-y-2">
                  {profile?.services?.map((service: any) => (
                    <button
                      key={service.id}
                      onClick={() => setSelectedService(service)}
                      className={cn(
                        "w-full p-4 rounded-sm border text-left transition-all flex items-center justify-between group",
                        selectedService?.id === service.id 
                          ? "bg-accent/10 border-accent/50" 
                          : "bg-surface-2 border-border hover:border-muted-foreground"
                      )}
                    >
                      <div>
                        <div className="font-semibold text-sm text-foreground group-hover:text-accent transition-colors">{service.title}</div>
                        <div className="text-sm text-muted-foreground font-semibold">{service.duration} • {service.price}</div>
                      </div>
                      {selectedService?.id === service.id && <CheckCircle2 size={18} className="text-accent" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Month Selection */}
                <div>
                  <label className="block text-sm font-semibold text-muted-foreground mb-3">{t('selectMonth')}</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                    <select 
                      value={bookingMonth}
                      onChange={(e) => {
                        setBookingMonth(e.target.value);
                        setBookingDay('');
                      }}
                      className="w-full pl-10 pr-4 py-3 bg-surface-2 border border-border rounded-sm text-sm font-semibold outline-none focus:border-accent/50 transition-colors appearance-none text-foreground"
                    >
                      <option value="">{t('selectMonth')}</option>
                      {months.map(m => (
                        <option key={m} value={m}>{t(m)}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Day Selection */}
                <div>
                  <label className="block text-sm font-semibold text-muted-foreground mb-3">{t('selectDay')}</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                    <select 
                      value={bookingDay}
                      onChange={(e) => setBookingDay(e.target.value)}
                      disabled={!bookingMonth}
                      className="w-full pl-10 pr-4 py-3 bg-surface-2 border border-border rounded-sm text-sm font-semibold outline-none focus:border-accent/50 transition-colors appearance-none disabled:opacity-50 text-foreground"
                    >
                      <option value="">{t('selectDay')}</option>
                      {getAvailableDatesInMonth().map(day => (
                        <option key={day} value={day.toString()}>{day}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Time Selection */}
              <div>
                <label className="block text-sm font-semibold text-muted-foreground mb-3">{t('selectTime')}</label>
                <div className="relative">
                  <Clock className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                  <select 
                    value={bookingTime}
                    onChange={(e) => setBookingTime(e.target.value)}
                    disabled={!bookingDay}
                    className="w-full pl-10 pr-4 py-3 bg-surface-2 border border-border rounded-sm text-sm font-semibold outline-none focus:border-accent/50 transition-colors appearance-none disabled:opacity-50 text-foreground"
                  >
                    <option value="">{t('selectTime')}</option>
                    {serviceHours(selectedService?.available_hours).map(time => {
                      const isUnavailable = unavailableSlots.includes(time);
                      return (
                        <option key={time} value={time} disabled={isUnavailable}>
                          {time} {isUnavailable ? `(${t('booked')})` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {/* Summary */}
              {selectedService && (
                <div className="p-4 bg-accent/5 border border-accent/20 rounded-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-semibold text-muted-foreground">{t('service')}</span>
                    <span className="text-sm font-semibold text-foreground">{selectedService.title}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-muted-foreground">{t('total')}</span>
                    <span className="text-sm font-semibold text-accent">{selectedService.price} {selectedService.currency ? t(selectedService.currency.toLowerCase()) : t('kwanza')}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 flex items-center justify-end gap-3 border-t border-border">
              <button 
                onClick={closeBooking}
                className="px-6 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
              >
                {t('cancel')}
              </button>
              <button 
                onClick={handleConfirmBooking}
                disabled={isSubmitting || !selectedService || !bookingMonth || !bookingDay || !bookingTime}
                className="px-8 py-2.5 bg-cta text-cta-foreground font-semibold rounded-sm hover:opacity-90 transition-colors flex items-center gap-2 disabled:opacity-50 text-sm"
              >
                {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                {t('confirmBooking')}
              </button>
            </div>
          </>
        )}
      </motion.div>
      <LoginRequiredModal isOpen={showLoginModal} onClose={() => setShowLoginModal(false)} />
    </div>
  );
};
