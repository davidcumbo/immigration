-- Create turismo_journeys table
CREATE TABLE IF NOT EXISTS public.turismo_journeys (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    objective TEXT,
    media_url TEXT,
    status TEXT DEFAULT 'published', -- 'draft' or 'published'
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create turismo_journey_steps table
CREATE TABLE IF NOT EXISTS public.turismo_journey_steps (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    journey_id UUID REFERENCES public.turismo_journeys(id) ON DELETE CASCADE NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    step_date TEXT, -- can store freeform/formatted dates like 'Março de 2025' or standard dates
    location TEXT,
    difficulty INTEGER DEFAULT 3 CHECK (difficulty >= 1 AND difficulty <= 5),
    media_url TEXT,
    position_x DOUBLE PRECISION DEFAULT 0,
    position_y DOUBLE PRECISION DEFAULT 0,
    connections UUID[] DEFAULT '{}', -- Array of Step IDs that this step connects/points to
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.turismo_journeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.turismo_journey_steps ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if they exist (to avoid duplicates)
DROP POLICY IF EXISTS "Anyone can view published turismo journeys" ON public.turismo_journeys;
DROP POLICY IF EXISTS "Authenticated users can create turismo journeys" ON public.turismo_journeys;
DROP POLICY IF EXISTS "Users can update their own turismo journeys" ON public.turismo_journeys;
DROP POLICY IF EXISTS "Users can delete their own turismo journeys" ON public.turismo_journeys;

DROP POLICY IF EXISTS "Anyone can view steps of readable journeys" ON public.turismo_journey_steps;
DROP POLICY IF EXISTS "Users can manage steps of their own journeys" ON public.turismo_journey_steps;

-- Create policies for turismo_journeys
CREATE POLICY "Anyone can view published turismo journeys" 
ON public.turismo_journeys FOR SELECT 
USING (status = 'published' OR auth.uid() = user_id);

CREATE POLICY "Authenticated users can create turismo journeys" 
ON public.turismo_journeys FOR INSERT 
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own turismo journeys" 
ON public.turismo_journeys FOR UPDATE 
USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own turismo journeys" 
ON public.turismo_journeys FOR DELETE 
USING (auth.uid() = user_id);

-- Create policies for turismo_journey_steps
CREATE POLICY "Anyone can view steps of readable journeys" 
ON public.turismo_journey_steps FOR SELECT 
USING (
    EXISTS (
        SELECT 1 FROM public.turismo_journeys j 
        WHERE j.id = journey_id 
        AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
);

CREATE POLICY "Users can manage steps of their own journeys" 
ON public.turismo_journey_steps FOR ALL 
USING (
    EXISTS (
        SELECT 1 FROM public.turismo_journeys j 
        WHERE j.id = journey_id 
        AND auth.uid() = j.user_id
    )
);
