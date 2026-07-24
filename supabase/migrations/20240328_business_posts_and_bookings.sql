-- Create posts table if not exists
CREATE TABLE IF NOT EXISTS public.posts (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    author_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    business_id UUID REFERENCES public.business_profiles(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    image_url TEXT,
    likes_count INTEGER DEFAULT 0,
    comments_count INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Create services table if not exists
CREATE TABLE IF NOT EXISTS public.services (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    business_id UUID REFERENCES public.business_profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    price TEXT NOT NULL,
    currency TEXT DEFAULT 'Euro',
    duration TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Create bookings table
CREATE TABLE IF NOT EXISTS public.bookings (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    business_id UUID REFERENCES public.business_profiles(id) ON DELETE CASCADE,
    service_id UUID REFERENCES public.services(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    time TIME NOT NULL,
    status TEXT DEFAULT 'pending', -- pending, confirmed, rejected
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    UNIQUE(business_id, date, time) -- Prevent double booking for the same slot
);

-- Create notifications table
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    type TEXT DEFAULT 'info', -- info, booking_request, booking_confirmed, booking_rejected
    read BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Policies
DROP POLICY IF EXISTS "Anyone can view posts" ON public.posts;
CREATE POLICY "Anyone can view posts" ON public.posts FOR SELECT USING (true);
DROP POLICY IF EXISTS "Authenticated users can create posts" ON public.posts;
CREATE POLICY "Authenticated users can create posts" ON public.posts FOR INSERT TO authenticated WITH CHECK (auth.uid() = author_id);
DROP POLICY IF EXISTS "Owners can manage their posts" ON public.posts;
CREATE POLICY "Owners can manage their posts" ON public.posts FOR ALL TO authenticated USING (auth.uid() = author_id);

DROP POLICY IF EXISTS "Anyone can view services" ON public.services;
CREATE POLICY "Anyone can view services" ON public.services FOR SELECT USING (true);
DROP POLICY IF EXISTS "Owners can manage their services" ON public.services;
CREATE POLICY "Owners can manage their services" ON public.services FOR ALL TO authenticated USING (
    EXISTS (
        SELECT 1 FROM public.business_profiles
        WHERE business_profiles.id = services.business_id
        AND business_profiles.owner_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "Users can view their own bookings" ON public.bookings;
CREATE POLICY "Users can view their own bookings" ON public.bookings FOR SELECT TO authenticated USING (auth.uid() = user_id OR EXISTS (
    SELECT 1 FROM public.business_profiles
    WHERE business_profiles.id = bookings.business_id
    AND business_profiles.owner_id = auth.uid()
));
DROP POLICY IF EXISTS "Authenticated users can create bookings" ON public.bookings;
CREATE POLICY "Authenticated users can create bookings" ON public.bookings FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Owners can update bookings" ON public.bookings;
CREATE POLICY "Owners can update bookings" ON public.bookings FOR UPDATE TO authenticated USING (EXISTS (
    SELECT 1 FROM public.business_profiles
    WHERE business_profiles.id = bookings.business_id
    AND business_profiles.owner_id = auth.uid()
));
DROP POLICY IF EXISTS "Owners can delete bookings" ON public.bookings;
CREATE POLICY "Owners can delete bookings" ON public.bookings FOR DELETE TO authenticated USING (EXISTS (
    SELECT 1 FROM public.business_profiles
    WHERE business_profiles.id = bookings.business_id
    AND business_profiles.owner_id = auth.uid()
));

DROP POLICY IF EXISTS "Users can view their own notifications" ON public.notifications;
CREATE POLICY "Users can view their own notifications" ON public.notifications FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can manage their own notifications" ON public.notifications;
CREATE POLICY "Users can manage their own notifications" ON public.notifications FOR ALL TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "System can create notifications" ON public.notifications;
CREATE POLICY "System can create notifications" ON public.notifications FOR INSERT TO authenticated WITH CHECK (true);
