const jwt = require('jsonwebtoken');
const { AppError, catchAsync } = require('./errorHandler');
const config = require('../config/env');
const { query } = require('../config/database');

/**
 * Generate JWT token
 */
function generateToken(userId, expiresIn = config.jwt.expiresIn) {
  return jwt.sign({ id: userId }, config.jwt.secret, {
    expiresIn
  });
}

/**
 * Generate refresh token
 */
function generateRefreshToken(userId) {
  return jwt.sign({ id: userId }, config.jwt.refreshSecret, {
    expiresIn: config.jwt.refreshExpiresIn
  });
}

/**
 * Verify JWT token
 */
function verifyToken(token, secret = config.jwt.secret) {
  return new Promise((resolve, reject) => {
    jwt.verify(token, secret, (err, decoded) => {
      if (err) reject(err);
      else resolve(decoded);
    });
  });
}

/**
 * Protect routes - require authentication
 */
const protect = catchAsync(async (req, res, next) => {
  // 1) Get token from header
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return next(new AppError('You are not logged in. Please log in to access this route.', 401));
  }

  // 2) Verify token
  const decoded = await verifyToken(token);

  // 3) Check if user still exists
  const users = await query(
    'SELECT id, email, username, role, created_at FROM users WHERE id = ?',
    [decoded.id]
  );

  if (users.length === 0) {
    return next(new AppError('The user belonging to this token no longer exists.', 401));
  }

  // 4) Check if user changed password after token was issued
  // This would require a password_changed_at field in the database
  // For now, we'll skip this check

  // Grant access to protected route
  req.user = users[0];
  next();
});

/**
 * Restrict access to specific roles
 */
function restrictTo(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError('You do not have permission to perform this action.', 403)
      );
    }
    next();
  };
}

/**
 * Check if user is the owner of the resource
 */
const isOwner = (resourceIdParam = 'id', userIdField = 'user_id') => {
  return catchAsync(async (req, res, next) => {
    const resourceId = req.params[resourceIdParam];
    
    // Admin can access any resource
    if (req.user.role === 'admin') {
      return next();
    }

    // Check ownership based on the resource type
    let query_str;
    if (req.baseUrl.includes('posts')) {
      query_str = 'SELECT user_id FROM posts WHERE id = ?';
    } else if (req.baseUrl.includes('comments')) {
      query_str = 'SELECT user_id FROM comments WHERE id = ?';
    } else {
      return next(new AppError('Invalid resource type.', 400));
    }

    const results = await query(query_str, [resourceId]);

    if (results.length === 0) {
      return next(new AppError('Resource not found.', 404));
    }

    if (results[0][userIdField] !== req.user.id) {
      return next(new AppError('You do not have permission to perform this action.', 403));
    }

    next();
  });
};

module.exports = {
  generateToken,
  generateRefreshToken,
  verifyToken,
  protect,
  restrictTo,
  isOwner
};