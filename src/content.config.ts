import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import {
  REFLECTION_TOPICS,
  REFLECTION_ID_PATTERN,
  isValidVerseReference,
  hasUniqueValues,
} from './utils/reflection-metadata';

const verseReference = z.string().refine(isValidVerseReference, {
  message: 'Use a valid canonical surah:verse reference, for example 49:12.',
});
const verseList = z.array(verseReference).refine(hasUniqueValues, {
  message: 'Verse references must not be repeated.',
});
const topicList = z.array(z.enum(REFLECTION_TOPICS)).refine(hasUniqueValues, {
  message: 'Topic IDs must not be repeated.',
});

const writings = defineCollection({
  loader: glob({
    base: './src/content/writings',
    pattern: '**/[^_]*.{md,mdx}',
  }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    publishDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.string().default("Quran Reflections"),
    language: z.enum(['tr', 'en']).default('tr'),
    image: z.string().optional(),
    imageAlt: z.string().optional(),
    tags: z.array(z.string()).default([]),
    featured: z.boolean().default(false),
    draft: z.boolean().default(false),
    // Optional for backward compatibility. Explicit [] is a valid editorial decision.
    reflectionId: z.string().regex(REFLECTION_ID_PATTERN).optional(),
    primaryVerses: verseList.optional(),
    relatedVerses: verseList.optional(),
    topics: topicList.optional(),
    author: z.string().default('Berk K\u00d6KSAL'),
  }).superRefine((data, ctx) => {
    if (data.primaryVerses?.some((verse) => data.relatedVerses?.includes(verse))) {
      ctx.addIssue({ code: 'custom', path: ['relatedVerses'], message: 'Primary and related verses must not overlap.' });
    }
  }),
});

export const collections = { writings };
