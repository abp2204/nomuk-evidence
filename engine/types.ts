export const TOPICS = [
  'arithmetic',
  'fractions',
  'decimals',
  'algebra',
  'geometry',
  'word_problems',
  'number_theory',
  'probability',
] as const

export type Topic = typeof TOPICS[number]

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const
export type Difficulty = typeof DIFFICULTIES[number]

export interface Problem {
  id: string
  topic: Topic
  subskill?: string | null
  difficulty: Difficulty
}
export interface ScheduledSession {
  id: string
  subskill?: string | null
}
export interface Attempt {
  session_id: string
  problem_id: string | null
  is_correct: boolean
  time_taken_ms: number
  trap_type?: string | null
  event_type: 'answer' | 'focus_pause'
  created_at: string
}
