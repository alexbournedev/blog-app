const { catchAsync, AppError } = require('../middleware/errorHandler');
const { query, transaction } = require('../config/database');
const ApiResponse = require('../utils/response');
const logger = require('../utils/logger');

/**
 * Get all posts with pagination and filtering
 */
exports.getAllPosts = catchAsync(async (req, res, next) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const offset = (page - 1) * limit;
  const search = req.query.search || '';
  const author = req.query.author || '';

  // Build query
  let whereClause = 'WHERE p.deleted_at IS NULL';
  const params = [];

  if (search) {
    whereClause += ' AND (p.title LIKE ? OR p.content LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }

  if (author) {
    whereClause += ' AND u.username = ?';
    params.push(author);
  }

  // Get total count
  const [countResult] = await query(
    `SELECT COUNT(*) as total 
     FROM posts p 
     JOIN users u ON p.author_id = u.id 
     ${whereClause}`,
    params
  );

  // Get posts
  const posts = await query(
    `SELECT 
      p.id, 
      p.title, 
      p.content, 
      p.excerpt,
      p.created_at, 
      p.updated_at,
      u.id as author_id,
      u.username as author_name,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comment_count
     FROM posts p
     JOIN users u ON p.author_id = u.id
     ${whereClause}
     ORDER BY p.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  ApiResponse.paginated(
    res,
    posts,
    {
      page,
      limit,
      total: countResult.total
    },
    'Posts retrieved successfully'
  );
});

/**
 * Get single post by ID
 */
exports.getPost = catchAsync(async (req, res, next) => {
  const postId = req.params.id;

  const posts = await query(
    `SELECT 
      p.id, 
      p.title, 
      p.content, 
      p.excerpt,
      p.created_at, 
      p.updated_at,
      u.id as author_id,
      u.username as author_name
     FROM posts p
     JOIN users u ON p.author_id = u.id
     WHERE p.id = ? AND p.deleted_at IS NULL`,
    [postId]
  );

  if (posts.length === 0) {
    return next(new AppError('Post not found', 404));
  }

  // Increment view count
  await query(
    'UPDATE posts SET views = views + 1 WHERE id = ?',
    [postId]
  );

  ApiResponse.success(res, { post: posts[0] }, 'Post retrieved successfully');
});

/**
 * Create new post
 */
exports.createPost = catchAsync(async (req, res, next) => {
  const { title, content, excerpt } = req.body;
  const authorId = req.user.id;

  const result = await query(
    'INSERT INTO posts (title, content, excerpt, author_id) VALUES (?, ?, ?, ?)',
    [title, content, excerpt || content.substring(0, 200), authorId]
  );

  const [post] = await query(
    `SELECT 
      p.id, 
      p.title, 
      p.content, 
      p.excerpt,
      p.created_at,
      u.id as author_id,
      u.username as author_name
     FROM posts p
     JOIN users u ON p.author_id = u.id
     WHERE p.id = ?`,
    [result.insertId]
  );

  logger.info(`New post created: "${title}" by ${req.user.username}`);

  ApiResponse.created(res, { post }, 'Post created successfully');
});

/**
 * Update post
 */
exports.updatePost = catchAsync(async (req, res, next) => {
  const postId = req.params.id;
  const { title, content, excerpt } = req.body;
  const userId = req.user.id;

  // Check if post exists and user is the author
  const posts = await query(
    'SELECT author_id FROM posts WHERE id = ? AND deleted_at IS NULL',
    [postId]
  );

  if (posts.length === 0) {
    return next(new AppError('Post not found', 404));
  }

  if (posts[0].author_id !== userId && req.user.role !== 'admin') {
    return next(new AppError('You do not have permission to update this post', 403));
  }

  // Build update query
  const updates = [];
  const values = [];

  if (title) {
    updates.push('title = ?');
    values.push(title);
  }

  if (content) {
    updates.push('content = ?');
    values.push(content);
  }

  if (excerpt) {
    updates.push('excerpt = ?');
    values.push(excerpt);
  }

  if (updates.length === 0) {
    return next(new AppError('No fields to update', 400));
  }

  values.push(postId);

  await query(
    `UPDATE posts SET ${updates.join(', ')}, updated_at = NOW() WHERE id = ?`,
    values
  );

  // Get updated post
  const [post] = await query(
    `SELECT 
      p.id, 
      p.title, 
      p.content, 
      p.excerpt,
      p.created_at, 
      p.updated_at,
      u.id as author_id,
      u.username as author_name
     FROM posts p
     JOIN users u ON p.author_id = u.id
     WHERE p.id = ?`,
    [postId]
  );

  logger.info(`Post updated: "${post.title}" by ${req.user.username}`);

  ApiResponse.success(res, { post }, 'Post updated successfully');
});

/**
 * Delete post
 */
exports.deletePost = catchAsync(async (req, res, next) => {
  const postId = req.params.id;
  const userId = req.user.id;

  // Check if post exists and user is the author
  const posts = await query(
    'SELECT author_id FROM posts WHERE id = ? AND deleted_at IS NULL',
    [postId]
  );

  if (posts.length === 0) {
    return next(new AppError('Post not found', 404));
  }

  if (posts[0].author_id !== userId && req.user.role !== 'admin') {
    return next(new AppError('You do not have permission to delete this post', 403));
  }

  // Soft delete
  await query(
    'UPDATE posts SET deleted_at = NOW() WHERE id = ?',
    [postId]
  );

  logger.info(`Post deleted: ID ${postId} by ${req.user.username}`);

  ApiResponse.noContent(res);
});

/**
 * Get posts by current user
 */
exports.getMyPosts = catchAsync(async (req, res, next) => {
  const userId = req.user.id;
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const offset = (page - 1) * limit;

  // Get total count
  const [countResult] = await query(
    'SELECT COUNT(*) as total FROM posts WHERE author_id = ? AND deleted_at IS NULL',
    [userId]
  );

  // Get posts
  const posts = await query(
    `SELECT 
      id, 
      title, 
      content, 
      excerpt,
      views,
      created_at, 
      updated_at,
      (SELECT COUNT(*) FROM comments WHERE post_id = posts.id) as comment_count
     FROM posts
     WHERE author_id = ? AND deleted_at IS NULL
     ORDER BY created_at DESC
     LIMIT ? OFFSET ?`,
    [userId, limit, offset]
  );

  ApiResponse.paginated(
    res,
    posts,
    {
      page,
      limit,
      total: countResult.total
    },
    'Your posts retrieved successfully'
  );
});