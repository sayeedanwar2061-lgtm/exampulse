const { z } = require('zod');
const env = require('../../config/env');
const { ACCOUNT_TYPES, ORGANIZATION_TYPES } = require('../../config/constants');
const { evaluatePassword } = require('../../utils/password');

const emailSchema = z
  .string({ required_error: 'Email address is required.' })
  .trim()
  .toLowerCase()
  .min(1, 'Email address is required.')
  .email('Please enter a valid email address.')
  .max(254, 'Email address is too long.');

const strongPasswordSchema = z
  .string({ required_error: 'Password is required.' })
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password must be 128 characters or fewer.')
  .superRefine((val, ctx) => {
    const result = evaluatePassword(val);
    if (!result.isValid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password must include uppercase, lowercase, a number, and a special character.',
      });
    }
  });

const otpCodeSchema = z
  .string({ required_error: 'Verification code is required.' })
  .trim()
  .transform((val) => val.replace(/\s+/g, ''))
  .refine((val) => new RegExp(`^\\d{${env.otp.length}}$`).test(val), {
    message: `Enter the ${env.otp.length}-digit verification code.`,
  });

const accountTypeSchema = z.enum([ACCOUNT_TYPES.USER, ACCOUNT_TYPES.ORGANIZATION], {
  errorMap: () => ({ message: 'Please choose either Individual User or Organization.' }),
});

const optionalPhoneSchema = z
  .string()
  .trim()
  .max(30, 'Phone number is too long.')
  .refine((val) => val === '' || /^[+\d\s().-]{7,25}$/.test(val), {
    message: 'Please enter a valid phone number.',
  })
  .optional()
  .default('');

const loginSchema = z.object({
  accountType: accountTypeSchema.default(ACCOUNT_TYPES.USER),
  email: emailSchema,
  password: z.string({ required_error: 'Password is required.' }).min(1, 'Password is required.'),
  rememberMe: z.boolean().optional().default(false),
});

const demoLoginSchema = z.object({
  accountType: accountTypeSchema.default(ACCOUNT_TYPES.USER),
});

const userSendOtpSchema = z.object({
  email: emailSchema,
});

const userVerifyOtpSchema = z.object({
  email: emailSchema,
  otp: otpCodeSchema,
});

const userCompleteSchema = z
  .object({
    fullName: z
      .string({ required_error: 'Full name is required.' })
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(120, 'Full name is too long.'),
    phone: optionalPhoneSchema,
    password: strongPasswordSchema,
    confirmPassword: z.string({ required_error: 'Please confirm your password.' }),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'Please accept the Terms of Service and Privacy Policy.' }),
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

const orgSendOtpSchema = z.object({
  organizationName: z
    .string({ required_error: 'Organization name is required.' })
    .trim()
    .min(2, 'Organization name must be at least 2 characters.')
    .max(140, 'Organization name is too long.'),
  officialEmail: emailSchema,
  organizationType: z.enum(ORGANIZATION_TYPES, {
    errorMap: () => ({ message: 'Please select an educational institution type.' }),
  }),
  contactPerson: z
    .string({ required_error: 'Contact person name is required.' })
    .trim()
    .min(2, 'Contact person name must be at least 2 characters.')
    .max(120, 'Contact person name is too long.'),
});

const orgVerifyOtpSchema = z.object({
  officialEmail: emailSchema,
  otp: otpCodeSchema,
});

const orgCompleteSchema = z
  .object({
    password: strongPasswordSchema,
    confirmPassword: z.string({ required_error: 'Please confirm your password.' }),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'Please accept the Terms of Service and Privacy Policy.' }),
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

const forgotSendOtpSchema = z.object({
  email: emailSchema,
  accountType: accountTypeSchema.default(ACCOUNT_TYPES.USER),
});

const forgotVerifyOtpSchema = z.object({
  email: emailSchema,
  otp: otpCodeSchema,
});

const resetPasswordSchema = z
  .object({
    password: strongPasswordSchema,
    confirmPassword: z.string({ required_error: 'Please confirm your new password.' }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ required_error: 'Current password is required.' })
      .min(1, 'Current password is required.'),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string({ required_error: 'Please confirm your new password.' }),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'New passwords do not match.',
  });

const orgGoogleCompleteSchema = z
  .object({
    organizationName: z
      .string({ required_error: 'Organization name is required.' })
      .trim()
      .min(2, 'Organization name must be at least 2 characters.')
      .max(140, 'Organization name is too long.'),
    organizationType: z.enum(ORGANIZATION_TYPES, {
      errorMap: () => ({ message: 'Please select an educational institution type.' }),
    }),
    contactPerson: z
      .string({ required_error: 'Contact person name is required.' })
      .trim()
      .min(2, 'Contact person name must be at least 2 characters.')
      .max(120, 'Contact person name is too long.'),
    password: strongPasswordSchema,
    confirmPassword: z.string({ required_error: 'Please confirm your password.' }),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'Please accept the Terms of Service and confirm authorization.' }),
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

const devGoogleMockSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(2, 'Enter a full name.').max(120),
  accountType: accountTypeSchema.default(ACCOUNT_TYPES.USER),
});

module.exports = {
  loginSchema,
  demoLoginSchema,
  userSendOtpSchema,
  userVerifyOtpSchema,
  userCompleteSchema,
  orgSendOtpSchema,
  orgVerifyOtpSchema,
  orgCompleteSchema,
  orgGoogleCompleteSchema,
  forgotSendOtpSchema,
  forgotVerifyOtpSchema,
  resetPasswordSchema,
  changePasswordSchema,
  devGoogleMockSchema,
};
