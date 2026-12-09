/**
 * Level-2 classification dictionary — free keyword → topic map.
 * Complements Postgres `path_keywords`; this list is the Worker-side fallback for
 * captions that never hit a group/page prior (Level 1).
 */

export const FEED_TOPICS = [
  'imigracao', 'visto', 'trabalho', 'estudo', 'moradia', 'humor', 'noticia', 'tutorial', 'futebol', 'musica',
] as const;

export type FeedTopic = (typeof FEED_TOPICS)[number];

/** Lowercase keyword → topic. Longest match wins when scanning. */
export const KEYWORD_TOPIC_MAP: ReadonlyArray<{ keyword: string; topic: FeedTopic }> = [
  { keyword: 'visto de trabalho', topic: 'visto' },
  { keyword: 'visto_trabalho', topic: 'visto' },
  { keyword: 'passaporte', topic: 'visto' },
  { keyword: 'aima', topic: 'visto' },
  { keyword: 'sef', topic: 'visto' },
  { keyword: 'visto', topic: 'visto' },
  { keyword: 'emigração', topic: 'imigracao' },
  { keyword: 'emigracao', topic: 'imigracao' },
  { keyword: 'imigração', topic: 'imigracao' },
  { keyword: 'imigracao', topic: 'imigracao' },
  { keyword: 'arrendamento', topic: 'moradia' },
  { keyword: 'moradia', topic: 'moradia' },
  { keyword: 'renda', topic: 'moradia' },
  { keyword: 'trabalho', topic: 'trabalho' },
  { keyword: 'emprego', topic: 'trabalho' },
  { keyword: 'estudo', topic: 'estudo' },
  { keyword: 'universidade', topic: 'estudo' },
  { keyword: 'curso', topic: 'estudo' },
  { keyword: 'engraçado', topic: 'humor' },
  { keyword: 'engracado', topic: 'humor' },
  { keyword: 'piada', topic: 'humor' },
  { keyword: 'meme', topic: 'humor' },
  { keyword: 'humor', topic: 'humor' },
  { keyword: 'notícia', topic: 'noticia' },
  { keyword: 'noticia', topic: 'noticia' },
  { keyword: 'tutorial', topic: 'tutorial' },
  { keyword: 'como fazer', topic: 'tutorial' },
  { keyword: 'futebol', topic: 'futebol' },
  { keyword: 'música', topic: 'musica' },
  { keyword: 'musica', topic: 'musica' },
];

export function matchKeywordTopics(caption: string): FeedTopic[] {
  const text = caption.toLowerCase();
  const found = new Set<FeedTopic>();
  for (const row of KEYWORD_TOPIC_MAP) {
    if (text.includes(row.keyword)) found.add(row.topic);
  }
  return [...found];
}
