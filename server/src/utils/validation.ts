import { z } from 'zod';

const strictEmailSchema = z
  .string()
  .trim()
  .min(3)
  .max(254)
  .email()
  .refine((val) => !/[\r\n]/.test(val), 'Invalid email characters');

export function validateEmailAddress(raw: string): {
  isValid: boolean;
  normalized: string;
  error: string | null;
} {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { isValid: false, normalized: '', error: 'Email address is required' };
  }
  const parsed = strictEmailSchema.safeParse(trimmed);
  if (!parsed.success) {
    return {
      isValid: false,
      normalized: trimmed.toLowerCase(),
      error: 'Invalid email address format',
    };
  }
  return {
    isValid: true,
    normalized: trimmed.toLowerCase(),
    error: null,
  };
}

export const columnMappingSchema = z.object({
  name: z.string().optional().default(''),
  email: z.string().min(1, 'Email column mapping is required'),
  college: z.string().optional().default(''),
  event: z.string().optional().default(''),
  registrationId: z.string().optional().default(''),
});

export type ColumnMapping = z.infer<typeof columnMappingSchema>;
