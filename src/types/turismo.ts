export interface TurismoJourney {
  id: string;
  user_id: string;
  title: string;
  description?: string;
  objective?: string;
  media_url?: string;
  status: 'draft' | 'published';
  created_at?: string;
  updated_at?: string;
  user_name?: string;
  user_avatar?: string;
}

export interface TurismoJourneySubStep {
  id: string;
  title: string;
  description?: string;
  step_date?: string;
  location?: string;
  completed?: boolean;
}

export interface TurismoJourneyStep {
  id: string;
  journey_id: string;
  title: string;
  description?: string;
  step_date?: string;
  location?: string;
  difficulty: number; // 1 to 5
  media_url?: string;
  position_x: number;
  position_y: number;
  connections: string[]; // array of step IDs (UUIDs) that this step connects/points to
  created_at?: string;
  updated_at?: string;
  turismo_journey_sub_steps?: TurismoJourneySubStep[];
}

const DIFFICULTY_LABEL_KEYS = ['jnyDifficultyVeryEasy', 'jnyDifficultyEasy', 'jnyDifficultyMedium', 'jnyDifficultyHard', 'jnyDifficultyVeryHard'];

/** The dictionary key that names a step's difficulty (1 = very easy … 5 = very hard); any other value reads as medium. */
export function difficultyLabelKey(difficulty: number): string {
  return DIFFICULTY_LABEL_KEYS[difficulty - 1] ?? 'jnyDifficultyMedium';
}

export function parseStepDescription(description?: string): { text: string; sub_steps: TurismoJourneySubStep[] } {
  if (!description) return { text: '', sub_steps: [] };
  const trimmed = description.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      return {
        text: parsed.text || '',
        sub_steps: parsed.sub_steps || [],
      };
    } catch (e) {
      // Ignore and fallback
    }
  }
  return { text: description, sub_steps: [] };
}

export function serializeStepDescription(text: string, sub_steps: TurismoJourneySubStep[]): string {
  return JSON.stringify({ text, sub_steps });
}
