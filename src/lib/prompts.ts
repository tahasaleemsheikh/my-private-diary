export const PROMPTS: string[] = [
  'What made you smile today?',
  'What is one thing you are grateful for right now, and why?',
  'What was the hardest part of today? How did you handle it?',
  'Describe a small moment from today you want to remember.',
  'What is on your mind that you have not told anyone?',
  'What did you learn today?',
  'Who made a difference in your day?',
  'What would make tomorrow a great day?',
  'What are you worried about? What is in your control?',
  'Write a letter to yourself one year from now.',
  'What is a goal you are working towards? What is the next small step?',
  'Describe where you are right now using all five senses.',
  'What drained your energy today, and what gave you energy?',
  'What is something you are proud of this week?',
  'If today had a title, what would it be?',
  'What habit do you want to build, and why does it matter to you?',
  'What is a decision you are thinking about? List the pros and cons.',
  'Write about a person you miss.',
  'What did you spend money on today that was worth it? What was not?',
  'What are three things you want to do this month?',
  'Describe your perfect ordinary day.',
  'What is a memory that always makes you happy?',
  'What would you tell your younger self?',
  'What are you looking forward to?',
  'What is something you need to forgive yourself for?',
  'How did you take care of yourself today?',
  'What did you do today that your future self will thank you for?',
  'What is a book, song or film that changed how you think?',
  'Write down a conversation from today you keep thinking about.',
  'What does success mean to you right now?',
];

export function randomPrompt(exclude?: string): string {
  const pool = PROMPTS.filter((p) => p !== exclude);
  return pool[Math.floor(Math.random() * pool.length)];
}

export interface Template {
  id: string;
  name: string;
  emoji: string;
  title: string;
  body: string;
}

export const TEMPLATES: Template[] = [
  {
    id: 'daily',
    name: 'Daily reflection',
    emoji: '🌙',
    title: 'Daily reflection',
    body: 'Today I felt…\n\nThe best part of today:\n\nSomething that was hard:\n\nWhat I learned:\n\nTomorrow I want to:\n',
  },
  {
    id: 'gratitude',
    name: 'Gratitude',
    emoji: '🙏',
    title: 'Grateful for',
    body: '1. \n2. \n3. \n\nOne person I appreciate today and why:\n',
  },
  {
    id: 'morning',
    name: 'Morning plan',
    emoji: '☀️',
    title: 'Morning plan',
    body: 'How I feel this morning:\n\nMy top 3 for today:\n1. \n2. \n3. \n\nI will feel good tonight if:\n',
  },
  {
    id: 'weekly',
    name: 'Weekly review',
    emoji: '📅',
    title: 'Weekly review',
    body: 'Wins this week:\n\nWhat did not go well:\n\nMoney this week (spent / saved):\n\nFocus for next week:\n',
  },
  {
    id: 'travel',
    name: 'Travel log',
    emoji: '✈️',
    title: 'Travel: ',
    body: 'Where I am:\n\nWhat I saw:\n\nWhat I ate:\n\nPeople I met:\n\nFavourite moment:\n',
  },
  {
    id: 'goals',
    name: 'Goal setting',
    emoji: '🎯',
    title: 'My goal',
    body: 'Goal:\n\nWhy it matters to me:\n\nBy when:\n\nFirst three steps:\n1. \n2. \n3. \n\nWhat might stop me, and my plan:\n',
  },
  {
    id: 'dream',
    name: 'Dream journal',
    emoji: '💭',
    title: 'Dream',
    body: 'What happened in the dream:\n\nHow I felt:\n\nWhat it might mean:\n',
  },
];
