const express = require('express');
const authController = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { userValidation } = require('../middleware/validation');

const router = express.Router();

// Public routes
router.post('/register', userValidation.register, authController.register);
router.post('/login', userValidation.login, authController.login);
router.post('/refresh-token', authController.refreshToken);

// Protected routes
router.use(protect); // All routes after this require authentication

router.get('/me', authController.getMe);
router.patch('/me', userValidation.updateProfile, authController.updateMe);
router.post('/change-password', authController.changePassword);
router.delete('/me', authController.deleteMe);

module.exports = router;