import React, { useState, useEffect } from 'react';
import { X, Check, Calendar, Clock, CheckCircle2, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useBooking } from '../lib/BookingContext';
import { useToast } from '../lib/ToastContext';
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
    
    const year = new Date().getFullYear();
    const monthIndex = months.indexOf(bookingMonth);
    const dateStr = `${year}-${(monthIndex + 1).toString().padStart(2, '0')}-${bookingDay.padStart(2, '0')}`;

    try {
      const { data, error } = await supabase
        .from('bookings')
        .select('booking_time')
        .eq('service_id', selectedService.id)
        .eq('booking_date', dateStr)
        .eq('status', 'approved');

      if (error) throw error;
      setUnavailableSlots(data.map(b => b.booking_time));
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

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const translatedDayNames = [t('sunday'), t('monday'), t('tuesday'), t('wednesday'), t('thursday'), t('friday'), t('saturday')];

    for (let i = 1; i <= daysInMonth; i++) {
      const date = new Date(year, monthIndex, i);
      const dayName = dayNames[date.getDay()];
      
      if (selectedService.available_days.includes(dayName)) {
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
      const year = new Date().getFullYear();
      const monthIndex = months.indexOf(bookingMonth);
      const dateStr = `${year}-${(monthIndex + 1).toString().padStart(2, '0')}-${bookingDay.padStart(2, '0')}`;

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
      addToast(t('errorBooking'), 'error');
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
        className="relative w-full max-w-lg bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-2xl"
      >
        {loading ? (
          <div className="p-20 flex flex-col items-center justify-center gap-4">
            <Loader2 size={40} className="text-[#1d9bf0] animate-spin" />
            <p className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">{t('loading') || 'Carregando...'}</p>
          </div>
        ) : bookingSuccess ? (
          <div className="p-12 text-center">
            <div className="w-20 h-20 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center mx-auto mb-6 border border-[#1d9bf0]/20">
              <Check size={40} className="text-[#1d9bf0]" />
            </div>
            <h2 className="text-xl font-black mb-4 uppercase tracking-widest italic text-white">{t('confirmBooking')}!</h2>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
              {t('bookingSuccess')}
            </p>
          </div>
        ) : (
          <>
            <div className="p-6 border-b border-[#343536] flex items-center justify-between">
              <h2 className="text-sm font-black uppercase tracking-widest italic text-white">{t('bookConsultation')}</h2>
              <button onClick={closeBooking} className="p-2 hover:bg-[#272729] rounded-sm transition-colors text-[#818384]">
                <X size={20} />
              </button>
            </div>
            
            <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">
              {/* Service Selection */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-[#818384] mb-3 italic">{t('selectService')}</label>
                <div className="space-y-2">
                  {profile?.services?.map((service: any) => (
                    <button
                      key={service.id}
                      onClick={() => setSelectedService(service)}
                      className={cn(
                        "w-full p-4 rounded-sm border text-left transition-all flex items-center justify-between group",
                        selectedService?.id === service.id 
                          ? "bg-[#1d9bf0]/10 border-[#1d9bf0]/50" 
                          : "bg-[#272729] border-[#343536] hover:border-[#818384]"
                      )}
                    >
                      <div>
                        <div className="font-black text-[10px] uppercase tracking-widest italic text-white group-hover:text-[#1d9bf0] transition-colors">{service.title}</div>
                        <div className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic">{service.duration} • {service.price}</div>
                      </div>
                      {selectedService?.id === service.id && <CheckCircle2 size={18} className="text-[#1d9bf0]" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Month Selection */}
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-[#818384] mb-3 italic">{t('selectMonth')}</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-[#818384]" size={18} />
                    <select 
                      value={bookingMonth}
                      onChange={(e) => {
                        setBookingMonth(e.target.value);
                        setBookingDay('');
                      }}
                      className="w-full pl-10 pr-4 py-3 bg-[#272729] border border-[#343536] rounded-sm text-[10px] font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0]/50 transition-colors appearance-none text-white italic"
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
                  <label className="block text-[10px] font-black uppercase tracking-widest text-[#818384] mb-3 italic">{t('selectDay')}</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-[#818384]" size={18} />
                    <select 
                      value={bookingDay}
                      onChange={(e) => setBookingDay(e.target.value)}
                      disabled={!bookingMonth}
                      className="w-full pl-10 pr-4 py-3 bg-[#272729] border border-[#343536] rounded-sm text-[10px] font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0]/50 transition-colors appearance-none disabled:opacity-50 text-white italic"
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
                <label className="block text-[10px] font-black uppercase tracking-widest text-[#818384] mb-3 italic">{t('selectTime')}</label>
                <div className="relative">
                  <Clock className="absolute left-3 top-1/2 -translate-y-1/2 text-[#818384]" size={18} />
                  <select 
                    value={bookingTime}
                    onChange={(e) => setBookingTime(e.target.value)}
                    disabled={!bookingDay}
                    className="w-full pl-10 pr-4 py-3 bg-[#272729] border border-[#343536] rounded-sm text-[10px] font-black uppercase tracking-widest outline-none focus:border-[#1d9bf0]/50 transition-colors appearance-none disabled:opacity-50 text-white italic"
                  >
                    <option value="">{t('selectTime')}</option>
                    {(selectedService?.available_hours && selectedService.available_hours.length > 0 
                      ? selectedService.available_hours 
                      : ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00']
                    ).map(time => {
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
                <div className="p-4 bg-[#1d9bf0]/5 border border-[#1d9bf0]/20 rounded-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">{t('service')}</span>
                    <span className="text-[10px] font-black uppercase tracking-widest text-white italic">{selectedService.title}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">{t('total')}</span>
                    <span className="text-sm font-black text-[#1d9bf0] uppercase tracking-widest italic">{selectedService.price} {selectedService.currency ? t(selectedService.currency.toLowerCase()) : t('kwanza')}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 bg-[#272729] flex items-center justify-end gap-3 border-t border-[#343536]">
              <button 
                onClick={closeBooking}
                className="px-6 py-2.5 text-[10px] font-black uppercase tracking-widest text-[#818384] hover:text-white transition-colors italic"
              >
                {t('cancel')}
              </button>
              <button 
                onClick={handleConfirmBooking}
                disabled={isSubmitting || !selectedService || !bookingMonth || !bookingDay || !bookingTime}
                className="px-8 py-2.5 bg-milk text-slate-900 font-black rounded-sm hover:opacity-90 transition-colors flex items-center gap-2 disabled:opacity-50 text-[10px] uppercase tracking-widest italic shadow-lg"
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
