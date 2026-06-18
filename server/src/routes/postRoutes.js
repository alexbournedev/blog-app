const express = require('express');
const postController = require('../controllers/postController');
const { protect } = require('../middleware/auth');
const { postValidation } = require('../middleware/validation');

const router = express.Router();

// Public routes
router.get('/', postController.getAllPosts);
router.get('/:id', postValidation.getPost, postController.getPost);

// Protected routes
router.use(protect); // All routes after this require authentication

router.get('/my/posts', postController.getMyPosts);
router.post('/', postValidation.createPost, postController.createPost);
router.patch('/:id', postValidation.updatePost, postController.updatePost);
router.delete('/:id', postValidation.deletePost, postController.deletePost);

module.exports = router;