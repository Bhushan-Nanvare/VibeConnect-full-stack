/**
 * Test Setup and Configuration
 * Run before all tests
 */

import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import redis from '../configs/redis.js';

let mongoServer;

// Setup before all tests
export const setupTestDB = async () => {
    // Create in-memory MongoDB instance
    mongoServer = await MongoMemoryServer.create();
    const mongoUri = mongoServer.getUri();
    
    await mongoose.connect(mongoUri);
    console.log('Test database connected');
};

// Cleanup after all tests
export const teardownTestDB = async () => {
    if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
    }
    if (mongoServer) {
        await mongoServer.stop();
    }
    if (redis.isOpen) {
        await redis.quit();
    }
    console.log('Test database disconnected');
};

// Clear all collections between tests
export const clearTestDB = async () => {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
        await collections[key].deleteMany({});
    }
};

// Create test user helper
export const createTestUser = async (User, overrides = {}) => {
    const bcrypt = await import('bcryptjs');
    const defaultUser = {
        full_name: 'Test User',
        email: 'test@example.com',
        username: 'testuser',
        password: await bcrypt.default.hash('SecurePass123!', 10),
        email_verified: true,
        profile_picture: 'https://example.com/avatar.jpg'
    };
    
    return await User.create({ ...defaultUser, ...overrides });
};

// Create test JWT token helper
export const createTestToken = (userId) => {
    const jwt = await import('jsonwebtoken');
    return jwt.sign({ userId }, process.env.JWT_SECRET || 'test-secret', { expiresIn: '7d' });
};
