const env = require('../config/env');

function isApiRequest(req) {
  return (
    req.originalUrl.startsWith('/api/') ||
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html'))
  );
}

function notFoundHandler(req, res) {
  if (isApiRequest(req)) {
    return res.status(404).json({
      success: false,
      code: 'NOT_FOUND',
      message: 'The requested endpoint was not found.',
    });
  }

  return res.status(404).render('errors/error', {
    title: 'Page Not Found',
    statusCode: 404,
    message: 'The page you are looking for does not exist or may have been moved.',
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let statusCode = err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.isOperational
    ? err.message
    : 'Something went wrong on our end. Please try again shortly.';
  const details = err.isOperational ? err.details : null;

  // Handle Mongoose duplicate key errors gracefully if they bubble up
  if (err && err.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_ENTRY';
    message = 'An account with this email already exists.';
  } else if (err && err.name === 'ValidationError' && !err.isOperational) {
    statusCode = 422;
    code = 'VALIDATION_ERROR';
    message = Object.values(err.errors || {})[0]?.message || 'Invalid input provided.';
  }

  if (statusCode >= 500) {
    console.error(`[ERROR] ${req.method} ${req.originalUrl} ->`, err);
  }

  if (isApiRequest(req)) {
    const payload = {
      success: false,
      code,
      message,
      ...(details ? { details } : {}),
    };
    if (env.flags.detailedErrors && statusCode >= 500) {
      payload.stack = err.stack;
    }
    return res.status(statusCode).json(payload);
  }

  return res.status(statusCode).render('errors/error', {
    title: statusCode >= 500 ? 'Server Error' : 'Notice',
    statusCode,
    message,
    errorStack: env.flags.detailedErrors && statusCode >= 500 ? err.stack : null,
  });
}

module.exports = { notFoundHandler, errorHandler };
