import { z } from 'zod';

export const ALLOWED_AI_ACTION_TYPES = [
  'search_emails',
  'apply_filter',
  'open_email',
  'navigate',
  'clear_filters',
  'draft_email',
  'reply_email',
  'none'
] as const;

const DateRangePresetSchema = z.enum([
  'today',
  '7days',
  '10days',
  'this_week',
  'this_month',
  'all'
]);

const MailFilterSchema = z
  .object({
    sender: z.string().max(200).optional(),
    keyword: z.string().max(200).optional(),
    startDate: z.string().max(50).optional(),
    endDate: z.string().max(50).optional(),
    unreadOnly: z.boolean().optional(),
    dateRange: DateRangePresetSchema.optional()
  })
  .strict();

const SearchEmailsActionSchema = z
  .object({
    type: z.literal('search_emails'),
    query: z.string().max(300).optional(),
    filter: MailFilterSchema.optional()
  })
  .strict();

const ApplyFilterActionSchema = z
  .object({
    type: z.literal('apply_filter'),
    filter: MailFilterSchema
  })
  .strict();

const OpenEmailActionSchema = z
  .object({
    type: z.literal('open_email'),
    emailId: z.string().max(200).optional(),
    targetSender: z.string().max(200).optional(),
    targetSubject: z.string().max(300).optional(),
    query: z.string().max(300).optional()
  })
  .strict();

const NavigateActionSchema = z
  .object({
    type: z.literal('navigate'),
    view: z.enum(['inbox', 'sent'])
  })
  .strict();

const ClearFiltersActionSchema = z
  .object({
    type: z.literal('clear_filters')
  })
  .strict();

const DraftEmailActionSchema = z
  .object({
    type: z.literal('draft_email'),
    draft: z
      .object({
        to: z.string().max(320).optional(),
        subject: z.string().min(1).max(998),
        body: z.string().min(1).max(20000)
      })
      .strict()
  })
  .strict();

const ReplyEmailActionSchema = z
  .object({
    type: z.literal('reply_email'),
    draft: z
      .object({
        to: z.string().max(320).optional(),
        subject: z.string().min(1).max(998),
        body: z.string().min(1).max(20000),
        replyToEmailId: z.string().max(200).optional()
      })
      .strict()
  })
  .strict();

const NoneActionSchema = z
  .object({
    type: z.literal('none')
  })
  .strict();

export const AIActionSchema = z.discriminatedUnion('type', [
  SearchEmailsActionSchema,
  ApplyFilterActionSchema,
  OpenEmailActionSchema,
  NavigateActionSchema,
  ClearFiltersActionSchema,
  DraftEmailActionSchema,
  ReplyEmailActionSchema,
  NoneActionSchema
]);

export const AIGeminiOutputSchema = z
  .object({
    message: z.string().min(1).max(8000),
    action: AIActionSchema
  })
  .strict();

export type ValidatedAIGeminiOutput = z.infer<typeof AIGeminiOutputSchema>;
