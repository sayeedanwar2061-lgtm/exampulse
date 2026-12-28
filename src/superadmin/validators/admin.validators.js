const { z } = require('zod');
const env = require('../../config/env');
const { evaluatePassword } = require('../../utils/password');

const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address.').max(254);

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128)
  .superRefine((val, ctx) => {
    if (!evaluatePassword(val).isValid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password must include uppercase, lowercase, a number, and a special symbol.',
      });
    }
  });

const otpSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s+/g, ''))
  .refine((v) => new RegExp(`^\\d{${env.otp.length}}$`).test(v), {
    message: `Enter the ${env.otp.length}-digit verification code.`,
  });

const adminLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.'),
});

const adminSendOtpSchema = z.object({
  email: emailSchema,
});

const adminVerifyOtpSchema = z.object({
  email: emailSchema,
  otp: otpSchema,
});

const adminChangeVerifyOtpSchema = z.object({
  otp: otpSchema,
});

const adminCompleteSignupSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(120),
    password: strongPasswordSchema,
    confirmPassword: z.string({ required_error: 'Please confirm your password.' }),
  })
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

const adminResetPasswordSchema = z
  .object({
    password: strongPasswordSchema,
    confirmPassword: z.string({ required_error: 'Please confirm your new password.' }),
  })
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

const adminDevGoogleMockSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(2, 'Enter a full name.').max(120),
});

const inviteAdminSchema = z.object({
  email: emailSchema,
  name: z.string().trim().max(120).optional().default(''),
});

const toggleAdminStatusSchema = z.object({
  active: z.boolean(),
});

const reasonSchema = z.object({
  reason: z.string().trim().min(3, 'Please provide a brief reason (min 3 characters).').max(500),
});

const optionalNoteSchema = z.object({
  note: z.string().trim().max(300).optional().default(''),
});

const adminNotesSchema = z.object({
  adminNotes: z.string().trim().max(1000).optional().default(''),
});

const blueTickSchema = z.object({
  verified: z.boolean(),
  note: z.string().trim().max(300).optional().default(''),
});

module.exports = {
  adminLoginSchema,
  adminSendOtpSchema,
  adminVerifyOtpSchema,
  adminChangeVerifyOtpSchema,
  adminCompleteSignupSchema,
  adminResetPasswordSchema,
  adminDevGoogleMockSchema,
  inviteAdminSchema,
  toggleAdminStatusSchema,
  reasonSchema,
  optionalNoteSchema,
  adminNotesSchema,
  blueTickSchema,
};
