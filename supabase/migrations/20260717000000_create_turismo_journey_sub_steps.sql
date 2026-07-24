-- Create turismo_journey_sub_steps table if not exists
CREATE TABLE IF NOT EXISTS public.turismo_journey_sub_steps (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    step_id UUID REFERENCES public.turismo_journey_steps(id) ON DELETE CASCADE NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    step_date TEXT,
    location TEXT,
    completed BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.turismo_journey_sub_steps ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if they exist (to avoid duplicates)
DROP POLICY IF EXISTS "Anyone can view sub-steps of readable journeys" ON public.turismo_journey_sub_steps;
DROP POLICY IF EXISTS "Users can manage sub-steps of their own journeys" ON public.turismo_journey_sub_steps;

-- Create policies for turismo_journey_sub_steps
CREATE POLICY "Anyone can view sub-steps of readable journeys" 
ON public.turismo_journey_sub_steps FOR SELECT 
USING (
    EXISTS (
        SELECT 1 FROM public.turismo_journey_steps s
        JOIN public.turismo_journeys j ON j.id = s.journey_id
        WHERE s.id = step_id 
        AND (j.status = 'published' OR auth.uid() = j.user_id)
    )
);

CREATE POLICY "Users can manage sub-steps of their own journeys" 
ON public.turismo_journey_sub_steps FOR ALL 
USING (
    EXISTS (
        SELECT 1 FROM public.turismo_journey_steps s
        JOIN public.turismo_journeys j ON j.id = s.journey_id
        WHERE s.id = step_id 
        AND auth.uid() = j.user_id
    )
);
