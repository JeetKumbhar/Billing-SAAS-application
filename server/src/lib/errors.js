export class AppError extends Error {
  constructor(status, code, message, fields) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

export const errors = {
  validation: (fields, message = 'Please correct the highlighted fields.') => new AppError(400, 'VALIDATION_FAILED', message, fields),
  unauthenticated: () => new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'),
  invalidCredentials: () => new AppError(401, 'INVALID_CREDENTIALS', 'The details you entered are not correct.'),
  locked: () => new AppError(429, 'ACCOUNT_LOCKED', 'Too many failed attempts. Please try again later.'),
  disabled: () => new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled. Contact your administrator.'),
  forbidden: (message = 'You do not have permission to do this.') => new AppError(403, 'FORBIDDEN', message),
  suspended: () => new AppError(403, 'ACCOUNT_SUSPENDED', 'This business account is not active. Contact support.'),
  notFound: (message = 'Not found.') => new AppError(404, 'NOT_FOUND', message),
  conflict: (message, fields) => new AppError(409, 'CONFLICT', message, fields),
  passwordChangeRequired: () => new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Please change your temporary password to continue.'),
  planLimit: (message, fields) => new AppError(403, 'PLAN_LIMIT_REACHED', message, fields),
  featureLocked: (feature) => new AppError(403, 'FEATURE_NOT_IN_PLAN', `This feature is not included in your plan (${feature}).`),
  readOnly: (message) => new AppError(403, 'SUBSCRIPTION_EXPIRED', message ?? 'Your subscription has ended. You can view your data, but cannot add or change anything until it is renewed.'),
  staleVersion: () => new AppError(409, 'STALE_VERSION', 'This record was changed by someone else. Reload it and try again.'),
  inUse: (message, fields) => new AppError(409, 'IN_USE', message, fields),
  duplicateCustomer: (message, fields) => new AppError(409, 'DUPLICATE_CUSTOMER', message, fields),
  insufficientStock: (message, fields) => new AppError(409, 'INSUFFICIENT_STOCK', message, fields),
  inventoryDisabled: () => new AppError(409, 'INVENTORY_DISABLED', 'Inventory tracking is turned off for this business. The owner can turn it on in settings.'),
  idempotencyMismatch: () => new AppError(409, 'IDEMPOTENCY_MISMATCH', 'This Idempotency-Key was already used for a different request.'),
  unavailable: (code, message) => new AppError(503, code, message),
  csrf: () => new AppError(403, 'CSRF_REJECTED', 'Request rejected.'),
  businessNotSelected: () => new AppError(409, 'BUSINESS_NOT_SELECTED', 'Choose a business to continue.'),
  noBusiness: () => new AppError(403, 'NO_ACTIVE_BUSINESS', 'No active business is linked to this account.'),
}
