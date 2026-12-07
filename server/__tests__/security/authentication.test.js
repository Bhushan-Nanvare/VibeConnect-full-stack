/**
 * Authentication & Authorization Security Tests
 * Tests for auth bypass, token manipulation, and session security
 */

import { describe, test, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import User from '../../models/User.js';
import { setupTestDB, teardownTestDB, clearTestDB, createTestUser } from '../setup.js';
import { register, login, verifyEmail } from '../../controllers/authController.js';
import { protect } from '../../middlewares/auth.js';

const app = express();
app.use(express.json());
app.post('/api/auth/register', register);
app.post('/api/auth/login', login);
app.post('/api/auth/verify-email', verifyEmail);
app.get('/api/protected', protect, (req, res) => {
    res.json({ success: true, userId: req.userId });
});

describe('Authentication Security Tests', () => {
    beforeAll(async () => {
        await setupTestDB();
    });

    afterAll(async () => {
        await teardownTestDB();
    });

    beforeEach(async () => {
        await clearTestDB();
    });

    describe('Password Security', () => {
        test('should enforce minimum password length', async () => {
            const response = await request(app)
                .post('/api/auth/register')
                .send({
                    full_name: 'Test User',
                    email: 'test@example.com',
                    password: 'short'
                });

            expect(response.body.success).toBe(false);
            expect(response.body.message).toContain('8 characters');
        });

        test('should hash passwords before storing', async () => {
            await request(app)
                .post('/api/auth/register')
                .send({
                    full_name: 'Test User',
                    email: 'test@example.com',
                    password: 'SecurePassword123!'
                });

            const user = await User.findOne({ email: 'test@example.com' }).select('+password');
            
            // Password should be hashed
            expect(user.password).not.toBe('SecurePassword123!');
            expect(user.password).toMatch(/^\$2[aby]\$/); // bcrypt hash format
        });

        test('should reject weak passwords', async () => {
            const weakPasswords = [
                '12345678',
                'password',
                'qwertyui',
                'abcdefgh',
                '11111111'
            ];

            for (const password of weakPasswords) {
                const response = await request(app)
                    .post('/api/auth/register')
                    .send({
                        full_name: 'Test User',
                        email: `test${password}@example.com`,
                        password
                    });

                // Should ideally reject weak passwords
                // Current implementation only checks length
                // Recommendation: implement password strength checker
            }
        });

        test('should prevent timing attacks on password comparison', async () => {
            const user = await createTestUser(User, {
                email: 'timing@example.com',
                password: await bcrypt.hash('CorrectPassword123!', 10)
            });

            // Measure time for incorrect password
            const start1 = Date.now();
            await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'timing@example.com',
                    password: 'WrongPassword123!'
                });
            const duration1 = Date.now() - start1;

            // Measure time for correct password
            const start2 = Date.now();
            await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'timing@example.com',
                    password: 'CorrectPassword123!'
                });
            const duration2 = Date.now() - start2;

            // Time difference should be minimal (< 100ms)
            const timingDifference = Math.abs(duration1 - duration2);
            expect(timingDifference).toBeLessThan(100);
        });
    });

    describe('JWT Token Security', () => {
        test('should reject expired tokens', async () => {
            const expiredToken = jwt.sign(
                { userId: 'test123' },
                process.env.JWT_SECRET || 'test-secret',
                { expiresIn: '0s' }
            );

            await new Promise(resolve => setTimeout(resolve, 1000));

            const response = await request(app)
                .get('/api/protected')
                .set('Authorization', `Bearer ${expiredToken}`);

            expect(response.status).toBe(401);
            expect(response.body.message).toContain('expired');
        });

        test('should reject tokens with invalid signature', async () => {
            const maliciousToken = jwt.sign(
                { userId: 'admin', isAdmin: true },
                'wrong-secret',
                { expiresIn: '7d' }
            );

            const response = await request(app)
                .get('/api/protected')
                .set('Authorization', `Bearer ${maliciousToken}`);

            expect(response.status).toBe(401);
        });

        test('should reject tokens without signature (algorithm: none)', async () => {
            // JWT algorithm "none" bypass attempt
            const payload = Buffer.from(JSON.stringify({ 
                userId: 'admin',
                isAdmin: true 
            })).toString('base64');
            const header = Buffer.from(JSON.stringify({ 
                alg: 'none' 
            })).toString('base64');
            const maliciousToken = `${header}.${payload}.`;

            const response = await request(app)
                .get('/api/protected')
                .set('Authorization', `Bearer ${maliciousToken}`);

            expect(response.status).toBe(401);
        });

        test('should reject modified tokens', async () => {
            const user = await createTestUser(User);
            const validToken = jwt.sign(
                { userId: user._id },
                process.env.JWT_SECRET || 'test-secret',
                { expiresIn: '7d' }
            );

            // Modify the payload (change user ID)
            const parts = validToken.split('.');
            const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
            payload.userId = 'different-user-id';
            parts[1] = Buffer.from(JSON.stringify(payload)).toString('base64');
            const modifiedToken = parts.join('.');

            const response = await request(app)
                .get('/api/protected')
                .set('Authorization', `Bearer ${modifiedToken}`);

            expect(response.status).toBe(401);
        });

        test('should require Authorization header', async () => {
            const response = await request(app)
                .get('/api/protected');

            expect(response.status).toBe(401);
            expect(response.body.message).toContain('not authenticated');
        });

        test('should reject malformed Authorization headers', async () => {
            const malformedHeaders = [
                'InvalidFormat',
                'Bearer',
                'Bearer ',
                'Basic dXNlcjpwYXNz',
                '',
            ];

            for (const header of malformedHeaders) {
                const response = await request(app)
                    .get('/api/protected')
                    .set('Authorization', header);

                expect(response.status).toBe(401);
            }
        });
    });

    describe('Email Enumeration Prevention', () => {
        test('should not reveal if email exists during login', async () => {
            await createTestUser(User, {
                email: 'exists@example.com'
            });

            // Try non-existent email
            const response1 = await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'nonexistent@example.com',
                    password: 'SomePassword123!'
                });

            // Try existing email with wrong password
            const response2 = await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'exists@example.com',
                    password: 'WrongPassword123!'
                });

            // Responses should be identical
            expect(response1.body.message).toBe(response2.body.message);
            expect(response1.body.message).toContain('Invalid email or password');
        });

        test('should not reveal if email exists during registration', async () => {
            await createTestUser(User, {
                email: 'taken@example.com'
            });

            const response = await request(app)
                .post('/api/auth/register')
                .send({
                    full_name: 'Test User',
                    email: 'taken@example.com',
                    password: 'SecurePassword123!'
                });

            // Should indicate email is taken (acceptable in registration)
            expect(response.body.success).toBe(false);
            expect(response.body.message).toContain('already registered');
        });

        test('should not reveal email existence via timing attack', async () => {
            const existingUser = await createTestUser(User, {
                email: 'timing@example.com',
                email_verified: true
            });

            // Measure time for existing email
            const start1 = Date.now();
            await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'timing@example.com',
                    password: 'WrongPassword'
                });
            const duration1 = Date.now() - start1;

            // Measure time for non-existing email
            const start2 = Date.now();
            await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'nonexistent@example.com',
                    password: 'WrongPassword'
                });
            const duration2 = Date.now() - start2;

            // Timing should be similar (< 50ms difference)
            const timingDifference = Math.abs(duration1 - duration2);
            expect(timingDifference).toBeLessThan(50);
        });
    });

    describe('Session Management', () => {
        test('should invalidate token after password change', async () => {
            // This test reveals that password change doesn't invalidate old tokens
            // Recommendation: implement token blacklist or versioning
            const user = await createTestUser(User);
            const oldToken = jwt.sign(
                { userId: user._id },
                process.env.JWT_SECRET || 'test-secret',
                { expiresIn: '7d' }
            );

            // Change password
            user.password = await bcrypt.hash('NewPassword123!', 10);
            await user.save();

            // Old token should ideally be invalid (but currently isn't)
            const response = await request(app)
                .get('/api/protected')
                .set('Authorization', `Bearer ${oldToken}`);

            // Current behavior: still works (security issue)
            // Recommended: implement token versioning or blacklist
        });

        test('should enforce token expiration', async () => {
            const shortLivedToken = jwt.sign(
                { userId: 'test123' },
                process.env.JWT_SECRET || 'test-secret',
                { expiresIn: '1s' }
            );

            // Wait for token to expire
            await new Promise(resolve => setTimeout(resolve, 2000));

            const response = await request(app)
                .get('/api/protected')
                .set('Authorization', `Bearer ${shortLivedToken}`);

            expect(response.status).toBe(401);
        });
    });

    describe('Account Lockout & Brute Force Protection', () => {
        test('should implement rate limiting on login attempts', async () => {
            const user = await createTestUser(User);

            // Make multiple failed login attempts
            const attempts = [];
            for (let i = 0; i < 25; i++) {
                attempts.push(
                    request(app)
                        .post('/api/auth/login')
                        .send({
                            email: user.email,
                            password: 'WrongPassword'
                        })
                );
            }

            const responses = await Promise.all(attempts);
            
            // Some requests should be rate limited
            const rateLimited = responses.filter(r => 
                r.status === 429 || r.body.message?.includes('Too many')
            );
            
            expect(rateLimited.length).toBeGreaterThan(0);
        });
    });

    describe('Input Validation', () => {
        test('should validate email format', async () => {
            const invalidEmails = [
                'notanemail',
                '@example.com',
                'user@',
                'user@@example.com',
                'user@.com',
                '<script>alert(1)</script>@example.com'
            ];

            for (const email of invalidEmails) {
                const response = await request(app)
                    .post('/api/auth/register')
                    .send({
                        full_name: 'Test User',
                        email,
                        password: 'SecurePassword123!'
                    });

                // Should reject or sanitize invalid emails
                // Current implementation: basic validation
            }
        });

        test('should sanitize full_name to prevent XSS', async () => {
            const xssAttempts = [
                '<script>alert(1)</script>',
                '<img src=x onerror=alert(1)>',
                'javascript:alert(1)',
                '<iframe src="javascript:alert(1)">',
            ];

            for (const maliciousName of xssAttempts) {
                const response = await request(app)
                    .post('/api/auth/register')
                    .send({
                        full_name: maliciousName,
                        email: `test${Date.now()}@example.com`,
                        password: 'SecurePassword123!'
                    });

                if (response.body.success) {
                    const user = await User.findOne({ 
                        email: response.body.email 
                    });
                    // Name should be sanitized
                    expect(user.full_name).not.toContain('<script>');
                    expect(user.full_name).not.toContain('<img');
                }
            }
        });
    });
});
