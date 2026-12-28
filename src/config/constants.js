const ACCOUNT_TYPES = Object.freeze({
  USER: 'user',
  ORGANIZATION: 'organization',
});

const AUTH_PROVIDERS = Object.freeze({
  LOCAL: 'local',
  GOOGLE: 'google',
});

const OTP_PURPOSES = Object.freeze({
  USER_REGISTER: 'user_register',
  ORG_REGISTER: 'org_register',
  PASSWORD_RESET: 'password_reset',
  ADMIN_REGISTER: 'admin_register',
  ADMIN_PASSWORD_RESET: 'admin_password_reset',
  ADMIN_CHANGE_PASSWORD: 'admin_change_password',
});

const ACTION_TOKEN_PURPOSES = Object.freeze({
  USER_REGISTER_VERIFIED: 'user_register_verified',
  ORG_REGISTER_VERIFIED: 'org_register_verified',
  PASSWORD_RESET_VERIFIED: 'password_reset_verified',
  GOOGLE_ONBOARDING: 'google_onboarding',
  ADMIN_REGISTER_VERIFIED: 'admin_register_verified',
  ADMIN_RESET_VERIFIED: 'admin_reset_verified',
  ADMIN_CHANGE_PW_VERIFIED: 'admin_change_pw_verified',
  ADMIN_GOOGLE_ONBOARDING: 'admin_google_onboarding',
});

const ORGANIZATION_TYPES = Object.freeze([
  'University',
  'College',
  'School',
  'Coaching Institute',
  'Education Board',
  'Training Institute',
  'Online Academy',
]);

const COOKIE_NAMES = Object.freeze({
  ACCESS_TOKEN: 'ep_access',
  REFRESH_TOKEN: 'ep_refresh',
  CSRF_TOKEN: 'ep_csrf',
  OAUTH_STATE: 'ep_oauth_state',
  USER_REG_TOKEN: 'ep_reg_user',
  ORG_REG_TOKEN: 'ep_reg_org',
  RESET_TOKEN: 'ep_reset',
  GOOGLE_ONBOARD_TOKEN: 'ep_google_onboard',
});

module.exports = {
  ACCOUNT_TYPES,
  AUTH_PROVIDERS,
  OTP_PURPOSES,
  ACTION_TOKEN_PURPOSES,
  ORGANIZATION_TYPES,
  COOKIE_NAMES,
};
