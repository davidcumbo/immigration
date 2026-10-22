import { supabase } from './supabase';

/** One event the viewer registered for, as the reservations page lists it. */
export interface EventRegistrationRow {
  id: string;
  event_id: string;
  status: string | null;
  event: {
    title: string | null;
    city: string | null;
    event_date: string | null;
    start_time: string | null;
    countries: { name: string | null } | null;
  } | null;
}

/**
 * The events the viewer registered for. They are not bookings, so they keep their own read; the
 * registration's QR code and check-in are drawn by the event page the reservation links to.
 */
export async function fetchEventReservations(viewerId: string): Promise<EventRegistrationRow[]> {
  const { data, error } = await supabase
    .from('event_participants')
    .select(`
      id, event_id, status, registered_at,
      event:events(id, title, event_date, start_time, city, countries(name))
    `)
    .eq('user_id', viewerId)
    .order('registered_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}
