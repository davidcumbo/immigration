-- Journey Profile
CREATE TABLE IF NOT EXISTS journey_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  origin_country TEXT,
  destination_country TEXT,
  visa_type TEXT,
  current_status TEXT,
  financial_capacity DECIMAL,
  initial_budget DECIMAL DEFAULT 0,
  travel_date DATE,
  purpose TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Journey Documents
CREATE TABLE IF NOT EXISTS journey_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  level INTEGER DEFAULT 1, -- 1 for Origin, 2 for Destination
  is_completed BOOLEAN DEFAULT FALSE,
  image_url TEXT,
  analysis_result TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Journey Expenses
CREATE TABLE IF NOT EXISTS journey_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  category TEXT,
  amount DECIMAL NOT NULL,
  currency TEXT DEFAULT 'USD',
  date DATE DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Journey Tasks
CREATE TABLE IF NOT EXISTS journey_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_date DATE,
  is_completed BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Journey Notes
CREATE TABLE IF NOT EXISTS journey_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Journey Courses
CREATE TABLE IF NOT EXISTS journey_courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  institution TEXT,
  start_date DATE,
  end_date DATE,
  status TEXT, -- 'ongoing', 'completed', 'planned'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE journey_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE journey_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE journey_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE journey_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE journey_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE journey_courses ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Users can manage their own journey profile" ON journey_profiles
  FOR ALL USING (auth.uid() = id);

CREATE POLICY "Users can manage their own journey documents" ON journey_documents
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Users can manage their own journey expenses" ON journey_expenses
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Users can manage their own journey tasks" ON journey_tasks
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Users can manage their own journey notes" ON journey_notes
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Users can manage their own journey courses" ON journey_courses
  FOR ALL USING (auth.uid() = user_id);
