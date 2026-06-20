const config = require('../config/env');

/**
 * Custom error class
 */
class AppError extends Error {
  constructor(message, statusCode, isOperational = true) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Handle specific error types
 */
function handleDatabaseError(error) {
  if (error.code === 'ER_DUP_ENTRY') {
    return new AppError('Duplicate entry. This record already exists.', 409);
  }
  
  if (error.code === 'ER_NO_REFERENCED_ROW_2') {
    return new AppError('Referenced record does not exist.', 400);
  }
  
  return new AppError('Database error occurred.', 500);
}

function handleJWTError() {
  return new AppError('Invalid token. Please log in again.', 401);
}

function handleJWTExpiredError() {
  return new AppError('Your token has expired. Please log in again.', 401);
}

function handleValidationError(error) {
  const errors = error.errors || [];
  const message = errors.map(err => err.msg).join(', ');
  return new AppError(message || 'Validation failed.', 400);
}

/**
 * Send error response in development
 */
function sendErrorDev(err, res) {
  res.status(err.statusCode).json({
    status: err.status,
    error: err,
    message: err.message,
    stack: err.stack
  });
}

/**
 * Send error response in production
 */
function sendErrorProd(err, res) {
  // Operational, trusted error: send message to client
  if (err.isOperational) {
    res.status(err.statusCode).json({
      status: err.status,
      message: err.message
    });
  } 
  // Programming or unknown error: don't leak error details
  else {
    console.error('ERROR 💥', err);
    res.status(500).json({
      status: 'error',
      message: 'Something went wrong!'
    });
  }
}

/**
 * Global error handling middleware
 */
function errorHandler(err, req, res, next) {
  err.statusCode = err.statusCode || 500;
  err.status = err.status || 'error';

  if (config.isDevelopment()) {
    sendErrorDev(err, res);
  } else {
    let error = { ...err };
    error.message = err.message;

    // Handle specific error types
    if (err.code && err.code.startsWith('ER_')) {
      error = handleDatabaseError(err);
    }
    if (err.name === 'JsonWebTokenError') {
      error = handleJWTError();
    }
    if (err.name === 'TokenExpiredError') {
      error = handleJWTExpiredError();
    }
    if (err.name === 'ValidationError') {
      error = handleValidationError(err);
    }

    sendErrorProd(error, res);
  }
}

/**
 * Catch async errors wrapper
 */
function catchAsync(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Handle 404 errors
 */
function notFound(req, res, next) {
  const err = new AppError(`Cannot find ${req.originalUrl} on this server!`, 404);
  next(err);
}

module.exports = {
  AppError,
  errorHandler,
  catchAsync,
  notFound
};