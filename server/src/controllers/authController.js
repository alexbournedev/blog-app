const bcrypt = require('bcryptjs');
const { catchAsync, AppError } = require('../middleware/errorHandler');
const { generateToken, generateRefreshToken, verifyToken } = require('../middleware/auth');
const { query } = require('../config/database');
const config = require('../config/env');
const ApiResponse = require('../utils/response');
const logger = require('../utils/logger');

/**
 * Register a new user
 */
exports.register = catchAsync(async (req, res, next) => {
  const { username, email, password } = req.body;

  // Check if user already exists
  const existingUsers = await query(
    'SELECT id FROM users WHERE email = ? OR username = ?',
    [email, username]
  );

  if (existingUsers.length > 0) {
    return next(new AppError('User with this email or username already exists', 409));
  }

  // Hash password
  const hashedPassword = await bcrypt.hash(password, config.security.bcryptRounds);

  // Create user
  const result = await query(
    'INSERT INTO users (username, email, password, role) VALUES (?, ?, ?, ?)',
    [username, email, hashedPassword, 'user']
  );

  // Generate tokens
  const token = generateToken(result.insertId);
  const refreshToken = generateRefreshToken(result.insertId);

  // Get created user (without password)
  const [user] = await query(
    'SELECT id, username, email, role, created_at FROM users WHERE id = ?',
    [result.insertId]
  );

  logger.info(`New user registered: ${username} (${email})`);

  ApiResponse.created(res, {
    user,
    token,
    refreshToken
  }, 'User registered successfully');
});

/**
 * Login user
 */
exports.login = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;

  // Get user with password
  const users = await query(
    'SELECT id, username, email, password, role, created_at FROM users WHERE email = ?',
    [email]
  );

  if (users.length === 0) {
    return next(new AppError('Invalid email or password', 401));
  }

  const user = users[0];

  // Check password
  const isPasswordValid = await bcrypt.compare(password, user.password);

  if (!isPasswordValid) {
    return next(new AppError('Invalid email or password', 401));
  }

  // Generate tokens
  const token = generateToken(user.id);
  const refreshToken = generateRefreshToken(user.id);

  // Remove password from response
  delete user.password;

  logger.info(`User logged in: ${user.username}`);

  ApiResponse.success(res, {
    user,
    token,
    refreshToken
  }, 'Login successful');
});

/**
 * Refresh access token
 */
exports.refreshToken = catchAsync(async (req, res, next) => {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    return next(new AppError('Refresh token is required', 400));
  }

  // Verify refresh token
  const decoded = await verifyToken(refreshToken, config.jwt.refreshSecret);

  // Check if user still exists
  const users = await query(
    'SELECT id, username, email, role FROM users WHERE id = ?',
    [decoded.id]
  );

  if (users.length === 0) {
    return next(new AppError('User no longer exists', 401));
  }

  // Generate new access token
  const newToken = generateToken(decoded.id);

  ApiResponse.success(res, {
    token: newToken
  }, 'Token refreshed successfully');
});

/**
 * Get current user
 */
exports.getMe = catchAsync(async (req, res, next) => {
  ApiResponse.success(res, {
    user: req.user
  }, 'User retrieved successfully');
});

/**
 * Update current user profile
 */
exports.updateMe = catchAsync(async (req, res, next) => {
  const { username, email } = req.body;
  const userId = req.user.id;

  // Check if email/username is taken by another user
  if (email || username) {
    const existingUsers = await query(
      'SELECT id FROM users WHERE (email = ? OR username = ?) AND id != ?',
      [email || '', username || '', userId]
    );

    if (existingUsers.length > 0) {
      return next(new AppError('Email or username already taken', 409));
    }
  }

  // Build update query dynamically
  const updates = [];
  const values = [];

  if (username) {
    updates.push('username = ?');
    values.push(username);
  }

  if (email) {
    updates.push('email = ?');
    values.push(email);
  }

  if (updates.length === 0) {
    return next(new AppError('No fields to update', 400));
  }

  values.push(userId);

  await query(
    `UPDATE users SET ${updates.join(', ')}, updated_at = NOW() WHERE id = ?`,
    values
  );

  // Get updated user
  const [user] = await query(
    'SELECT id, username, email, role, created_at, updated_at FROM users WHERE id = ?',
    [userId]
  );

  logger.info(`User profile updated: ${user.username}`);

  ApiResponse.success(res, { user }, 'Profile updated successfully');
});

/**
 * Change password
 */
exports.changePassword = catchAsync(async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;
  const userId = req.user.id;

  // Get user with password
  const users = await query(
    'SELECT id, password FROM users WHERE id = ?',
    [userId]
  );

  if (users.length === 0) {
    return next(new AppError('User not found', 404));
  }

  const user = users[0];

  // Verify current password
  const isPasswordValid = await bcrypt.compare(currentPassword, user.password);

  if (!isPasswordValid) {
    return next(new AppError('Current password is incorrect', 401));
  }

  // Hash new password
  const hashedPassword = await bcrypt.hash(newPassword, config.security.bcryptRounds);

  // Update password
  await query(
    'UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?',
    [hashedPassword, userId]
  );

  logger.info(`Password changed for user ID: ${userId}`);

  ApiResponse.success(res, null, 'Password changed successfully');
});

/**
 * Delete account
 */
exports.deleteMe = catchAsync(async (req, res, next) => {
  const userId = req.user.id;

  // Soft delete - you might want to keep user data
  await query(
    'UPDATE users SET deleted_at = NOW() WHERE id = ?',
    [userId]
  );

  logger.info(`User account deleted: ${userId}`);

  ApiResponse.noContent(res);
});