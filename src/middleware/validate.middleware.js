const ApiError = require('../utils/ApiError');

function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (result.success) {
      req[source] = result.data;
      return next();
    }

    const fieldErrors = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || 'form';
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }

    const firstMessage = result.error.issues[0]?.message || 'Please check your input and try again.';
    return next(
      new ApiError(422, firstMessage, {
        code: 'VALIDATION_ERROR',
        details: { fields: fieldErrors },
      })
    );
  };
}

module.exports = validate;
