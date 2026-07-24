-- Server-side Booking Reminders and Notifications
-- Date: 2026-04-12

-- 1. Enable pg_cron extension (Standard Supabase)
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 2. Update Notifications Table
-- Standardize columns: id, user_id, business_id, booking_id, title, content, type, status, scheduled_for, is_read, dedupe_key, created_at
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS booking_id UUID REFERENCES public.bookings(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending'; -- pending, sent, dismissed

-- Ensure dedupe_key is unique
DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_dedupe_key_key') THEN
        ALTER TABLE public.notifications ADD CONSTRAINT notifications_dedupe_key_key UNIQUE (dedupe_key);
    END IF;
END $$;

-- 3. RLS Policies for Notifications
-- Ensure users can only see their own notifications
DROP POLICY IF EXISTS "Users can view their own notifications" ON public.notifications;
CREATE POLICY "Users can view their own notifications" ON public.notifications 
    FOR SELECT TO authenticated 
    USING (auth.uid() = user_id);

-- Ensure users can only update 'is_read' or 'status' for their own notifications
DROP POLICY IF EXISTS "Users can update their own notifications" ON public.notifications;
CREATE POLICY "Users can update their own notifications" ON public.notifications 
    FOR UPDATE TO authenticated 
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 4. Function to Create Booking Reminders
-- This function will be called by pg_cron to generate notifications for upcoming bookings.
CREATE OR REPLACE FUNCTION public.create_booking_reminders()
RETURNS void AS $$
DECLARE
    v_booking RECORD;
    v_reminder_window_1 INTERVAL := interval '1 hour';
    v_reminder_window_2 INTERVAL := interval '24 hours';
BEGIN
    -- 1. Reminders for bookings starting in ~1 hour
    FOR v_booking IN 
        SELECT 
            b.id, 
            b.user_id, 
            b.business_id, 
            b.date,
            b.time,
            s.title as service_title, 
            bp.business_name,
            (b.date + b.time) AT TIME ZONE 'UTC' as booking_timestamp
        FROM public.bookings b
        JOIN public.services s ON s.id = b.service_id
        JOIN public.business_profiles bp ON bp.id = b.business_id
        WHERE b.status = 'approved'
        AND (b.date + b.time) AT TIME ZONE 'UTC' > now()
        AND (b.date + b.time) AT TIME ZONE 'UTC' <= now() + v_reminder_window_1
    LOOP
        INSERT INTO public.notifications (
            user_id, 
            business_id, 
            booking_id,
            title, 
            content, 
            type, 
            scheduled_for,
            dedupe_key
        )
        VALUES (
            v_booking.user_id, 
            v_booking.business_id, 
            v_booking.id,
            'Lembrete: 1 Hora', 
            'Sua reserva para ' || v_booking.service_title || ' em ' || v_booking.business_name || ' começa em 1 hora!', 
            'appointment_reminder',
            v_booking.booking_timestamp - v_reminder_window_1,
            'reminder_1h_' || v_booking.id
        )
        ON CONFLICT (dedupe_key) DO NOTHING;
    END LOOP;

    -- 2. Reminders for bookings starting in ~24 hours
    FOR v_booking IN 
        SELECT 
            b.id, 
            b.user_id, 
            b.business_id, 
            b.date,
            b.time,
            s.title as service_title, 
            bp.business_name,
            (b.date + b.time) AT TIME ZONE 'UTC' as booking_timestamp
        FROM public.bookings b
        JOIN public.services s ON s.id = b.service_id
        JOIN public.business_profiles bp ON bp.id = b.business_id
        WHERE b.status = 'approved'
        AND (b.date + b.time) AT TIME ZONE 'UTC' > now()
        AND (b.date + b.time) AT TIME ZONE 'UTC' <= now() + v_reminder_window_2
        AND (b.date + b.time) AT TIME ZONE 'UTC' > now() + v_reminder_window_1 -- Avoid overlapping with 1h reminder
    LOOP
        INSERT INTO public.notifications (
            user_id, 
            business_id, 
            booking_id,
            title, 
            content, 
            type, 
            scheduled_for,
            dedupe_key
        )
        VALUES (
            v_booking.user_id, 
            v_booking.business_id, 
            v_booking.id,
            'Lembrete: Amanhã', 
            'Lembrete: Você tem uma reserva para ' || v_booking.service_title || ' em ' || v_booking.business_name || ' amanhã.', 
            'appointment_reminder',
            v_booking.booking_timestamp - v_reminder_window_2,
            'reminder_24h_' || v_booking.id
        )
        ON CONFLICT (dedupe_key) DO NOTHING;
    END LOOP;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 5. Function to Mark Notification as Sent
CREATE OR REPLACE FUNCTION public.mark_notification_sent(p_notification_id UUID)
RETURNS void AS $$
BEGIN
    UPDATE public.notifications 
    SET status = 'sent' 
    WHERE id = p_notification_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6. Schedule pg_cron Job
-- Run every 5 minutes
SELECT cron.schedule(
    'booking-reminders', 
    '*/5 * * * *', 
    $$ SELECT public.create_booking_reminders() $$
);
